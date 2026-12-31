import { useCallback, useEffect, useState } from 'react';
import { BAN } from '../lib/ban';
import { listHttpTools, listLuat, rollbackLuat, saveLuat, testLuat } from '../lib/crm-api';
import { chuViecKem, doiViecChinh, viecChinh } from '../lib/luat-viec';
import type {
  HttpToolItem,
  LuatChayThuRes,
  LuatItem,
  LuatPhienBanItem,
  LuatThi,
  QuyTrinhAction,
  QuyTrinhBuoc,
  QuyTrinhBuocLoai,
} from '../lib/types';
import { Icon } from './Icons';

interface Props {
  tenantId: number;
  onToast: (loai: 'ok' | 'bad' | 'wait', chu: string) => void;
}

/** Chỗ sửa chưa lưu theo workspace, để rời màn rồi quay lại vẫn còn. `goc` là phiên bản lúc bắt đầu sửa. */
const unsaved = new Map<number, { goc: number | null; luat: LuatItem[]; selectedIdx: number; ghiChu: string }>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (unsaved.size > 0) e.preventDefault();
  });
}

const STEP_LABELS: Record<QuyTrinhBuocLoai, string> = {
  HOI: 'Hỏi thêm',
  TRA_DU_LIEU: 'Tra dữ liệu',
  GOI_API: 'Gọi API',
  NEU: 'Rẽ nhánh',
  TRA_LOI: 'Trả lời',
  GOI_NGUOI: 'Gọi người',
};

function getQuyTrinhAction(rule: LuatItem): QuyTrinhAction | null {
  const found = rule.thi.find((t): t is QuyTrinhAction => t.loai === 'QUY_TRINH');
  return found ?? null;
}

function summarizeRule(rule: LuatItem): string {
  const khiStr =
    rule.khi.loai === 'SDT'
      ? 'Khi: khách gửi SĐT'
      : rule.khi.loai === 'TIN_BAT_KY'
        ? 'Khi: mọi tin nhắn'
        : `Khi: từ khoá ${(rule.khi.tuKhoa ?? []).slice(0, 3).map((t) => `«${t}»`).join(', ') || 'theo ý khách'}`;
  const qt = getQuyTrinhAction(rule);
  if (qt) return `${khiStr} · Quy trình ${qt.buoc.length} bước`;
  const kem = chuViecKem(rule.thi);
  const duoi = kem ? `, ${kem}` : '';
  const main = viecChinh(rule.thi)?.loai;
  if (main === 'GOI_NGUOI') return `${khiStr} · Gọi nhân viên${duoi}`;
  if (main === 'CAU_CO_DINH') return `${khiStr} · Câu cố định${duoi}`;
  if (main === 'IM_LANG') return `${khiStr} · Im lặng${duoi}`;
  return `${khiStr} · Trợ lý trả lời${duoi}`;
}

function ruleBadge(rule: LuatItem) {
  if (getQuyTrinhAction(rule)) return <span className="ms-pill ms-pill--ok">Quy trình</span>;
  if (rule.thi.some((t) => t.loai === 'GOI_NGUOI')) return <span className="ms-pill ms-pill--wait">Gọi người</span>;
  return <span className="ms-pill ms-pill--skip">Luật đơn</span>;
}

export function makeSampleRule(): LuatItem {
  return {
    ten: 'Hỏi giá & tra sản phẩm nhiều bước',
    bat: true,
    khi: { loai: 'Y_DINH', tuKhoa: ['báo giá', 'gói'], moHinh: false },
    va: {},
    thi: [
      {
        loai: 'QUY_TRINH',
        tranBuoc: 20,
        hanPhut: 60,
        buoc: [
          {
            ma: 'hoi_ten',
            loai: 'HOI',
            chu: 'Anh chị muốn hỏi giá sản phẩm nào ạ?',
            luuVao: 'ten_sp',
            kieu: 'CHU',
            tranHoi: 2,
          },
          {
            ma: 'tra_sp',
            loai: 'TRA_DU_LIEU',
            nguon: 'SAN_PHAM',
            cau: '{ten_sp}',
            luuVao: 'ket_qua',
          },
          {
            ma: 'bao_gia',
            loai: 'TRA_LOI',
            chu: 'Dạ thông tin sản phẩm {ten_sp}: {ket_qua.chu}',
          },
        ],
      },
    ],
  };
}

function makeBlankWorkflowRule(idx: number): LuatItem {
  return {
    ten: `Quy trình trả lời #${idx}`,
    bat: true,
    khi: { loai: 'Y_DINH', tuKhoa: ['tư vấn'], moHinh: false },
    va: {},
    thi: [
      {
        loai: 'QUY_TRINH',
        tranBuoc: 20,
        hanPhut: 60,
        buoc: [
          {
            ma: 'hoi_buoc_1',
            loai: 'HOI',
            chu: 'Anh chị cần hỗ trợ thông tin gì ạ?',
            luuVao: 'thong_tin',
            kieu: 'CHU',
            tranHoi: 2,
          },
          {
            ma: 'tra_loi_1',
            loai: 'TRA_LOI',
            chu: 'Cảm ơn anh chị đã cung cấp: {thong_tin}.',
          },
        ],
      },
    ],
  };
}

function createStep(loai: QuyTrinhBuocLoai, index: number, existing: QuyTrinhBuoc[]): QuyTrinhBuoc {
  const used = new Set(existing.map((b) => b.ma));
  let n = index + 1;
  const prefix =
    loai === 'HOI'
      ? 'hoi'
      : loai === 'TRA_DU_LIEU'
        ? 'tra'
        : loai === 'GOI_API'
          ? 'api'
          : loai === 'NEU'
            ? 'neu'
            : loai === 'TRA_LOI'
              ? 'tra_loi'
              : 'goi_nguoi';
  while (used.has(`${prefix}_${n}`)) n++;
  const ma = `${prefix}_${n}`;
  if (loai === 'HOI') return { ma, loai, chu: 'Anh chị vui lòng cho biết thêm thông tin?', luuVao: `bien_${n}`, kieu: 'CHU', tranHoi: 2 };
  if (loai === 'TRA_DU_LIEU') return { ma, loai, nguon: 'SAN_PHAM', cau: '{cau}', luuVao: `du_lieu_${n}` };
  if (loai === 'GOI_API') return { ma, loai, congCu: 'tra_don', thamSo: { ma: '{cau}' }, luuVao: `kq_api_${n}` };
  if (loai === 'NEU') return { ma, loai, bien: existing.find((b) => b.luuVao)?.luuVao || 'cau', sai: 'XONG' };
  if (loai === 'TRA_LOI') return { ma, loai, chu: 'Dạ em đã tiếp nhận thông tin của anh chị.' };
  return { ma, loai, lyDo: 'Chuyển nhân viên hỗ trợ tiếp', chu: 'Em xin chuyển nhân viên hỗ trợ anh chị ngay ạ.' };
}

function parseParamsText(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim();
    if (k && v) out[k] = v;
  }
  return out;
}

function formatParamsText(obj?: Record<string, string>): string {
  if (!obj) return '';
  return Object.entries(obj)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

export function QuyTrinhView({ tenantId, onToast }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [duocSua, setDuocSua] = useState(false);
  const [ghiBat, setGhiBat] = useState(true);
  const [phienBan, setPhienBan] = useState<number | null>(null);
  const [luat, setLuat] = useState<LuatItem[]>([]);
  const [lichSu, setLichSu] = useState<LuatPhienBanItem[]>([]);
  const [httpTools, setHttpTools] = useState<HttpToolItem[]>([]);
  const [httpToolsLoaded, setHttpToolsLoaded] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [dirty, setDirty] = useState(false);
  /** Có bản mới hơn bản đang sửa dở (người khác vừa lưu). */
  const [newerVersion, setNewerVersion] = useState<number | null>(null);
  const [ghiChu, setGhiChu] = useState('');
  const [saving, setSaving] = useState(false);

  // Simulator state
  const [simKenh, setSimKenh] = useState('WEB_CHAT');
  const [simCau, setSimCau] = useState('Cho mình hỏi báo giá');
  const [simReplies, setSimReplies] = useState('Cà phê sữa');
  const [simBusy, setSimBusy] = useState(false);
  const [simResult, setSimResult] = useState<LuatChayThuRes | null>(null);

  const loadHttpToolsOnce = useCallback(async () => {
    if (httpToolsLoaded) return;
    setHttpToolsLoaded(true);
    try {
      const toolsRes = await listHttpTools(tenantId);
      setHttpTools(toolsRes.ds ?? []);
    } catch {
      setHttpTools([]);
    }
  }, [httpToolsLoaded, tenantId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listLuat(tenantId);
      setDuocSua(Boolean(res.duocSua));
      setGhiBat(Boolean(res.ghiBat));
      const latest = typeof res.phienBan === 'number' && res.phienBan > 0 ? res.phienBan : null;
      const kept = unsaved.get(tenantId);
      setPhienBan(kept ? kept.goc : latest);
      setNewerVersion(kept && kept.goc !== latest ? latest : null);
      setLuat(kept?.luat ?? res.luat ?? []);
      setLichSu(res.lichSu ?? []);
      setSelectedIdx(kept?.selectedIdx ?? 0);
      setGhiChu(kept?.ghiChu ?? '');
      setDirty(Boolean(kept));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được quy trình trả lời');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (dirty) unsaved.set(tenantId, { goc: phienBan, luat, selectedIdx, ghiChu });
  }, [dirty, tenantId, phienBan, luat, selectedIdx, ghiChu]);

  const discard = () => {
    unsaved.delete(tenantId);
    void load();
  };

  const canWrite = duocSua && ghiBat;
  const activeRule = luat[selectedIdx] ?? null;
  const activeQt = activeRule ? getQuyTrinhAction(activeRule) : null;

  const updateRule = (idx: number, patch: (r: LuatItem) => LuatItem) => {
    setLuat((prev) => prev.map((r, i) => (i === idx ? patch(r) : r)));
    setDirty(true);
  };

  const handleAddRule = (sample: boolean) => {
    const item = sample ? makeSampleRule() : makeBlankWorkflowRule(luat.length + 1);
    setLuat((prev) => {
      const next = [...prev, item];
      setSelectedIdx(next.length - 1);
      return next;
    });
    setDirty(true);
  };

  const handleDeleteRule = (idx: number) => {
    setLuat((prev) => prev.filter((_, i) => i !== idx));
    setSelectedIdx((cur) => Math.max(0, cur >= idx ? cur - 1 : cur));
    setDirty(true);
  };

  const handleMoveRule = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= luat.length) return;
    setLuat((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      if (item) next.splice(target, 0, item);
      return next;
    });
    setSelectedIdx(target);
    setDirty(true);
  };

  const setRuleMode = (mode: 'QUY_TRINH' | 'CAU_CO_DINH' | 'TRA_LOI' | 'GOI_NGUOI' | 'IM_LANG') => {
    if (!activeRule) return;
    updateRule(selectedIdx, (r) => {
      let moi: LuatThi;
      if (mode === 'QUY_TRINH') {
        const blank = makeBlankWorkflowRule(selectedIdx + 1);
        moi = getQuyTrinhAction(r) ?? { loai: 'QUY_TRINH', tranBuoc: 20, hanPhut: 60, buoc: getQuyTrinhAction(blank)?.buoc ?? [] };
      } else if (mode === 'CAU_CO_DINH') {
        moi = { loai: 'CAU_CO_DINH', chu: 'Cảm ơn anh chị đã nhắn tin.' };
      } else if (mode === 'TRA_LOI') {
        moi = { loai: 'TRA_LOI', chiDan: 'Trả lời lịch sự theo bảng sản phẩm.' };
      } else if (mode === 'GOI_NGUOI') {
        moi = { loai: 'GOI_NGUOI', lyDo: 'Cần nhân viên hỗ trợ trực tiếp' };
      } else {
        moi = { loai: 'IM_LANG' };
      }
      return { ...r, thi: doiViecChinh(r.thi, moi) };
    });
  };

  const updateQt = (patch: (q: QuyTrinhAction) => QuyTrinhAction) => {
    if (!activeRule) return;
    updateRule(selectedIdx, (r) => ({
      ...r,
      thi: r.thi.map((t) => (t.loai === 'QUY_TRINH' ? patch(t) : t)),
    }));
  };

  const updateStep = (stepIdx: number, patch: Partial<QuyTrinhBuoc>) => {
    updateQt((q) => ({
      ...q,
      buoc: q.buoc.map((b, i) => (i === stepIdx ? { ...b, ...patch } : b)),
    }));
  };

  const addStep = (loai: QuyTrinhBuocLoai) => {
    if (loai === 'GOI_API') void loadHttpToolsOnce();
    updateQt((q) => ({
      ...q,
      buoc: [...q.buoc, createStep(loai, q.buoc.length, q.buoc)],
    }));
  };

  const removeStep = (stepIdx: number) => {
    updateQt((q) => ({
      ...q,
      buoc: q.buoc.length > 1 ? q.buoc.filter((_, i) => i !== stepIdx) : q.buoc,
    }));
  };

  const moveStep = (stepIdx: number, dir: -1 | 1) => {
    updateQt((q) => {
      const target = stepIdx + dir;
      if (target < 0 || target >= q.buoc.length) return q;
      const next = [...q.buoc];
      const [item] = next.splice(stepIdx, 1);
      if (item) next.splice(target, 0, item);
      return { ...q, buoc: next };
    });
  };

  const handleSave = async () => {
    if (!canWrite || saving) return;
    setSaving(true);
    try {
      const res = await saveLuat({
        tenant: tenantId,
        goc: phienBan,
        luat,
        ghiChu: ghiChu.trim() || undefined,
      });
      unsaved.delete(tenantId);
      setPhienBan(res.phienBan);
      setLuat(res.luat);
      setDirty(false);
      setGhiChu('');
      onToast('ok', res.khongDoi ? 'Không có thay đổi mới' : `Đã lưu phiên bản v${res.phienBan}`);
      await load();
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không lưu được phiên bản quy trình');
    } finally {
      setSaving(false);
    }
  };

  const handleRollback = async (ve: number) => {
    if (!canWrite || saving || phienBan == null) return;
    setSaving(true);
    try {
      const res = await rollbackLuat({ tenant: tenantId, goc: phienBan, ve });
      unsaved.delete(tenantId);
      setPhienBan(res.phienBan);
      setLuat(res.luat);
      setDirty(false);
      onToast('ok', `Đã quay lại nội dung bản v${ve} (tạo bản v${res.phienBan})`);
      await load();
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không quay lại được phiên bản');
    } finally {
      setSaving(false);
    }
  };

  const handleRunTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simCau.trim() || simBusy) return;
    setSimBusy(true);
    try {
      const traLoi = simReplies
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10);
      const res = await testLuat({
        tenant: tenantId,
        cau: simCau.trim(),
        kenh: simKenh,
        luat: luat.length > 0 ? luat : undefined,
        traLoi: traLoi.length > 0 ? traLoi : undefined,
      });
      setSimResult(res);
      onToast('ok', res.khop ? `Khớp luật «${res.khop.ten}»` : 'Không có luật nào khớp câu này');
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Chạy thử thất bại');
    } finally {
      setSimBusy(false);
    }
  };

  const chinh = activeRule ? viecChinh(activeRule.thi) : null;
  const kem = activeRule ? chuViecKem(activeRule.thi) : null;
  const currentMode =
    chinh?.loai === 'QUY_TRINH' || chinh?.loai === 'CAU_CO_DINH' || chinh?.loai === 'GOI_NGUOI' || chinh?.loai === 'IM_LANG' ? chinh.loai : 'TRA_LOI';

  const qtRes = simResult?.quyTrinh && !('loi' in simResult.quyTrinh) ? simResult.quyTrinh : null;
  const qtErr = simResult?.quyTrinh && 'loi' in simResult.quyTrinh ? simResult.quyTrinh.loi : null;

  return (
    <>
      <div className="ag-head">
        <h1>Quy trình trả lời</h1>
        <span className="ag-head__sub">Thiết lập luật Khi / Và / Thì và quy trình nhiều bước; chạy thử xem từng bước trước khi lưu.</span>
        <div className="ag-head__right">
          <span className="ms-pill ms-pill--skip">{phienBan ? `Bản v${phienBan}` : 'Chưa lưu'}</span>
          {dirty && (
            <>
              <span className="ms-pill ms-pill--wait">Chưa lưu thay đổi</span>
              <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost" disabled={saving} onClick={discard}>
                Bỏ thay đổi
              </button>
            </>
          )}
          {canWrite && (
            <>
              <button type="button" className="ms-btn ms-btn--sm" onClick={() => handleAddRule(false)}>
                <Icon name="plus" />
                <span>Thêm quy trình</span>
              </button>
              <button
                type="button"
                className="ms-btn ms-btn--sm ms-btn--primary"
                disabled={!dirty || saving}
                aria-busy={saving ? 'true' : undefined}
                onClick={() => void handleSave()}
              >
                Lưu phiên bản
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="ms-state ms-state--bad">
          <Icon name="warn" md />
          <div className="ms-state__title">Không tải được quy trình trả lời</div>
          <p className="ms-state__body">{error}</p>
          <button type="button" className="ms-btn ms-btn--sm" onClick={() => void load()}>
            Thử lại
          </button>
        </div>
      )}

      {!error && dirty && newerVersion !== null && (
        <p className="ag-alert" role="alert">
          Người khác đã lưu bản v{newerVersion} trong lúc bạn sửa. Chép lại phần cần giữ, bấm «Bỏ thay đổi» rồi sửa trên bản mới.
        </p>
      )}

      {!error && (
        <div className="qt-grid">
          <div className="qt-col">
            <section className="op-the" aria-label="Danh sách luật và quy trình">
              <header>
                <span className="p3-kn__t">
                  <Icon name="workflow" />
                  <h3>Danh sách luật</h3>
                </span>
                <span className="p3-kn__p">
                  <span className={`ms-pill ms-pill--${luat.length > 0 ? 'ok' : 'skip'}`}>{luat.length} luật</span>
                </span>
              </header>
              <div className="p3-kn__b">
                {loading ? (
                  <div className="ag-skel-row">
                    <span className="ms-skel ag-skel-w70" />
                    <span className="ms-skel ag-skel-w90" />
                  </div>
                ) : luat.length === 0 ? (
                  <p className="p3-ghi">Chưa có luật hay quy trình nào. Bấm «Tạo mẫu tra sản phẩm» để thử ngay một quy trình nhiều bước.</p>
                ) : (
                  <div className="qt-steps">
                    {luat.map((r, i) => (
                      <div
                        key={r.id ?? `draft-${i}`}
                        className={`qt-rule${i === selectedIdx ? ' is-on' : ''}`}
                        onClick={() => setSelectedIdx(i)}
                      >
                        <div className="qt-rule__info">
                          <b>
                            {i + 1}. {r.ten}
                          </b>
                          <small>{summarizeRule(r)}</small>
                        </div>
                        <div className="qt-rule__act" onClick={(e) => e.stopPropagation()}>
                          {ruleBadge(r)}
                          <button
                            type="button"
                            className="p3-gat"
                            role="switch"
                            aria-checked={r.bat}
                            aria-label={`Bật luật ${r.ten}`}
                            disabled={!canWrite}
                            onClick={() => updateRule(i, (cur) => ({ ...cur, bat: !cur.bat }))}
                          >
                            <i />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {canWrite && (
                  <div className="p3-nut">
                    <button type="button" className="ms-btn ms-btn--sm" onClick={() => handleAddRule(false)}>
                      <Icon name="plus" />
                      <span>Thêm quy trình mới</span>
                    </button>
                    <button type="button" className="ms-btn ms-btn--sm" onClick={() => handleAddRule(true)}>
                      Tạo mẫu tra sản phẩm
                    </button>
                  </div>
                )}
              </div>
            </section>

            {activeRule && (
              <section className="op-the" aria-label="Soạn chi tiết quy trình">
                <header>
                  <span className="p3-kn__t">
                    <Icon name="workflow" />
                    <h3>Chi tiết: {activeRule.ten}</h3>
                  </span>
                  <span className="p3-kn__p">
                    {activeQt ? (
                      <span className="ms-pill ms-pill--ok">{activeQt.buoc.length} bước</span>
                    ) : (
                      ruleBadge(activeRule)
                    )}
                  </span>
                </header>
                <div className="p3-kn__b">
                  <div className="qt-step__grid">
                    <label className="ms-field">
                      <span className="ms-field__label">Tên luật</span>
                      <input
                        className="ms-input"
                        value={activeRule.ten}
                        onChange={(e) => updateRule(selectedIdx, (r) => ({ ...r, ten: e.target.value }))}
                        disabled={!canWrite}
                      />
                    </label>
                    <label className="ms-field">
                      <span className="ms-field__label">Điều kiện Khi</span>
                      <select
                        className="ms-select"
                        value={activeRule.khi.loai}
                        onChange={(e) => {
                          const loai = e.target.value as 'Y_DINH' | 'SDT' | 'TIN_BAT_KY';
                          updateRule(selectedIdx, (r) => ({
                            ...r,
                            khi: loai === 'Y_DINH' ? { loai, tuKhoa: r.khi.tuKhoa ?? ['báo giá'], moHinh: false } : { loai },
                          }));
                        }}
                        disabled={!canWrite}
                      >
                        <option value="Y_DINH">Khách nói về chủ đề / từ khoá</option>
                        <option value="SDT">Khách gửi số điện thoại</option>
                        <option value="TIN_BAT_KY">Mọi tin nhắn khách gửi</option>
                      </select>
                    </label>
                  </div>

                  {activeRule.khi.loai === 'Y_DINH' && (
                    <label className="ms-field">
                      <span className="ms-field__label">Từ khoá kích hoạt (cách nhau dấu phẩy)</span>
                      <input
                        className="ms-input"
                        value={(activeRule.khi.tuKhoa ?? []).join(', ')}
                        onChange={(e) => {
                          const tk = e.target.value
                            .split(',')
                            .map((x) => x.trim())
                            .filter(Boolean);
                          updateRule(selectedIdx, (r) => ({
                            ...r,
                            khi: { ...r.khi, loai: 'Y_DINH', tuKhoa: tk },
                          }));
                        }}
                        disabled={!canWrite}
                      />
                    </label>
                  )}

                  {activeQt ? (
                    <>
                      <div className="ws-pref-grid">
                        <label className="ms-field">
                          <span className="ms-field__label">Trần bước (1–50)</span>
                          <input
                            className="ms-input"
                            type="number"
                            min={1}
                            max={50}
                            value={activeQt.tranBuoc ?? 20}
                            onChange={(e) => updateQt((q) => ({ ...q, tranBuoc: Number(e.target.value) || 20 }))}
                            disabled={!canWrite}
                          />
                        </label>
                        <label className="ms-field">
                          <span className="ms-field__label">Hạn chờ khách (phút)</span>
                          <input
                            className="ms-input"
                            type="number"
                            min={1}
                            max={10080}
                            value={activeQt.hanPhut ?? 60}
                            onChange={(e) => updateQt((q) => ({ ...q, hanPhut: Number(e.target.value) || 60 }))}
                            disabled={!canWrite}
                          />
                        </label>
                      </div>

                      <h4 className="ag-sec-title">Các bước thực hiện</h4>
                      <div className="qt-steps">
                        {activeQt.buoc.map((step, sIdx) => (
                          <div key={`${step.ma}-${sIdx}`} className="qt-step">
                            <div className="qt-step__head">
                              <span className="qt-step__num">{sIdx + 1}</span>
                              <b className="ms-mono">{step.ma}</b>
                              <span className={`ms-pill ms-pill--${step.loai === 'HOI' || step.loai === 'GOI_NGUOI' ? 'wait' : 'ok'}`}>
                                {STEP_LABELS[step.loai]}
                              </span>
                              <span className="ag-inline-end" />
                              {canWrite && (
                                <>
                                  {sIdx > 0 && (
                                    <button
                                      type="button"
                                      className="ms-btn ms-btn--sm ms-btn--ghost"
                                      onClick={() => moveStep(sIdx, -1)}
                                    >
                                      Lên
                                    </button>
                                  )}
                                  {sIdx < activeQt.buoc.length - 1 && (
                                    <button
                                      type="button"
                                      className="ms-btn ms-btn--sm ms-btn--ghost"
                                      onClick={() => moveStep(sIdx, 1)}
                                    >
                                      Xuống
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="ms-btn ms-btn--sm ms-btn--ghost cn-nguy"
                                    disabled={activeQt.buoc.length <= 1}
                                    onClick={() => removeStep(sIdx)}
                                  >
                                    Xoá
                                  </button>
                                </>
                              )}
                            </div>

                            {step.loai === 'HOI' && (
                              <div className="qt-step__grid">
                                <label className="ms-field">
                                  <span className="ms-field__label">Câu hỏi khách</span>
                                  <input
                                    className="ms-input"
                                    value={step.chu ?? ''}
                                    onChange={(e) => updateStep(sIdx, { chu: e.target.value })}
                                    disabled={!canWrite}
                                  />
                                </label>
                                <label className="ms-field">
                                  <span className="ms-field__label">Lưu vào biến</span>
                                  <input
                                    className="ms-input ms-mono"
                                    value={step.luuVao ?? ''}
                                    onChange={(e) => updateStep(sIdx, { luuVao: e.target.value.replace(/[^a-z0-9_]/g, '') })}
                                    disabled={!canWrite}
                                  />
                                </label>
                              </div>
                            )}

                            {step.loai === 'TRA_DU_LIEU' && (
                              <div className="qt-step__grid">
                                <label className="ms-field">
                                  <span className="ms-field__label">Nguồn dữ liệu</span>
                                  <select
                                    className="ms-select"
                                    value={step.nguon ?? 'SAN_PHAM'}
                                    onChange={(e) => updateStep(sIdx, { nguon: e.target.value as 'SAN_PHAM' | 'KIEN_THUC' })}
                                    disabled={!canWrite}
                                  >
                                    <option value="SAN_PHAM">Bảng sản phẩm</option>
                                    <option value="KIEN_THUC">Kho tri thức</option>
                                  </select>
                                </label>
                                <label className="ms-field">
                                  <span className="ms-field__label">Nội dung tra</span>
                                  <input
                                    className="ms-input ms-mono"
                                    value={step.cau ?? '{cau}'}
                                    onChange={(e) => updateStep(sIdx, { cau: e.target.value })}
                                    disabled={!canWrite}
                                  />
                                </label>
                              </div>
                            )}

                            {step.loai === 'GOI_API' && (
                              <div className="qt-step__grid">
                                <label className="ms-field">
                                  <span className="ms-field__label">Công cụ API</span>
                                  {httpTools.length > 0 ? (
                                    <select
                                      className="ms-select"
                                      value={step.congCu ?? ''}
                                      onChange={(e) => updateStep(sIdx, { congCu: e.target.value })}
                                      disabled={!canWrite}
                                    >
                                      {httpTools.map((t) => (
                                        <option key={t.id} value={t.ten}>
                                          {t.ten}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      className="ms-input ms-mono"
                                      value={step.congCu ?? ''}
                                      onChange={(e) => updateStep(sIdx, { congCu: e.target.value })}
                                      disabled={!canWrite}
                                    />
                                  )}
                                </label>
                                <label className="ms-field">
                                  <span className="ms-field__label">Lưu vào biến</span>
                                  <input
                                    className="ms-input ms-mono"
                                    value={step.luuVao ?? ''}
                                    onChange={(e) => updateStep(sIdx, { luuVao: e.target.value.replace(/[^a-z0-9_]/g, '') })}
                                    disabled={!canWrite}
                                  />
                                </label>
                                <label className="ms-field">
                                  <span className="ms-field__label">Tham số (tên=giá trị mỗi dòng)</span>
                                  <textarea
                                    className="ms-textarea ms-mono"
                                    rows={2}
                                    value={formatParamsText(step.thamSo)}
                                    onChange={(e) => updateStep(sIdx, { thamSo: parseParamsText(e.target.value) })}
                                    disabled={!canWrite}
                                  />
                                </label>
                              </div>
                            )}

                            {step.loai === 'NEU' && (
                              <div className="qt-step__grid">
                                <label className="ms-field">
                                  <span className="ms-field__label">Biến cần kiểm</span>
                                  <input
                                    className="ms-input ms-mono"
                                    value={step.bien ?? ''}
                                    onChange={(e) => updateStep(sIdx, { bien: e.target.value })}
                                    disabled={!canWrite}
                                  />
                                </label>
                                <label className="ms-field">
                                  <span className="ms-field__label">Nếu sai nhảy tới bước (hoặc XONG)</span>
                                  <input
                                    className="ms-input ms-mono"
                                    value={step.sai ?? 'XONG'}
                                    onChange={(e) => updateStep(sIdx, { sai: e.target.value })}
                                    disabled={!canWrite}
                                  />
                                </label>
                              </div>
                            )}

                            {step.loai === 'TRA_LOI' && (
                              <label className="ms-field">
                                <span className="ms-field__label">Câu trả lời gửi khách</span>
                                <input
                                  className="ms-input"
                                  value={step.chu ?? ''}
                                  onChange={(e) => updateStep(sIdx, { chu: e.target.value, chiDan: undefined })}
                                  disabled={!canWrite}
                                />
                              </label>
                            )}

                            {step.loai === 'GOI_NGUOI' && (
                              <div className="qt-step__grid">
                                <label className="ms-field">
                                  <span className="ms-field__label">Lý do gọi nhân viên</span>
                                  <input
                                    className="ms-input"
                                    value={step.lyDo ?? ''}
                                    onChange={(e) => updateStep(sIdx, { lyDo: e.target.value })}
                                    disabled={!canWrite}
                                  />
                                </label>
                                <label className="ms-field">
                                  <span className="ms-field__label">Câu nhắn khách trước khi chuyển</span>
                                  <input
                                    className="ms-input"
                                    value={step.chu ?? ''}
                                    onChange={(e) => updateStep(sIdx, { chu: e.target.value })}
                                    disabled={!canWrite}
                                  />
                                </label>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>

                      {canWrite && (
                        <div className="p3-nut">
                          <button type="button" className="ms-btn ms-btn--sm" onClick={() => addStep('HOI')}>
                            + Hỏi thêm
                          </button>
                          <button type="button" className="ms-btn ms-btn--sm" onClick={() => addStep('TRA_DU_LIEU')}>
                            + Tra dữ liệu
                          </button>
                          {BAN.goiApi && (
                            <button type="button" className="ms-btn ms-btn--sm" onClick={() => addStep('GOI_API')}>
                              + Gọi API
                            </button>
                          )}
                          <button type="button" className="ms-btn ms-btn--sm" onClick={() => addStep('NEU')}>
                            + Rẽ nhánh
                          </button>
                          <button type="button" className="ms-btn ms-btn--sm" onClick={() => addStep('TRA_LOI')}>
                            + Trả lời
                          </button>
                          <button type="button" className="ms-btn ms-btn--sm" onClick={() => addStep('GOI_NGUOI')}>
                            + Gọi người
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="p3-form">
                      <label className="ms-field">
                        <span className="ms-field__label">Hành động khi khớp</span>
                        <select
                          className="ms-select"
                          value={currentMode}
                          onChange={(e) =>
                            setRuleMode(e.target.value as 'QUY_TRINH' | 'CAU_CO_DINH' | 'TRA_LOI' | 'GOI_NGUOI' | 'IM_LANG')
                          }
                          disabled={!canWrite}
                        >
                          <option value="QUY_TRINH">Quy trình nhiều bước</option>
                          <option value="CAU_CO_DINH">Gửi câu cố định</option>
                          <option value="TRA_LOI">Trợ lý trả lời theo lời dặn</option>
                          <option value="GOI_NGUOI">Chuyển cho nhân viên</option>
                          <option value="IM_LANG">Im lặng</option>
                        </select>
                      </label>
                      {chinh?.loai === 'CAU_CO_DINH' && (
                        <label className="ms-field">
                          <span className="ms-field__label">Câu gửi khách</span>
                          <textarea
                            className="ms-textarea"
                            rows={2}
                            value={chinh.chu}
                            onChange={(e) =>
                              updateRule(selectedIdx, (r) => ({ ...r, thi: doiViecChinh(r.thi, { loai: 'CAU_CO_DINH', chu: e.target.value }) }))
                            }
                            disabled={!canWrite}
                          />
                        </label>
                      )}
                      {currentMode === 'TRA_LOI' && (
                        <label className="ms-field">
                          <span className="ms-field__label">Lời dặn cho trợ lý</span>
                          <textarea
                            className="ms-textarea"
                            rows={2}
                            value={chinh?.loai === 'TRA_LOI' ? (chinh.chiDan ?? '') : ''}
                            onChange={(e) =>
                              updateRule(selectedIdx, (r) => ({ ...r, thi: doiViecChinh(r.thi, { loai: 'TRA_LOI', chiDan: e.target.value }) }))
                            }
                            disabled={!canWrite}
                          />
                        </label>
                      )}
                      {chinh?.loai === 'GOI_NGUOI' && (
                        <label className="ms-field">
                          <span className="ms-field__label">Lý do gọi nhân viên</span>
                          <input
                            className="ms-input"
                            value={chinh.lyDo ?? ''}
                            onChange={(e) =>
                              updateRule(selectedIdx, (r) => ({ ...r, thi: doiViecChinh(r.thi, { loai: 'GOI_NGUOI', lyDo: e.target.value }) }))
                            }
                            disabled={!canWrite}
                          />
                        </label>
                      )}
                      {kem && <p className="p3-ghi">Kèm theo: {kem}.</p>}
                    </div>
                  )}

                  {canWrite && (
                    <div className="p3-nut">
                      {selectedIdx > 0 && (
                        <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost" onClick={() => handleMoveRule(selectedIdx, -1)}>
                          Đẩy luật lên
                        </button>
                      )}
                      {selectedIdx < luat.length - 1 && (
                        <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost" onClick={() => handleMoveRule(selectedIdx, 1)}>
                          Đẩy luật xuống
                        </button>
                      )}
                      <button
                        type="button"
                        className="ms-btn ms-btn--sm ms-btn--ghost cn-nguy ag-inline-end"
                        onClick={() => handleDeleteRule(selectedIdx)}
                      >
                        Xoá luật này
                      </button>
                    </div>
                  )}
                </div>
              </section>
            )}
          </div>

          <div className="qt-col">
            <section className="op-the" aria-label="Chạy thử quy trình nhiều lượt">
              <header>
                <span className="p3-kn__t">
                  <Icon name="play" />
                  <h3>Chạy thử nhiều lượt</h3>
                </span>
                <span className="p3-kn__p">
                  {simResult ? (
                    simResult.khop ? (
                      <span className="ms-pill ms-pill--ok">
                        Khớp luật #{(simResult.khop.viTri ?? simResult.khop.i ?? 0) + 1}
                      </span>
                    ) : (
                      <span className="ms-pill ms-pill--skip">Không khớp</span>
                    )
                  ) : (
                    <span className="ms-pill ms-pill--skip">{dirty ? 'Bản nháp' : phienBan ? `Bản v${phienBan}` : 'Chưa lưu'}</span>
                  )}
                </span>
              </header>
              <div className="p3-kn__b">
                <form className="p3-form" onSubmit={(e) => void handleRunTest(e)}>
                  <label className="ms-field">
                    <span className="ms-field__label">Kênh thử</span>
                    <select className="ms-select" value={simKenh} onChange={(e) => setSimKenh(e.target.value)}>
                      {BAN.kenhLuat.map((c) => (
                        <option key={c.ma} value={c.ma}>
                          {c.ten}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="ms-field">
                    <span className="ms-field__label">Tin mở đầu của khách</span>
                    <input className="ms-input" value={simCau} onChange={(e) => setSimCau(e.target.value)} />
                  </label>
                  <label className="ms-field">
                    <span className="ms-field__label">Các câu khách trả lời tiếp (mỗi dòng một lượt)</span>
                    <textarea
                      className="ms-textarea"
                      rows={2}
                      value={simReplies}
                      onChange={(e) => setSimReplies(e.target.value)}
                    />
                  </label>
                  <div className="p3-nut">
                    <button
                      type="submit"
                      className="ms-btn ms-btn--primary"
                      disabled={simBusy || !simCau.trim()}
                      aria-busy={simBusy ? 'true' : undefined}
                    >
                      <Icon name="play" />
                      <span>Chạy thử ngay</span>
                    </button>
                  </div>
                </form>

                {qtErr && (
                  <p className="ag-alert" role="alert">
                    {qtErr}
                  </p>
                )}

                {qtRes && (
                  <div className="qt-trace">
                    {qtRes.luot.map((turn, idx) => (
                      <div key={idx} className="qt-turn">
                        <p className="qt-turn__q">
                          <b>Lượt {idx + 1} · Khách:</b> {turn.khach}
                        </p>
                        <div className="qt-trace-steps">
                          {turn.buoc.map((b, bi) => (
                            <span key={`${b.ma}-${bi}`} className="ms-chip">
                              {b.ma} · {STEP_LABELS[b.loai as QuyTrinhBuocLoai] ?? b.loai} → {b.kq}
                            </span>
                          ))}
                        </div>
                        {turn.agent && <p className="qt-turn__a">{turn.agent}</p>}
                        {turn.chuyenNguoi && (
                          <p className="ag-alert" role="status">
                            Chuyển nhân viên: {turn.chuyenNguoi}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {simResult && !qtRes && !qtErr && (
                  <div className="ag-kv-box">
                    <dl className="op-kv ag-kv-wide">
                      <dt>Kết quả</dt>
                      <dd>{simResult.khop ? `Khớp «${simResult.khop.ten}»` : 'Không có luật nào khớp'}</dd>
                      <dt>Dừng trước AI</dt>
                      <dd>{simResult.dungTruocMoHinh ? 'Có' : 'Không'}</dd>
                    </dl>
                  </div>
                )}
              </div>
            </section>

            <section className="op-the" aria-label="Lịch sử phiên bản luật">
              <header>
                <span className="p3-kn__t">
                  <Icon name="history" />
                  <h3>Lịch sử phiên bản</h3>
                </span>
                <span className="p3-kn__p">
                  <span className="ms-pill ms-pill--skip">{lichSu.length} bản</span>
                </span>
              </header>
              <div className="p3-kn__b">
                {lichSu.length === 0 ? (
                  <p className="p3-ghi">Chưa có lịch sử phiên bản nào được lưu.</p>
                ) : (
                  <div className="ws-list">
                    {lichSu.slice(0, 6).map((v) => {
                      const verNo = v.so ?? v.phienBan ?? 0;
                      return (
                        <div key={verNo} className="ws-row">
                          <div className="ws-row__info">
                            <b>Phiên bản v{verNo}</b>
                            <small>
                              {verNo === phienBan ? 'Đang chạy' : 'Bản cũ'}
                              {v.ghiChu ? ` · ${v.ghiChu}` : ''}
                            </small>
                          </div>
                          <div className="ws-row__act">
                            {verNo === phienBan ? (
                              <span className="ms-pill ms-pill--ok">Hiện tại</span>
                            ) : canWrite ? (
                              <button
                                type="button"
                                className="ms-btn ms-btn--sm"
                                disabled={saving}
                                onClick={() => void handleRollback(verNo)}
                              >
                                Quay lại
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {canWrite && dirty && (
                  <div className="p3-form p3-form--hang">
                    <label className="ms-field">
                      <span className="ms-field__label">Ghi chú phiên bản</span>
                      <input
                        className="ms-input"
                        value={ghiChu}
                        onChange={(e) => setGhiChu(e.target.value)}
                        placeholder="Ví dụ: Thêm quy trình tra giá sản phẩm"
                      />
                    </label>
                    <button type="button" className="ms-btn ms-btn--primary" disabled={saving} onClick={() => void handleSave()}>
                      Lưu ngay
                    </button>
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
