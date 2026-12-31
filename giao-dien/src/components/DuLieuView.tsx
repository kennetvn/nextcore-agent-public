import { useCallback, useEffect, useState } from 'react';
import {
  addDatabaseSource,
  addTriThucSource,
  createSanPham,
  deleteTriThuc,
  getConnector,
  getConnectorCommand,
  getTriThucChunks,
  importSanPham,
  listSanPham,
  listTriThuc,
  reloadTriThuc,
  requestDbSchema,
  setDbMapping,
  setTriThucPrivacy,
  startDbSync,
  toggleConnectorNick,
  toggleSanPhamNgung,
} from '../lib/crm-api';
import { BAN } from '../lib/ban';
import { fmtSo, nhanLenhConnector, nhanLoaiTriThuc, nhanTrangThaiLenh } from '../lib/nhan';
import type {
  ConnectorCsdlMeta,
  ConnectorCsdlTable,
  ConnectorLenhRes,
  ConnectorMay,
  ConnectorNick,
  SanPhamItem,
  SanPhamNhapRes,
  TriThucChunk,
  TriThucItem,
} from '../lib/types';
import { ConfirmBox } from './ConfirmBox';
import { Icon } from './Icons';

interface Props {
  tenantId: number;
  initialTab?: SubTab;
  onToast: (loai: 'ok' | 'bad' | 'wait', chu: string) => void;
}

export type SubTab = 'csdl' | 'san-pham' | 'tri-thuc';

const MAPPING_FIELDS: { key: string; label: string; required?: boolean }[] = [
  { key: 'ten', label: 'Tên sản phẩm *', required: true },
  { key: 'gia', label: 'Giá bán' },
  { key: 'ma', label: 'Mã sản phẩm' },
  { key: 'donVi', label: 'Đơn vị' },
  { key: 'nhom', label: 'Nhóm' },
  { key: 'conHang', label: 'Còn hàng' },
  { key: 'moTa', label: 'Mô tả' },
  { key: 'tenKhac', label: 'Tên khác' },
  { key: 'anh', label: 'Ảnh sản phẩm' },
  { key: 'trangThai', label: 'Trạng thái' },
];

const CORE_MAPPING_KEYS = ['ten', 'gia', 'ma', 'donVi', 'nhom', 'conHang'];

export function isConnectorCmdDone(status?: string | null): boolean {
  return status === 'SENT' || status === 'DONE';
}

export function isConnectorCmdTerminal(status?: string | null): boolean {
  return isConnectorCmdDone(status) || status === 'FAILED' || status === 'EXPIRED' || status === 'UNKNOWN';
}

export function autoMapCsdlColumns(table: ConnectorCsdlTable): Record<string, string> {
  const colNames = table.columns.map((c) => c.name);
  const guess = (cands: string[]) => colNames.find((n) => cands.includes(n.toLowerCase())) ?? '';
  return {
    ten: guess(['name', 'ten', 'title', 'product_name', 'product', 'item_name', 'ten_san_pham', 'tensanpham', 'ten_sp', 'ten_hang']),
    gia: guess(['price', 'gia', 'gia_ban', 'amount', 'unit_price']),
    ma: guess(['sku', 'code', 'ma', 'ma_san_pham', 'ma_sp', 'product_code']),
    donVi: guess(['unit', 'don_vi', 'donvi']),
    nhom: guess(['category', 'nhom', 'group']),
    conHang: guess(['in_stock', 'con_hang', 'available', 'stock']),
  };
}

function formatMoney(v: number | null): string {
  if (v == null) return '—';
  return `${v.toLocaleString('vi-VN')} đ`;
}

function dbStatusPill(nick: ConnectorNick) {
  const st = nick.phien?.trangThai;
  if (st === 'TRUC_TUYEN') return <span className="ms-pill ms-pill--ok">Trực tuyến</span>;
  if (st === 'DANG_NOI') return <span className="ms-pill ms-pill--wait">Đang nối</span>;
  return <span className="ms-pill ms-pill--skip">{nick.bat ? 'Chờ máy chạy' : 'Đang tắt'}</span>;
}

function triThucPill(st: string) {
  if (st === 'XONG') return <span className="ms-pill ms-pill--ok">Đã nạp</span>;
  if (st === 'LOI') return <span className="ms-pill ms-pill--bad">Lỗi</span>;
  if (st === 'DANG_NAP') return <span className="ms-pill ms-pill--wait">Đang nạp</span>;
  return <span className="ms-pill ms-pill--skip">Chờ nạp</span>;
}

export function DuLieuView({ tenantId, initialTab = 'csdl', onToast }: Props) {
  const [subTab, setSubTab] = useState<SubTab>(initialTab === 'csdl' && !BAN.csdl ? 'san-pham' : initialTab);

  // ── CSDL state ──
  const [dbLoading, setDbLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [machines, setMachines] = useState<ConnectorMay[]>([]);
  const [dbSources, setDbSources] = useState<ConnectorNick[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [newDbName, setNewDbName] = useState('');
  const [dbBusy, setDbBusy] = useState(false);

  // Table & column mapping state
  const [selectedTable, setSelectedTable] = useState('');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [showExtraCols, setShowExtraCols] = useState(false);
  const [lichPhut, setLichPhut] = useState('15');
  const [gioiHan, setGioiHan] = useState('1000');
  const [khoaSapXep, setKhoaSapXep] = useState('');
  const [lastCmd, setLastCmd] = useState<ConnectorLenhRes | null>(null);

  // ── Sản phẩm state ──
  const [spLoading, setSpLoading] = useState(false);
  const [spItems, setSpItems] = useState<SanPhamItem[]>([]);
  const [spTotal, setSpTotal] = useState(0);
  // Chỉ khoá khi máy chủ đã nói không có quyền: khoá trong lúc chờ tải sẽ nuốt mất chữ người dùng vừa gõ.
  const [spCanEdit, setSpCanEdit] = useState(true);
  const [spSearch, setSpSearch] = useState('');
  const [spFilter, setSpFilter] = useState<'' | 'BAN' | 'NGUNG'>('');
  const [spForm, setSpForm] = useState({ ten: '', gia: '', ma: '', donVi: '', nhom: '' });
  const [spCsv, setSpCsv] = useState('');
  const [spPreview, setSpPreview] = useState<SanPhamNhapRes | null>(null);
  const [spBusy, setSpBusy] = useState(false);

  // ── Tri thức state ──
  const [ttLoading, setTtLoading] = useState(false);
  const [ttItems, setTtItems] = useState<TriThucItem[]>([]);
  const [ttCanManage, setTtCanManage] = useState(true);
  const [ttPrivate, setTtPrivate] = useState(false);
  const [ttKind, setTtKind] = useState<'URL' | 'SITEMAP' | 'GSHEET' | 'CSV' | 'FAQ'>('URL');
  const [ttUri, setTtUri] = useState('');
  const [ttFaqName, setTtFaqName] = useState('');
  const [ttFaqQ, setTtFaqQ] = useState('');
  const [ttFaqA, setTtFaqA] = useState('');
  const [ttBusy, setTtBusy] = useState(false);
  const [confirmDeleteTt, setConfirmDeleteTt] = useState<number | null>(null);
  const [ttChunks, setTtChunks] = useState<{ id: number; items: TriThucChunk[] } | null>(null);

  const machineName = (id: string | null) => machines.find((m) => m.id === id)?.ten ?? id ?? 'chưa gắn máy';

  const loadDb = useCallback(async () => {
    setDbLoading(true);
    setDbError(null);
    try {
      const res = await getConnector(tenantId);
      setMachines(res.may ?? []);
      const dbs = (res.nick ?? []).filter((n) => n.nenTang === 'DATABASE');
      setDbSources(dbs);
      setSelectedId((prev) => (prev && dbs.some((x) => x.id === prev) ? prev : dbs[0]?.id ?? ''));
    } catch (e) {
      setDbError(e instanceof Error ? e.message : 'Không tải được nguồn cơ sở dữ liệu');
    } finally {
      setDbLoading(false);
    }
  }, [tenantId]);

  const loadSanPham = useCallback(async () => {
    setSpLoading(true);
    try {
      const res = await listSanPham({ tenant: tenantId, tim: spSearch.trim() || undefined, trangThai: spFilter });
      setSpItems(res.ds ?? []);
      setSpTotal(res.tong ?? 0);
      setSpCanEdit(Boolean(res.duocSua && res.ghiBat));
    } catch (e) {
      onToast('bad', e instanceof Error ? e.message : 'Không tải được bảng sản phẩm');
    } finally {
      setSpLoading(false);
    }
  }, [tenantId, spSearch, spFilter, onToast]);

  const loadTriThuc = useCallback(async () => {
    setTtLoading(true);
    try {
      const res = await listTriThuc(tenantId);
      setTtItems(res.items ?? []);
      setTtCanManage(Boolean(res.canManage));
      setTtPrivate(Boolean(res.khongGuiModelNgoai));
    } catch (e) {
      onToast('bad', e instanceof Error ? e.message : 'Không tải được kho tri thức');
    } finally {
      setTtLoading(false);
    }
  }, [tenantId, onToast]);

  useEffect(() => {
    if (BAN.csdl) void loadDb();
  }, [loadDb]);

  useEffect(() => {
    if (subTab === 'san-pham') void loadSanPham();
    if (subTab === 'tri-thuc') void loadTriThuc();
  }, [subTab, loadSanPham, loadTriThuc]);

  const selectedSource = dbSources.find((x) => x.id === selectedId) ?? dbSources[0] ?? null;
  const tables = selectedSource?.csdl?.tables ?? [];
  const activeTableObj = tables.find((t) => t.name === selectedTable) ?? tables[0] ?? null;
  const tableCols = activeTableObj?.columns ?? [];

  useEffect(() => {
    if (!selectedSource) return;
    const t0 = selectedSource.csdl?.tables?.[0];
    if (t0 && (!selectedTable || !selectedSource.csdl?.tables.some((x) => x.name === selectedTable))) {
      setSelectedTable(t0.name);
      setMapping(autoMapCsdlColumns(t0));
    }
  }, [selectedSource, selectedTable]);

  const pollCommand = async (nickId: string, cmdId: string) => {
    for (let i = 0; i < 20; i++) {
      try {
        const st = await getConnectorCommand(tenantId, nickId, cmdId);
        setLastCmd(st);
        if (isConnectorCmdTerminal(st.trangThai)) {
          if (isConnectorCmdDone(st.trangThai)) await loadDb();
          return st;
        }
      } catch {
        return null;
      }
      await new Promise((r) => setTimeout(r, 600));
    }
    return null;
  };

  const waitForCsdlUpdate = async (nickId: string, ready: (meta: ConnectorCsdlMeta | null | undefined) => boolean) => {
    for (let i = 0; i < 20; i++) {
      try {
        const res = await getConnector(tenantId);
        const dbs = (res.nick ?? []).filter((n) => n.nenTang === 'DATABASE');
        setMachines(res.may ?? []);
        setDbSources(dbs);
        const cur = dbs.find((x) => x.id === nickId);
        if (ready(cur?.csdl)) return cur?.csdl ?? null;
      } catch {
        return null;
      }
      await new Promise((r) => setTimeout(r, 600));
    }
    return null;
  };

  const handleAddDb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDbName.trim() || dbBusy) return;
    setDbBusy(true);
    try {
      const res = await addDatabaseSource(tenantId, newDbName.trim());
      setNewDbName('');
      await loadDb();
      setSelectedId(res.id);
      onToast('ok', `Đã tạo nguồn CSDL ${res.id}`);
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không tạo được nguồn CSDL');
    } finally {
      setDbBusy(false);
    }
  };

  const handleToggleDb = async (nick: ConnectorNick) => {
    try {
      await toggleConnectorNick(tenantId, nick.id, !nick.bat);
      await loadDb();
      onToast('ok', nick.bat ? 'Đã tắt nguồn CSDL' : 'Đã bật nguồn CSDL');
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không đổi được trạng thái');
    }
  };

  const handleRequestSchema = async (nickId: string) => {
    if (dbBusy) return;
    setDbBusy(true);
    try {
      const res = await requestDbSchema(tenantId, nickId);
      onToast('wait', `Đã gửi lệnh đọc bảng (${res.commandId})`);
      const finalSt = await pollCommand(nickId, res.commandId);
      if (isConnectorCmdDone(finalSt?.trangThai)) {
        await waitForCsdlUpdate(nickId, (c) => Boolean(c?.tables?.length));
        onToast('ok', 'Đã nhận danh sách bảng và cột');
      } else if (finalSt?.loi) {
        onToast('bad', finalSt.loi);
      }
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không gửi được lệnh đọc bảng');
    } finally {
      setDbBusy(false);
    }
  };

  const handleSaveMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSource || dbBusy) return;
    const bang = (selectedTable || activeTableObj?.name || '').trim();
    if (!bang) {
      onToast('bad', 'Chọn hoặc nhập tên bảng nguồn');
      return;
    }
    const ghepCot: Record<string, string> = {};
    for (const [k, v] of Object.entries(mapping)) {
      if (v.trim()) ghepCot[k] = v.trim();
    }
    if (!ghepCot.ten) {
      onToast('bad', 'Chọn cột chứa tên sản phẩm rồi lưu lại');
      return;
    }
    setDbBusy(true);
    try {
      const res = await setDbMapping(tenantId, selectedSource.id, {
        bang,
        ghepCot,
        ...(selectedSource.csdl?.schema ? { schema: selectedSource.csdl.schema } : {}),
        lichPhut: Math.max(1, Math.min(1440, Number(lichPhut) || 15)),
        gioiHan: Math.max(1, Math.min(2000, Number(gioiHan) || 1000)),
        ...(khoaSapXep.trim() ? { khoaSapXep: khoaSapXep.trim() } : {}),
      });
      onToast('wait', `Đã gửi lệnh lưu ghép cột (${res.commandId})`);
      const finalSt = await pollCommand(selectedSource.id, res.commandId);
      if (isConnectorCmdDone(finalSt?.trangThai)) onToast('ok', 'Connector đã lưu ghép cột');
      else if (finalSt?.loi) onToast('bad', finalSt.loi);
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không lưu được ghép cột');
    } finally {
      setDbBusy(false);
    }
  };

  const handleSyncNow = async (nickId: string) => {
    if (dbBusy) return;
    setDbBusy(true);
    try {
      const res = await startDbSync(tenantId, nickId, true);
      onToast('wait', `Đã phát lệnh đồng bộ (${res.commandId})`);
      const finalSt = await pollCommand(nickId, res.commandId);
      if (isConnectorCmdDone(finalSt?.trangThai)) {
        await waitForCsdlUpdate(
          nickId,
          (c) =>
            Boolean(
              c &&
                (!res.syncId || c.syncId === res.syncId) &&
                c.batchIndex != null &&
                c.batchTotal != null &&
                c.batchIndex >= c.batchTotal - 1,
            ),
        );
        onToast('ok', 'Đồng bộ hoàn tất');
      } else if (finalSt?.loi) {
        onToast('bad', finalSt.loi);
      }
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không chạy được đồng bộ');
    } finally {
      setDbBusy(false);
    }
  };

  // ── Sản phẩm handlers ──
  const handleCreateSp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spForm.ten.trim() || spBusy) return;
    setSpBusy(true);
    try {
      await createSanPham({
        tenant: tenantId,
        ten: spForm.ten.trim(),
        gia: spForm.gia.trim() ? Number(spForm.gia.trim()) : null,
        ma: spForm.ma.trim() || undefined,
        donVi: spForm.donVi.trim() || undefined,
        nhom: spForm.nhom.trim() || undefined,
      });
      setSpForm({ ten: '', gia: '', ma: '', donVi: '', nhom: '' });
      await loadSanPham();
      onToast('ok', 'Đã thêm sản phẩm');
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không thêm được sản phẩm');
    } finally {
      setSpBusy(false);
    }
  };

  const handleToggleSp = async (sp: SanPhamItem) => {
    try {
      await toggleSanPhamNgung(sp.id, { tenant: tenantId, capNhat: sp.capNhat, ngung: sp.trangThai !== 'NGUNG' });
      await loadSanPham();
      onToast('ok', sp.trangThai === 'NGUNG' ? 'Đã mở bán lại' : 'Đã chuyển sang ngừng bán');
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không cập nhật được trạng thái');
    }
  };

  const handleImportCsv = async (thu: boolean) => {
    if (!spCsv.trim() || spBusy) return;
    setSpBusy(true);
    try {
      const res = await importSanPham({ tenant: tenantId, csv: spCsv, thu });
      setSpPreview(res);
      if (!thu) {
        setSpCsv('');
        await loadSanPham();
        onToast('ok', `Đã nhập: +${res.them} thêm, ~${res.sua} sửa`);
      } else {
        onToast('ok', `Xem trước: +${res.them} thêm, ~${res.sua} sửa, ${res.loi?.length ?? 0} lỗi`);
      }
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Nhập CSV thất bại');
    } finally {
      setSpBusy(false);
    }
  };

  // ── Tri thức handlers ──
  const handleAddTriThuc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ttBusy) return;
    setTtBusy(true);
    try {
      if (ttKind === 'FAQ') {
        await addTriThucSource({
          tenant: tenantId,
          kind: 'FAQ',
          ten: ttFaqName.trim() || undefined,
          cauHoi: [{ hoi: ttFaqQ.trim(), dap: ttFaqA.trim() }],
        });
        setTtFaqName('');
        setTtFaqQ('');
        setTtFaqA('');
      } else {
        await addTriThucSource({ tenant: tenantId, kind: ttKind, uri: ttUri.trim() });
        setTtUri('');
      }
      await loadTriThuc();
      onToast('ok', 'Đã thêm nguồn tri thức');
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không thêm được nguồn tri thức');
    } finally {
      setTtBusy(false);
    }
  };

  const handleTogglePrivacy = async () => {
    try {
      const res = await setTriThucPrivacy(tenantId, !ttPrivate);
      setTtPrivate(Boolean(res.khongGuiModelNgoai));
      onToast('ok', 'Đã cập nhật chế độ bảo mật tri thức');
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không đổi được chế độ');
    }
  };

  const handleReloadTt = async (id: number) => {
    try {
      await reloadTriThuc(id, tenantId);
      await loadTriThuc();
      onToast('ok', 'Đã đưa nguồn vào hàng chờ nạp lại');
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không nạp lại được');
    }
  };

  const handleDeleteTt = async (id: number) => {
    setConfirmDeleteTt(null);
    try {
      await deleteTriThuc(id, tenantId);
      if (ttChunks?.id === id) setTtChunks(null);
      await loadTriThuc();
      onToast('ok', 'Đã xoá nguồn tri thức');
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không xoá được nguồn');
    }
  };

  const handleViewChunks = async (id: number) => {
    try {
      const res = await getTriThucChunks(id, tenantId);
      setTtChunks({ id, items: res.items ?? [] });
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không đọc được đoạn tri thức');
    }
  };

  const fieldsToRender = showExtraCols
    ? MAPPING_FIELDS
    : MAPPING_FIELDS.filter((f) => CORE_MAPPING_KEYS.includes(f.key));

  return (
    <>
      <div className="ag-head">
        <h1>Nguồn dữ liệu</h1>
        <span className="ag-head__sub">
          {BAN.csdl ? 'Nối cơ sở dữ liệu chỉ đọc qua Connector, bảng sản phẩm và kho tri thức của workspace.' : 'Bảng sản phẩm và tài liệu Agent dùng để trả lời khách.'}
        </span>
        <div className="ag-head__right">
          <div className="ms-tabs" role="tablist" aria-label="Loại nguồn dữ liệu">
            {BAN.csdl && (
              <button
                type="button"
                className="ms-tab"
                role="tab"
                aria-selected={subTab === 'csdl'}
                onClick={() => setSubTab('csdl')}
              >
                Cơ sở dữ liệu
              </button>
            )}
            <button
              type="button"
              className="ms-tab"
              role="tab"
              aria-selected={subTab === 'san-pham'}
              onClick={() => setSubTab('san-pham')}
            >
              Bảng sản phẩm
            </button>
            <button
              type="button"
              className="ms-tab"
              role="tab"
              aria-selected={subTab === 'tri-thuc'}
              onClick={() => setSubTab('tri-thuc')}
            >
              Tài liệu &amp; URL
            </button>
          </div>
          <button
            type="button"
            className="ms-btn ms-btn--sm"
            onClick={() => {
              if (subTab === 'csdl') void loadDb();
              else if (subTab === 'san-pham') void loadSanPham();
              else void loadTriThuc();
            }}
          >
            <Icon name="refresh" />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {subTab === 'csdl' && (
        <>
          {dbError ? (
            <div className="ms-state ms-state--bad">
              <Icon name="warn" md />
              <div className="ms-state__title">Không tải được nguồn cơ sở dữ liệu</div>
              <p className="ms-state__body">{dbError}</p>
              <button type="button" className="ms-btn ms-btn--sm" onClick={() => void loadDb()}>
                Thử lại
              </button>
            </div>
          ) : (
            <div className="ws-grid">
              <section className="op-the" aria-label="Nguồn cơ sở dữ liệu qua Connector">
                <header>
                  <span className="p3-kn__t">
                    <Icon name="database" />
                    <h3>Nguồn CSDL chỉ đọc</h3>
                  </span>
                  <span className="p3-kn__p">
                    <span className={`ms-pill ms-pill--${dbSources.length > 0 ? 'ok' : 'skip'}`}>{dbSources.length} nguồn</span>
                  </span>
                </header>
                <div className="p3-kn__b">
                  <p className="p3-ghi">
                    Mật khẩu cơ sở dữ liệu chỉ nằm trên máy chạy Connector. Máy chủ chỉ gửi tên bảng, ghép cột và nhận dòng sản phẩm; mọi lệnh ghi đều bị chặn.
                  </p>

                  {dbLoading ? (
                    <div className="ag-skel-row">
                      <span className="ms-skel ag-skel-w40" />
                      <span className="ms-skel ag-skel-w90" />
                    </div>
                  ) : dbSources.length > 0 ? (
                    <ul className="cn-ds">
                      {dbSources.map((src) => {
                        const c = src.csdl;
                        const hasSync = c && (c.them != null || c.sua != null);
                        return (
                          <li key={src.id} className="cn-hang cn-hang--nick">
                            <span className="cn-av">
                              <Icon name="database" />
                            </span>
                            <div className="cn-chu">
                              <b>{src.ten || src.id}</b>
                              <small>
                                {[
                                  !src.ten ? src.id : '',
                                  c?.engine === 'mysql' ? 'MySQL' : c?.engine === 'postgres' ? 'PostgreSQL' : c?.engine || '',
                                  c?.schema ? `CSDL ${c.schema}` : '',
                                  src.mayDangChay ? `chạy trên ${machineName(src.mayDangChay)}` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || 'Nguồn cơ sở dữ liệu'}
                              </small>
                            </div>
                            {dbStatusPill(src)}
                            <button
                              type="button"
                              className="p3-gat"
                              role="switch"
                              aria-checked={src.bat}
                              aria-label={`Bật nguồn ${src.ten || src.id}`}
                              onClick={() => void handleToggleDb(src)}
                            >
                              <i />
                            </button>
                            <div className="cn-lam">
                              {hasSync && (
                                <div className="dl-stat-row">
                                  <span>
                                    Đồng bộ cuối: +{(c.them ?? 0).toLocaleString('vi-VN')} thêm · ~{(c.sua ?? 0).toLocaleString('vi-VN')} sửa ·{' '}
                                    {c.ngung ?? 0} ngừng · {c.loi ?? 0} lỗi
                                  </span>
                                </div>
                              )}
                              <div className="p3-nut">
                                <button
                                  type="button"
                                  className="ms-btn ms-btn--sm"
                                  onClick={() => void handleRequestSchema(src.id)}
                                  disabled={dbBusy}
                                >
                                  Đọc bảng
                                </button>
                                <button
                                  type="button"
                                  className="ms-btn ms-btn--sm"
                                  onClick={() => setSelectedId(src.id)}
                                >
                                  Ghép cột
                                </button>
                                <button
                                  type="button"
                                  className="ms-btn ms-btn--sm"
                                  onClick={() => void handleSyncNow(src.id)}
                                  disabled={dbBusy}
                                >
                                  Đồng bộ ngay
                                </button>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="cn-phu">Chưa có nguồn CSDL nào. Tạo một nguồn bên dưới rồi gán chuỗi kết nối chỉ đọc trên máy Connector.</p>
                  )}

                  <form className="p3-form p3-form--hang" onSubmit={(e) => void handleAddDb(e)}>
                    <label className="ms-field">
                      <span className="ms-field__label">Thêm nguồn CSDL mới</span>
                      <input
                        className="ms-input"
                        value={newDbName}
                        onChange={(e) => setNewDbName(e.target.value)}
                        placeholder="Ví dụ: Kho hàng POS"
                        disabled={dbBusy}
                      />
                    </label>
                    <button type="submit" className="ms-btn" disabled={dbBusy || !newDbName.trim()}>
                      <Icon name="plus" />
                      <span>Thêm nguồn</span>
                    </button>
                  </form>

                  <div className="cn-lenh">
                    <p className="cn-phu">Khai báo chuỗi kết nối chỉ đọc ngay trên máy chạy Connector:</p>
                    <pre>
                      <code>nc-connector csdl dat {selectedSource?.id || 'ca_8'} --tep csdl.json</code>
                    </pre>
                  </div>
                </div>
              </section>

              <section className="op-the" aria-label="Chọn bảng và ghép cột vào sản phẩm">
                <header>
                  <span className="p3-kn__t">
                    <Icon name="table" />
                    <h3>Chọn bảng &amp; ghép cột</h3>
                  </span>
                  <span className="p3-kn__p">
                    <span className="ms-pill ms-pill--wait">{selectedSource?.ten || selectedSource?.id || 'Chưa chọn nguồn'}</span>
                  </span>
                </header>
                <div className="p3-kn__b">
                  {lastCmd && (
                    <div className="dl-cmd" role="status">
                      <span>
                        {nhanLenhConnector(lastCmd.loai)}
                        {lastCmd.loi ? ` — ${lastCmd.loi}` : ''}
                      </span>
                      <span
                        className={`ms-pill ms-pill--${
                          isConnectorCmdDone(lastCmd.trangThai)
                            ? 'ok'
                            : lastCmd.trangThai === 'FAILED' || lastCmd.trangThai === 'EXPIRED'
                              ? 'bad'
                              : 'wait'
                        }`}
                      >
                        {nhanTrangThaiLenh(lastCmd.trangThai)}
                      </span>
                    </div>
                  )}

                  {selectedSource ? (
                    <form className="p3-form" onSubmit={(e) => void handleSaveMapping(e)}>
                      <label className="ms-field">
                        <span className="ms-field__label">Bảng nguồn</span>
                        {tables.length > 0 ? (
                          <select
                            className="ms-select"
                            value={selectedTable || activeTableObj?.name || ''}
                            onChange={(e) => {
                              const nextName = e.target.value;
                              setSelectedTable(nextName);
                              const nextObj = tables.find((t) => t.name === nextName);
                              if (nextObj) setMapping(autoMapCsdlColumns(nextObj));
                            }}
                          >
                            {tables.map((t) => (
                              <option key={t.name} value={t.name}>
                                {t.name} ({t.columns.length} cột)
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            className="ms-input ms-mono"
                            value={selectedTable}
                            onChange={(e) => setSelectedTable(e.target.value)}
                            placeholder="products (hoặc bấm «Đọc bảng» để nạp từ Connector)"
                          />
                        )}
                      </label>

                      <div className="dl-map-grid">
                        {fieldsToRender.map((f) => (
                          <label key={f.key} className="ms-field">
                            <span className="ms-field__label">{f.label}</span>
                            {tableCols.length > 0 ? (
                              <select
                                className="ms-select"
                                value={mapping[f.key] ?? ''}
                                onChange={(e) => setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))}
                              >
                                {f.required ? (
                                  <option value="" disabled>
                                    — Chọn cột —
                                  </option>
                                ) : (
                                  <option value="">— Không ghép —</option>
                                )}
                                {tableCols.map((c) => (
                                  <option key={c.name} value={c.name}>
                                    {c.name} ({c.type || 'text'})
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                className="ms-input ms-mono"
                                value={mapping[f.key] ?? ''}
                                onChange={(e) => setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))}
                                placeholder="Tên cột trong bảng"
                              />
                            )}
                          </label>
                        ))}
                      </div>

                      <div className="ws-pref-grid">
                        <label className="ms-field">
                          <span className="ms-field__label">Lịch đồng bộ (phút)</span>
                          <input
                            className="ms-input"
                            type="number"
                            min={1}
                            max={1440}
                            value={lichPhut}
                            onChange={(e) => setLichPhut(e.target.value)}
                          />
                        </label>
                        <label className="ms-field">
                          <span className="ms-field__label">Giới hạn dòng (1–2000)</span>
                          <input
                            className="ms-input"
                            type="number"
                            min={1}
                            max={2000}
                            value={gioiHan}
                            onChange={(e) => setGioiHan(e.target.value)}
                          />
                        </label>
                      </div>

                      {showExtraCols && (
                        <label className="ms-field">
                          <span className="ms-field__label">Cột sắp xếp (tuỳ chọn)</span>
                          <input
                            className="ms-input ms-mono"
                            value={khoaSapXep}
                            onChange={(e) => setKhoaSapXep(e.target.value)}
                            placeholder="id"
                          />
                        </label>
                      )}

                      <div className="p3-nut">
                        <button type="submit" className="ms-btn ms-btn--primary" disabled={dbBusy}>
                          Lưu ghép cột
                        </button>
                        <button
                          type="button"
                          className="ms-btn"
                          onClick={() => void handleSyncNow(selectedSource.id)}
                          disabled={dbBusy}
                        >
                          Đồng bộ ngay
                        </button>
                        <button
                          type="button"
                          className="ms-btn ms-btn--ghost ms-btn--sm"
                          onClick={() => setShowExtraCols((v) => !v)}
                        >
                          {showExtraCols ? 'Ẩn cột mở rộng' : 'Thêm cột mở rộng'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <p className="p3-ghi">Tạo một nguồn CSDL ở cột bên trái để bắt đầu chọn bảng và ghép cột vào danh mục sản phẩm.</p>
                  )}
                </div>
              </section>
            </div>
          )}
        </>
      )}

      {subTab === 'san-pham' && (
        <div className="ag-stack">
          <div className="ws-grid">
            <section className="op-the" aria-label="Thêm sản phẩm thủ công">
              <header>
                <span className="p3-kn__t">
                  <Icon name="plus" />
                  <h3>Thêm sản phẩm</h3>
                </span>
                <span className="p3-kn__p">
                  <span className="ms-pill ms-pill--ok">{fmtSo(spTotal)} sản phẩm</span>
                </span>
              </header>
              <div className="p3-kn__b">
                <form className="p3-form" onSubmit={(e) => void handleCreateSp(e)}>
                  <div className="dl-map-grid">
                    <label className="ms-field">
                      <span className="ms-field__label">Tên sản phẩm *</span>
                      <input
                        className="ms-input"
                        value={spForm.ten}
                        onChange={(e) => setSpForm((p) => ({ ...p, ten: e.target.value }))}
                        placeholder="Cà phê sữa"
                        disabled={!spCanEdit || spBusy}
                      />
                    </label>
                    <label className="ms-field">
                      <span className="ms-field__label">Giá (VNĐ)</span>
                      <input
                        className="ms-input"
                        type="number"
                        value={spForm.gia}
                        onChange={(e) => setSpForm((p) => ({ ...p, gia: e.target.value }))}
                        placeholder="1450000"
                        disabled={!spCanEdit || spBusy}
                      />
                    </label>
                    <label className="ms-field">
                      <span className="ms-field__label">Mã SP</span>
                      <input
                        className="ms-input ms-mono"
                        value={spForm.ma}
                        onChange={(e) => setSpForm((p) => ({ ...p, ma: e.target.value }))}
                        placeholder="SP001"
                        disabled={!spCanEdit || spBusy}
                      />
                    </label>
                    <label className="ms-field">
                      <span className="ms-field__label">Đơn vị / Nhóm</span>
                      <input
                        className="ms-input"
                        value={spForm.donVi}
                        onChange={(e) => setSpForm((p) => ({ ...p, donVi: e.target.value }))}
                        placeholder="ly / cái"
                        disabled={!spCanEdit || spBusy}
                      />
                    </label>
                  </div>
                  <div className="p3-nut">
                    <button type="submit" className="ms-btn ms-btn--primary" disabled={!spCanEdit || spBusy || !spForm.ten.trim()}>
                      <Icon name="plus" />
                      <span>Lưu sản phẩm</span>
                    </button>
                  </div>
                </form>
              </div>
            </section>

            <section className="op-the" aria-label="Nhập nhanh từ CSV">
              <header>
                <span className="p3-kn__t">
                  <Icon name="table" />
                  <h3>Nhập CSV hàng loạt</h3>
                </span>
              </header>
              <div className="p3-kn__b">
                <label className="ms-field">
                  <span className="ms-field__label">Nội dung CSV (cột: ma,ten,gia,don_vi,nhom)</span>
                  <textarea
                    className="ms-textarea ms-mono"
                    rows={4}
                    value={spCsv}
                    onChange={(e) => setSpCsv(e.target.value)}
                    placeholder={'ma,ten,gia,don_vi\nSP01,Cà phê sữa,25000,ly'}
                    disabled={!spCanEdit || spBusy}
                  />
                </label>
                {spPreview && (
                  <p className="ag-ok-box" role="status">
                    {spPreview.thu ? 'Xem trước' : 'Đã nhập'}: +{spPreview.them} thêm · ~{spPreview.sua} sửa · {spPreview.khongDoiDong} giữ nguyên
                    {spPreview.loi?.length ? ` · ${spPreview.loi.length} dòng lỗi` : ''}
                  </p>
                )}
                <div className="p3-nut">
                  <button type="button" className="ms-btn" onClick={() => void handleImportCsv(true)} disabled={!spCanEdit || spBusy || !spCsv.trim()}>
                    Xem trước
                  </button>
                  <button type="button" className="ms-btn ms-btn--primary" onClick={() => void handleImportCsv(false)} disabled={!spCanEdit || spBusy || !spCsv.trim()}>
                    Nhập vào bảng
                  </button>
                </div>
              </div>
            </section>
          </div>

          <section className="op-the" aria-label="Danh sách sản phẩm">
            <header>
              <span className="p3-kn__t">
                <Icon name="table" />
                <h3>Danh mục sản phẩm ({fmtSo(spTotal)})</h3>
              </span>
              <div className="ag-head__right">
                <input
                  className="ms-input"
                  type="search"
                  value={spSearch}
                  onChange={(e) => setSpSearch(e.target.value)}
                  placeholder="Tìm mã hoặc tên…"
                  aria-label="Tìm sản phẩm"
                />
                <select
                  className="ms-select"
                  value={spFilter}
                  onChange={(e) => setSpFilter(e.target.value as '' | 'BAN' | 'NGUNG')}
                  aria-label="Lọc trạng thái sản phẩm"
                >
                  <option value="">Tất cả</option>
                  <option value="BAN">Đang bán</option>
                  <option value="NGUNG">Ngừng bán</option>
                </select>
              </div>
            </header>
            <div className="p3-kn__b">
              {spLoading ? (
                <div className="ag-skel-row">
                  <span className="ms-skel ag-skel-w70" />
                  <span className="ms-skel ag-skel-w90" />
                </div>
              ) : spItems.length === 0 ? (
                <p className="p3-ghi">Chưa có sản phẩm nào khớp bộ lọc.</p>
              ) : (
                <div className="ag-table-wrap">
                  <table className="ms-table">
                    <thead>
                      <tr>
                        <th>Mã</th>
                        <th>Tên sản phẩm</th>
                        <th>Đơn vị</th>
                        <th className="ms-num">Giá</th>
                        <th>Trạng thái</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {spItems.map((sp) => (
                        <tr key={sp.id}>
                          <td className="ms-mono">{sp.ma || '—'}</td>
                          <td>{sp.ten}</td>
                          <td>{sp.donVi || '—'}</td>
                          <td className="ms-num">{formatMoney(sp.gia)}</td>
                          <td>
                            <span className={`ms-pill ms-pill--${sp.trangThai === 'NGUNG' ? 'skip' : 'ok'}`}>
                              {sp.trangThai === 'NGUNG' ? 'Ngừng bán' : 'Đang bán'}
                            </span>
                          </td>
                          <td>
                            {spCanEdit && (
                              <button
                                type="button"
                                className="ms-btn ms-btn--sm ms-btn--ghost"
                                onClick={() => void handleToggleSp(sp)}
                              >
                                {sp.trangThai === 'NGUNG' ? 'Mở bán' : 'Ngừng bán'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {subTab === 'tri-thuc' && (
        <div className="ws-grid">
          <section className="op-the" aria-label="Thêm nguồn tri thức">
            <header>
              <span className="p3-kn__t">
                <Icon name="globe" />
                <h3>Thêm tài liệu, URL hoặc FAQ</h3>
              </span>
            </header>
            <div className="p3-kn__b">
              {BAN.nhungTriThuc && (
                <div className="p3-hang">
                  <span>
                    <b>Không gửi dữ liệu ra mô hình ngoài</b>
                    <small>Bật để chỉ tìm kiếm từ khoá nội bộ khi nhúng tri thức.</small>
                  </span>
                  <button
                    type="button"
                    className="p3-gat"
                    role="switch"
                    aria-checked={ttPrivate}
                    aria-label="Không gửi dữ liệu ra mô hình ngoài"
                    disabled={!ttCanManage || ttLoading}
                    onClick={() => void handleTogglePrivacy()}
                  >
                    <i />
                  </button>
                </div>
              )}

              <form className="p3-form" onSubmit={(e) => void handleAddTriThuc(e)}>
                <label className="ms-field">
                  <span className="ms-field__label">Loại nguồn</span>
                  <select
                    className="ms-select"
                    value={ttKind}
                    onChange={(e) => setTtKind(e.target.value as 'URL' | 'SITEMAP' | 'GSHEET' | 'CSV' | 'FAQ')}
                    disabled={!ttCanManage || ttBusy}
                  >
                    <option value="URL">Trang web (URL https://)</option>
                    <option value="SITEMAP">Sitemap XML</option>
                    <option value="GSHEET">Google Sheet công khai</option>
                    <option value="CSV">Link tệp CSV</option>
                    <option value="FAQ">Hỏi đáp nhập tay (FAQ)</option>
                  </select>
                </label>

                {ttKind === 'FAQ' ? (
                  <>
                    <label className="ms-field">
                      <span className="ms-field__label">Tên bộ câu hỏi</span>
                      <input
                        className="ms-input"
                        value={ttFaqName}
                        onChange={(e) => setTtFaqName(e.target.value)}
                        placeholder="Chính sách đổi trả"
                        disabled={!ttCanManage || ttBusy}
                      />
                    </label>
                    <label className="ms-field">
                      <span className="ms-field__label">Câu hỏi khách thường hỏi</span>
                      <input
                        className="ms-input"
                        value={ttFaqQ}
                        onChange={(e) => setTtFaqQ(e.target.value)}
                        placeholder="Đổi hàng trong mấy ngày?"
                        disabled={!ttCanManage || ttBusy}
                      />
                    </label>
                    <label className="ms-field">
                      <span className="ms-field__label">Câu trả lời chuẩn</span>
                      <textarea
                        className="ms-textarea"
                        rows={3}
                        value={ttFaqA}
                        onChange={(e) => setTtFaqA(e.target.value)}
                        placeholder="Đổi trong 7 ngày, còn tem và hoá đơn."
                        disabled={!ttCanManage || ttBusy}
                      />
                    </label>
                  </>
                ) : (
                  <label className="ms-field">
                    <span className="ms-field__label">Đường dẫn (https://)</span>
                    <input
                      className="ms-input ms-mono"
                      value={ttUri}
                      onChange={(e) => setTtUri(e.target.value)}
                      placeholder="https://cua-hang.example/chinh-sach"
                      disabled={!ttCanManage || ttBusy}
                    />
                  </label>
                )}

                <div className="p3-nut">
                  <button
                    type="submit"
                    className="ms-btn ms-btn--primary"
                    disabled={!ttCanManage || ttBusy || (ttKind === 'FAQ' ? !ttFaqQ.trim() || !ttFaqA.trim() : !ttUri.trim())}
                  >
                    <Icon name="plus" />
                    <span>Thêm nguồn tri thức</span>
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section className="op-the" aria-label="Danh sách nguồn tri thức">
            <header>
              <span className="p3-kn__t">
                <Icon name="database" />
                <h3>Kho tri thức hiện có</h3>
              </span>
              <span className="p3-kn__p">
                <span className="ms-pill ms-pill--skip">{ttItems.length} nguồn</span>
              </span>
            </header>
            <div className="p3-kn__b">
              {ttLoading ? (
                <div className="ag-skel-row">
                  <span className="ms-skel ag-skel-w70" />
                </div>
              ) : ttItems.length === 0 ? (
                <p className="p3-ghi">Chưa có nguồn tài liệu nào trong kho tri thức.</p>
              ) : (
                <div className="ws-list">
                  {ttItems.map((it) => (
                    <div key={it.id} className="ws-row">
                      <div className="ws-row__info">
                        <b>
                          {nhanLoaiTriThuc(it.kind)} · {it.uri || `#${it.id}`}
                        </b>
                        <small>
                          {fmtSo(it.soDoan)} đoạn{it.loi ? ` · Lỗi: ${it.loi}` : ''}
                        </small>
                      </div>
                      <div className="ws-row__act">
                        {triThucPill(it.trangThai)}
                        <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost" onClick={() => void handleViewChunks(it.id)}>
                          Xem đoạn
                        </button>
                        {ttCanManage && (
                          <>
                            <button type="button" className="ms-btn ms-btn--sm" onClick={() => void handleReloadTt(it.id)}>
                              Nạp lại
                            </button>
                            <button
                              type="button"
                              className="ms-btn ms-btn--sm ms-btn--ghost cn-nguy"
                              onClick={() => setConfirmDeleteTt(it.id)}
                            >
                              Xoá
                            </button>
                          </>
                        )}
                      </div>
                      {confirmDeleteTt === it.id && (
                        <ConfirmBox
                          label="Xác nhận xoá nguồn tri thức"
                          question={`Xoá nguồn ${it.uri || `#${it.id}`}? Trợ lý không dùng ${it.soDoan} đoạn của nguồn này nữa.`}
                          confirmText="Xoá nguồn"
                          onConfirm={() => void handleDeleteTt(it.id)}
                          onCancel={() => setConfirmDeleteTt(null)}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {ttChunks && (
                <div className="ag-kv-box">
                  <div className="p3-nut">
                    <b>Các đoạn đã trích (nguồn #{ttChunks.id})</b>
                    <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost ag-inline-end" onClick={() => setTtChunks(null)}>
                      Đóng
                    </button>
                  </div>
                  {ttChunks.items.length === 0 ? (
                    <p className="cn-phu">Nguồn chưa có đoạn nào (đang chờ nạp).</p>
                  ) : (
                    <div className="cv-nts">
                      {ttChunks.items.slice(0, 8).map((c) => (
                        <div key={c.thuTu} className="cv-nt">
                          {c.tieuDe && <small>{c.tieuDe}</small>}
                          <span>{c.noiDung}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
