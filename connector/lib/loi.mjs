// Lõi Connector: giữ quyền chạy nick, đưa tin vào lên máy chủ, làm việc máy chủ giao.
//   Tin vào: ghi đĩa rồi mới nhận, xoá khi máy chủ trả đúng event_id. Mất quyền thì tin còn trên đĩa thành tin trễ.
//   Việc: ghi command_id, đánh dấu đang gửi, rồi mới chạm nền tảng. Không chắc kết quả thì báo UNKNOWN và không gửi lại.
// Đồng hồ, chờ, mạng, bộ nối đều đưa từ ngoài vào nên thử được bằng đồng hồ giả.
import { taoKhach } from '../../api/lib/connector/khach.mjs';
import { TOI_DA_ACK, TOI_DA_CHO_GIAY, TOI_DA_SU_KIEN, TOI_DA_THAN } from '../../api/lib/connector/giao-thuc.mjs';

const NHIP_MS = 60_000;
/** Máy có bộ nối thì hỏi danh sách nick dày hơn: người dùng vừa thêm nick trên web đang ngồi chờ mã QR. */
const NHIP_NICK_MS = 10_000;
const CHO_DUYET_MS = 3000;
const NGHI_MS = 30_000;
const LUI_TOI_DA_MS = 60_000;
/** Quyền còn dưới mốc này thì không bắt đầu gửi việc mới. */
const DEM_QUYEN_MS = 5000;
const HAN_GUI_MS = 30_000;
const HAN_DUNG_MS = 8000;

export const choThat = (ms, signal) => new Promise((ok) => {
  if (signal?.aborted) return ok();
  const xong = () => { clearTimeout(t); signal?.removeEventListener('abort', xong); ok(); };
  const t = setTimeout(xong, ms); signal?.addEventListener('abort', xong, { once: true });
});

export function taoLoi({ so, gui, boNoi, llm = null, phienBan, khaNang = [], now = Date.now, mono = () => performance.now(), cho = choThat, ngauNhien = Math.random, log = () => {} }) {
  const may = so.docMay();
  if (!may?.deviceId) throw new Error('CHUA_GHEP: chưa ghép máy');
  let lech = 0; let dung = false; let trangThai = 'DANG_NOI'; let loQuaLon = TOI_DA_SU_KIEN; let lanCuoi = null;
  const gioMayChu = () => now() + lech;
  const tat = new AbortController();
  const khach = (them = {}) => taoKhach({ gui: (r) => gui({ ...r, signal: tat.signal, ...them }), khoaRieng: may.khoaRieng, deviceId: may.deviceId, now: gioMayChu });
  const goi = khach(); const goiCho = khach({ themMs: TOI_DA_CHO_GIAY * 1000 });
  const nick = new Map(so.dsNick().map((n) => [n.accountId, { id: n.accountId, epoch: n.epoch, denTuong: n.den, denMono: null, coQuyen: false, phien: null, dangLam: null, vong: null, ngu: taoNgu() }]));
  const vongs = [];
  const llmDaThay = new Set();
  const llmDangChay = new Set();

  function taoNgu() {
    let ac = null; let hen = false;
    return {
      thuc() { if (ac) ac.abort(); else hen = true; },
      async ngu(ms) {
        if (hen || dung) { hen = false; return; }
        ac = new AbortController();
        try { await cho(ms, ac.signal); } finally { ac = null; }
      },
    };
  }
  const nguSk = taoNgu(); const nguViec = taoNgu(); const nguAck = taoNgu(); const nguNhip = taoNgu();
  let dangLui = new Set();

  // ---- lời gọi máy chủ ----------------------------------------------------------------------------------------------------------
  class LoiTam extends Error { constructor(ma, sauMs = 0, deu = false) { super(ma); this.sauMs = sauMs; this.deu = deu; } }

  function datTrangThai(moi) {
    if (trangThai === moi) return;
    log(moi === 'SAN_SANG' ? 'tin' : 'canh-bao', 'trang-thai', { tu: trangThai, den: moi }); trangThai = moi;
    if (moi === 'SAN_SANG') for (const n of [nguSk, nguViec, nguAck, ...[...nick.values()].map((x) => x.ngu)]) n.thuc();
  }

  /** Trả lời dùng được (2xx, 400, 409, 413) hoặc ném LoiTam để vòng gọi lùi lại. */
  async function hoi(lam) {
    let r;
    try { r = await lam(); } catch (e) { if (!tat.signal.aborted) datTrangThai('MAT_MANG'); throw new LoiTam(e.cause?.code ?? e.name); }
    lanCuoi = now();
    const ma = r.json?.error;
    if (r.status === 401) {
      const gio = Date.parse(r.json?.server_time ?? '');
      if (ma === 'BAD_SIGNATURE' && r.json.reason === 'CLOCK_SKEW' && Number.isFinite(gio)) { lech = gio - now(); throw new LoiTam('CLOCK_SKEW', 1); }
      throw new LoiTam(r.json?.reason ?? 'HTTP_401');
    }
    if (r.status === 403 && ['DEVICE_REVOKED', 'PAIRING_EXPIRED'].includes(ma)) { await thuHoi(ma); throw new LoiTam(ma); }
    if (r.status === 403 && ['DEVICE_PENDING', 'TENANT_INACTIVE'].includes(ma)) { datTrangThai(ma); throw new LoiTam(ma, ma === 'DEVICE_PENDING' ? CHO_DUYET_MS : NHIP_MS, true); }
    if (r.status === 426) { datTrangThai('CAN_NANG_CAP'); throw new LoiTam('UPGRADE_REQUIRED', 600_000); }
    // 5xx không có mã lỗi của API là trang lỗi của proxy lúc máy chủ đổi bản. Nghe theo Retry-After dài ở đó thì việc llm.chat quá hạn và máy bị coi là tắt, nên chỉ lùi dần.
    const tuProxy = r.status >= 500 && !ma;
    if (r.status === 429 || r.status >= 500 || r.status === 404) throw new LoiTam(ma ?? `HTTP_${r.status}`, tuProxy ? 0 : Number(r.headers?.['retry-after'] ?? 0) * 1000);
    if (trangThai === 'MAT_MANG') { datTrangThai('SAN_SANG'); nguNhip.thuc(); }
    return r;
  }

  /** Vòng lặp của một việc: buoc() trả số mili giây nghỉ; lỗi thì lùi dần có ngẫu nhiên. */
  function chayVong(ten, ngu, buoc, con = () => true) {
    const p = (async () => {
      let lan = 0;
      while (!dung && con()) {
        let nghi;
        try { nghi = await buoc(); lan = 0; } catch (e) {
          if (dung) return;
          if (!(e instanceof LoiTam)) log('loi', ten, { loi: e.message });
          lan += 1;
          const tran = Math.min(LUI_TOI_DA_MS, 1000 * 2 ** Math.min(lan - 1, 6));
          nghi = e.deu ? e.sauMs : Math.max(e.sauMs ?? 0, tran * (0.5 + ngauNhien() / 2));
          if (lan === 1 || lan % 10 === 0) log('canh-bao', ten, { loi: e.message, lan });
          dangLui.add(ngu);
        }
        if (nghi > 0 && !dung) await ngu.ngu(nghi);
        dangLui.delete(ngu);
      }
    })();
    vongs.push(p);
    return p;
  }

  // ---- quyền chạy ---------------------------------------------------------------------------------------------------------------
  /** Đo bằng cả hai đồng hồ: đồng hồ đơn điệu đứng khi máy ngủ, đồng hồ tường có thể bị vặn lùi. */
  const conHan = (n, dem = 0) => n.coQuyen && now() + dem < n.denTuong && mono() + dem < n.denMono;
  function matQuyen(n, lyDo) {
    if (n.coQuyen) log('canh-bao', 'mat-quyen', { nick: n.id, epoch: n.epoch, lyDo });
    n.coQuyen = false;
    const so_ = so.danhDauTre(n.id);
    if (so_) log('tin', 'tin-tre', { nick: n.id, so: so_ });
  }
  function kiemQuyen(n) { if (n.coQuyen && !conHan(n)) matQuyen(n, 'HET_HAN'); return n.coQuyen; }

  async function dongPhien(n) {
    const p = n.phien; n.phien = null;
    if (p) { log('tin', 'dong-phien', { nick: n.id }); await Promise.race([p.dong(), cho(HAN_DUNG_MS)]).catch(() => {}); }
  }
  async function moPhien(n) {
    if (n.phien || dung) return;
    const tao = boNoi[n.nenTang];
    if (!tao) return;
    const p = tao({ accountId: n.id, log, kho: so.khoNick(n.id), nhan: (tin) => nhanTin(n, tin) });
    await p.mo(); n.phien = p; log('tin', 'mo-phien', { nick: n.id });
  }

  async function xinQuyen(n) {
    if (trangThai !== 'SAN_SANG' && trangThai !== 'MAT_MANG') return NGHI_MS;
    kiemQuyen(n);
    const tuTuong = now(); const tuMono = mono(); // tính hạn từ lúc GỬI lời xin: phía này luôn hết hạn trước máy chủ
    const r = await hoi(() => goi.xinQuyen(n.id));
    if (r.status === 200) {
      const song = n.songMs ?? 90_000;
      const lienTuc = r.json.lease_epoch === n.epoch && (n.coQuyen ? conHan(n) : n.denTuong > now() && n.denMono == null);
      if (!lienTuc) { if (n.epoch != null) matQuyen(n, 'NOI_LAI'); n.tuLuc = gioMayChu(); }
      Object.assign(n, { epoch: r.json.lease_epoch, denTuong: tuTuong + song, denMono: tuMono + song, coQuyen: true });
      so.ghiQuyen(n.id, n.epoch, n.denTuong);
      if (!lienTuc) log('tin', 'co-quyen', { nick: n.id, epoch: n.epoch });
      await moPhien(n); nguViec.thuc(); nguSk.thuc(); lamViec(n);
      return n.giaHanMs ?? 30_000;
    }
    if (n.coQuyen || n.phien) { matQuyen(n, r.json.error); await dongPhien(n); }
    return Math.max(5000, Number(r.headers?.['retry-after'] ?? 30) * 1000);
  }

  async function capNhatNick(ds, quyen) {
    const con = new Set(ds.map((a) => a.account_id));
    for (const a of ds) {
      let n = nick.get(a.account_id);
      if (!n) { n = { id: a.account_id, epoch: null, denTuong: 0, denMono: null, coQuyen: false, phien: null, dangLam: null, vong: null, ngu: taoNgu() }; nick.set(n.id, n); }
      Object.assign(n, { nenTang: a.platform, songMs: quyen.ttl_seconds * 1000, giaHanMs: quyen.renew_seconds * 1000, tat: false });
      if (!boNoi[a.platform]) { if (!n.baoThieu) log('canh-bao', 'chua-co-bo-noi', { nick: n.id, nenTang: a.platform }); n.baoThieu = true; continue; }
      if (!n.vong) { const x = n; n.vong = chayVong('quyen', n.ngu, () => xinQuyen(x), () => !x.tat).finally(() => { x.vong = null; }); }
    }
    for (const n of nick.values()) if (!con.has(n.id) && !n.tat) { n.tat = true; n.ngu.thuc(); if (n.coQuyen || n.phien) { matQuyen(n, 'TAT_TREN_WEB'); await dongPhien(n); } }
  }

  // ---- tin vào ------------------------------------------------------------------------------------------------------------------
  async function nhanTin(n, tin) {
    // tin nền tảng giữ hộ từ trước khi có quyền cũng là tin trễ
    const tre = !kiemQuyen(n) || tin.luc < (n.tuLuc ?? 0);
    so.ghiSuKien({ accountId: n.id, epoch: n.epoch, loai: tin.type, luc: tin.luc, data: tin.data, tre });
    if (!dangLui.has(nguSk)) nguSk.thuc();
  }

  async function dayTin() {
    if (!['SAN_SANG', 'MAT_MANG'].includes(trangThai)) return NGHI_MS;
    for (const n of nick.values()) kiemQuyen(n);
    const lo = so.laySuKien(loQuaLon, TOI_DA_THAN * 0.9);
    if (!lo.length) { loQuaLon = TOI_DA_SU_KIEN; return NGHI_MS; }
    const r = await hoi(() => goi.guiSuKien(lo));
    if (r.status === 409) {
      if (!r.json.accounts?.length) throw new LoiTam('LEASE_LOST');
      for (const id of r.json.accounts) { const n = nick.get(id); if (n) { matQuyen(n, 'LEASE_LOST'); await dongPhien(n); } else so.danhDauTre(id); }
      return 0;
    }
    if (r.status === 413) { if (lo.length === 1) so.hongSuKien(lo[0].event_id, 'QUA_LON'); else loQuaLon = Math.max(1, Math.floor(lo.length / 2)); return 0; }
    if (r.status !== 200) throw new LoiTam(r.json.error ?? `HTTP_${r.status}`);
    const luu = Array.isArray(r.json.saved) ? r.json.saved : []; const hong = Array.isArray(r.json.rejected) ? r.json.rejected : [];
    so.xoaSuKien(luu);
    for (const h of hong) { so.hongSuKien(h.event_id, String(h.code)); log('loi', 'tin-bi-tu-choi', { suKien: h.event_id, ma: h.code }); }
    if (!luu.length && !hong.length) throw new LoiTam('KHONG_LUU');
    return 0;
  }

  // ---- việc máy chủ giao --------------------------------------------------------------------------------------------------------
  async function guiKetQuaLlm(kq, hetHanMs) {
    for (let lan = 0; lan < 3 && !dung; lan += 1) {
      if (Number.isFinite(hetHanMs) && gioMayChu() >= hetHanMs + 10_000) return;
      try {
        const r = await hoi(() => goi.baoKetQuaLlm(kq));
        if (r.status === 200 || r.status === 400 || r.status === 404) return;
      } catch (e) {
        if (dung) return;
        log('canh-bao', 'llm-bao-ket-qua', { viec: kq.job_id, lan, loi: e.message });
      }
      await cho(Math.min(2000, 300 * (lan + 1)), tat.signal);
    }
  }

  function chayViecLlm(v) {
    if (!llm || llmDaThay.has(v.command_id)) return;
    if (llmDaThay.size > 2000) llmDaThay.clear();
    llmDaThay.add(v.command_id);
    const hetHanMs = Date.parse(v.expires_at ?? '');
    const p = (async () => {
      const kq = await llm.xuLy(v);
      if (kq.status !== 'DONE') log('canh-bao', 'llm-loi', { viec: v.command_id, ma: kq.error_code, ms: kq.latency_ms });
      await guiKetQuaLlm(kq, hetHanMs);
    })().catch((e) => log('loi', 'llm-viec', { viec: v.command_id, loi: e.message })).finally(() => { llmDangChay.delete(p); });
    llmDangChay.add(p);
  }

  async function layViec() {
    if (trangThai !== 'SAN_SANG' || (!llm && ![...nick.values()].some((n) => conHan(n)))) return NGHI_MS;
    const tu = mono();
    const r = await hoi(() => goiCho.layViec(TOI_DA_CHO_GIAY));
    if (r.status !== 200) throw new LoiTam(r.json.error ?? `HTTP_${r.status}`);
    const ds = r.json.commands ?? []; const cua = new Set();
    for (const v of ds) {
      if (v.type === 'llm.chat') { chayViecLlm(v); continue; }
      if (!['MOI', 'NHAN', 'DANG_GUI'].includes(so.nhanViec(v))) nguAck.thuc(); cua.add(v.account_id);
    }
    for (const id of cua) if (nick.has(id)) lamViec(nick.get(id));
    return !ds.length && mono() - tu < 1000 ? 1000 : 0;
  }

  /** Mỗi nick làm lần lượt từng việc. */
  function lamViec(n) {
    if (n.dangLam || dung) return;
    n.dangLam = (async () => { while (!dung && (await motViec(n))); })()
      .catch((e) => log('loi', 'lam-viec', { nick: n.id, loi: e.message })).finally(() => { n.dangLam = null; });
  }
  async function motViec(n) {
    kiemQuyen(n);
    const v = so.viecKe(n.id);
    if (!v || !n.phien || !conHan(n, DEM_QUYEN_MS)) return false;
    if (v.epoch !== n.epoch) { so.boViec(v.id, 'LEASE_LOST'); log('canh-bao', 'bo-viec', { viec: v.id, lyDo: 'LEASE_LOST' }); return true; }
    if (gioMayChu() >= v.hetHan) { so.xongViec(v.id, 'FAILED', { loi: 'EXPIRED' }); nguAck.thuc(); return true; }
    if (!so.batDauGui(v.id)) return true;
    const ac = new AbortController(); const chuong = new AbortController(); let het = false;
    const p = Promise.resolve().then(() => n.phien.lam(v.loai, v.payload, { signal: ac.signal }));
    const kq = await Promise.race([
      p.then((r) => ({ trangThai: 'SENT', maTin: r?.id == null ? null : String(r.id) }), (e) => (e?.chuaGui ? { trangThai: 'FAILED', loi: e.message } : { trangThai: 'UNKNOWN', loi: e?.cause?.code ?? e?.name ?? 'LOI' })),
      cho(HAN_GUI_MS, chuong.signal).then(() => { het = true; return { trangThai: 'UNKNOWN', loi: 'TIMEOUT' }; }),
    ]);
    chuong.abort();
    if (het) p.then((r) => { if (r?.id != null) baoBangEcho(n, v.id, String(r.id), v.payload); }, () => {}); // gửi xong muộn: chỉ báo để gỡ UNKNOWN
    so.xongViec(v.id, kq.trangThai, kq);
    if (kq.trangThai !== 'SENT') log('canh-bao', 'viec', { viec: v.id, trangThai: kq.trangThai, loi: kq.loi });
    nguAck.thuc();
    return true;
  }
  /** Ack không còn đường về (đã đổi quyền) mà việc đã gửi xong: báo bằng echo kèm command_id để máy chủ gỡ UNKNOWN. */
  function baoBangEcho(n, commandId, maTin, payload = null) {
    if (dung) return;
    so.ghiSuKien({
      accountId: n.id, epoch: n.epoch, loai: 'message.echo', luc: gioMayChu(), tre: true,
      data: { command_id: commandId, thread: { id: String(payload?.thread_id ?? '-'), kind: 'direct' }, message: { id: maTin, text: String(payload?.text || '-') } },
    });
    nguSk.thuc();
  }

  async function baoKetQua() {
    if (!['SAN_SANG', 'MAT_MANG'].includes(trangThai)) return NGHI_MS;
    const lo = so.chuaBao(TOI_DA_ACK);
    if (!lo.length) return NGHI_MS;
    const r = await hoi(() => goi.baoKetQua(lo));
    const veEcho = (ds) => { for (const a of ds) if (a.status === 'SENT' && a.platform_message_id && nick.has(a.account_id)) baoBangEcho(nick.get(a.account_id), a.command_id, a.platform_message_id); };
    if (r.status === 409) {
      const mat = new Set(r.json.accounts ?? []); const cua = lo.filter((a) => mat.has(a.account_id));
      if (!cua.length) throw new LoiTam('LEASE_LOST');
      veEcho(cua); so.daBao(cua.map((a) => a.command_id));
      return 0;
    }
    if (r.status === 400 && lo[r.json.index]) { log('loi', 'ack-bi-tu-choi', { viec: lo[r.json.index].command_id }); so.daBao([lo[r.json.index].command_id]); return 0; }
    if (r.status !== 200) throw new LoiTam(r.json.error ?? `HTTP_${r.status}`);
    const tra = new Map((r.json.results ?? []).map((x) => [x.command_id, x.status]));
    veEcho(lo.filter((a) => tra.get(a.command_id) === 'NOT_FOUND'));
    const xong = lo.filter((a) => tra.has(a.command_id)).map((a) => a.command_id);
    if (!xong.length) throw new LoiTam('KHONG_NHAN_ACK');
    so.daBao(xong);
    return 0;
  }

  // ---- nhịp ---------------------------------------------------------------------------------------------------------------------
  async function nhip() {
    const tu = now();
    const llmTt = llm ? await llm.kiemSanSang() : undefined;
    const r = await hoi(() => goi.chao({ version: phienBan, capabilities: khaNang, ...(llmTt !== undefined ? { llm: llmTt } : {}) }));
    if (r.status !== 200) throw new LoiTam(r.json.error ?? `HTTP_${r.status}`);
    const gio = Date.parse(r.json.server_time ?? '');
    if (Number.isFinite(gio)) lech = gio - Math.round((tu + now()) / 2);
    datTrangThai('SAN_SANG');
    await capNhatNick(r.json.accounts ?? [], r.json.lease ?? { ttl_seconds: 90, renew_seconds: 30 });
    return Object.keys(boNoi).length || llm ? NHIP_NICK_MS : NHIP_MS;
  }

  /** Máy bị thu hồi: đóng mọi phiên, xoá phiên đăng nhập đã lưu, rồi nằm yên. Tin chưa gửi lên vẫn còn trên đĩa. */
  async function thuHoi(lyDo) {
    if (trangThai === lyDo) return;
    datTrangThai(lyDo); dung = true; llm?.huyHet?.(); danhThucHet();
    for (const n of nick.values()) { matQuyen(n, lyDo); await dongPhien(n); }
    if (lyDo === 'DEVICE_REVOKED') so.boPhienNick();
  }
  function danhThucHet() { for (const n of [nguSk, nguViec, nguAck, nguNhip, ...[...nick.values()].map((x) => x.ngu)]) n.thuc(); }

  return {
    chay() {
      const k = so.khoiPhuc();
      log('tin', 'bat-dau', { may: may.deviceId, phienBan, ...k, ...so.dem() });
      chayVong('nhip', nguNhip, nhip); chayVong('day-tin', nguSk, dayTin); chayVong('lay-viec', nguViec, layViec); chayVong('bao-ket-qua', nguAck, baoKetQua);
    },
    async dung() {
      const daThuHoi = dung;
      dung = true; llm?.huyHet?.(); danhThucHet();
      await Promise.race([Promise.all([...[...nick.values()].map((n) => n.dangLam), ...llmDangChay]), cho(HAN_DUNG_MS)]);
      tat.abort();
      await Promise.all([...nick.values()].map(dongPhien));
      if (!daThuHoi) await Promise.race([Promise.allSettled(vongs), cho(HAN_DUNG_MS)]);
    },
    trangThai: () => ({
      trangThai, may: may.deviceId, phienBan, lienLacCuoi: lanCuoi, ...so.dem(),
      ...(llm ? { llm: llm.trangThai() } : {}),
      nick: [...nick.values()].filter((n) => !n.tat).map((n) => ({ id: n.id, nenTang: n.nenTang ?? null, coQuyen: conHan(n), epoch: n.epoch, phien: !!n.phien, boNoi: n.phien?.trangThai?.() ?? null })),
    }),
  };
}
