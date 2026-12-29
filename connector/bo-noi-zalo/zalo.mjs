// Bộ nối Zalo cá nhân: cài riêng, tắt sẵn, vì đây không phải cách nối chính thức của Zalo.
// Thư viện Zalo đưa từ ngoài vào (vao.mjs) nên thử được bằng Zalo giả. Phiên đăng nhập chỉ nằm trong `kho` đã mã hoá trên đĩa của máy này.
//   tao({ accountId, nhan, log, kho: { doc(), ghi(v) } }) → { mo(), dong(), lam(loai, payload, { signal }), trangThai() }
import { setTimeout as nghi } from 'node:timers/promises';

export const NEN_TANG = 'ZALO_PERSONAL';
export const CANH_BAO = 'Đây không phải cách nối chính thức của Zalo. Zalo có thể hạn chế hoặc khoá tài khoản dùng cách này. Nên dùng một số phụ, không dùng số chính.';

export const HAN = {
  dangNhap: 60_000, choNoi: 10_000, luuPhien: 15 * 60_000, qrLan: 3, qrSong: 100_000,
  luiGoc: 5_000, luiToiDa: 5 * 60_000, noiKhac: 60_000, tuChoiLan: 3, tuChoiNghi: 30 * 60_000,
  gianGui: 1_500, gianThem: 1_500, choGui: 30_000, hoSoSong: 6 * 3600_000, hoSoCho: 5_000, keoTin: 3_000,
};
const LOAI_TEP = { 'chat.voice': 'audio', 'chat.photo': 'image', 'chat.doodle': 'image', 'chat.gif': 'image', 'chat.recommended': 'link', 'chat.link': 'link', 'chat.video.msg': 'video', 'share.file': 'file', 'chat.location.new': 'location' };
const TEN_LOAI = { 'chat.voice': 'Tin nhắn thoại', 'chat.video.msg': 'Video', 'share.file': 'Tệp đính kèm', 'chat.location.new': 'Vị trí', 'chat.recommended': 'Danh thiếp', 'chat.link': 'Liên kết', 'chat.todo': 'Việc cần làm', 'chat.poll': 'Bình chọn', 'chat.ecard': 'Thiệp', 'chat.sticker': 'Nhãn dán' };
const KHOA_NICK = /kh(?:oá|óa)|\bbanned\b|\blocked\b|disabled|vi\s*phạm/i;
const XAC_MINH = /checkpoint|captcha|xác\s*(?:thực|minh)|verify|suspicious|unusual/i;

export class LoiChuaGui extends Error { chuaGui = true; }
const chu = (v, max) => (typeof v === 'string' && v.trim() ? Array.from(v.trim()).slice(0, max).join('') : undefined);
const https = (v) => (typeof v === 'string' && v.startsWith('https://') && v.length <= 2000 ? v : undefined);
const json = (v) => { try { const j = typeof v === 'string' ? JSON.parse(v) : null; return j && typeof j === 'object' ? j : {}; } catch { return {}; } };
const maLoi = (e) => { const c = e?.code ?? e?.cause?.code; return c == null || c === '' ? null : String(c).slice(0, 60); };

/** Tin của thư viện → { id, thread, tuMinh, ten, luc, text, attachments, stickerId }, hoặc null khi không có gì cho hộp thư. */
export function docTin(m) {
  const d = m?.data; const id = d?.msgId == null ? '' : String(d.msgId); const thread = m?.threadId == null ? '' : String(m.threadId);
  if (!id || id === '0' || !thread) return null;
  const luc = Number(d.ts); const nen = { id, thread, tuMinh: m.isSelf === true, ten: chu(d.dName, 200), luc: Number.isFinite(luc) && luc > 0 ? luc : null };
  if (typeof d.content === 'string') return d.content.trim() ? { ...nen, text: d.content.slice(0, 10_000) } : null;
  const c = d.content && typeof d.content === 'object' ? d.content : {}; const p = json(c.params); const loai = d.msgType;
  if (c.action === 'recommened.misscall' || c.action === 'recommened.calltime') { // Zalo viết sai chính tả đúng như vậy
    const kieu = Number(p.calltype) === 1 ? 'video' : 'thoại'; const giay = Math.max(0, Math.round(Number(p.duration) || 0));
    const dai = giay < 60 ? `${giay} giây` : `${Math.floor(giay / 60)} phút${giay % 60 ? ` ${giay % 60} giây` : ''}`;
    return { ...nen, text: c.action === 'recommened.calltime' ? `Cuộc gọi ${kieu} · ${dai}` : Number(p.isCaller) === 1 ? `Cuộc gọi ${kieu} · không trả lời` : `Cuộc gọi ${kieu} nhỡ` };
  }
  const url = [c.href, p.normalUrl, p.oriUrl, p.hdUrl, p.href, p.url, p.fileUrl, p.thumb, c.url, c.fileUrl, c.thumb].map(https).find(Boolean);
  const ten = chu(c.title, 300); const kieu = LOAI_TEP[loai];
  const attachments = url && kieu ? [{ type: kieu, url, ...(ten ? { name: ten } : {}) }] : undefined;
  const stickerId = loai === 'chat.sticker' && Number(c.id) > 0 ? Number(c.id) : undefined;
  return { ...nen, text: ten ?? chu(c.description, 2000) ?? (attachments ? undefined : `[${TEN_LOAI[loai] ?? 'Tin chưa hỗ trợ'}, mở Zalo để xem]`), attachments, stickerId };
}

export function taoBoNoiZalo({ Zalo, QR, ThreadType, CloseReason, now = Date.now, ngauNhien = Math.random, han: hanVao = {} }) {
  const han = { ...HAN, ...hanVao };
  const taoZalo = () => new Zalo({ selfListen: true, checkUpdate: false, logging: false });
  const trongHan = (p, ms) => { const ac = new AbortController(); return Promise.race([p, nghi(ms, null, { signal: ac.signal }).then(() => { throw Object.assign(new Error('Zalo không trả lời'), { code: 'TIMEOUT' }); })]).finally(() => ac.abort()); };

  return function tao({ accountId, nhan, log, kho }) {
    let nho = kho.doc() ?? {}; let dung = false; let api = null; let truc = false; let luot = 0; let lan = 0; let tuChoi = 0; let qr = null; let camGui = null; let daBao = false;
    let henNoi = null; let henLuu = null; let henKeo = null; let guiKe = 0; let dangGui = null; let choNoi = []; let hangTin = Promise.resolve();
    const hoSo = new Map(); const daGui = new Set(); const sticker = new Map();
    const ghiNho = (them) => { nho = { ...nho, ...them }; kho.ghi(nho); };
    const day = async (type, data, luc = now()) => { if (!dung) try { await nhan({ type, luc, data }); } catch (e) { log('loi', 'zalo-ghi-tin', { nick: accountId, loi: e.message }); } };
    const baoPhien = (luc) => day('account.status', { status: nho.tt.ma, reason: nho.tt.lyDo, code: nho.tt.code ?? null, since: nho.tu ?? null, uid: nho.uid ?? null, name: nho.ten ?? null, avatar: nho.anh ?? null }, luc);

    function datTrangThai(ma, { lyDo = null, code = null } = {}) {
      const cu = nho.tt ?? {}; const luc = now(); truc = ma === 'ONLINE';
      if (truc) { for (const f of choNoi) f(); choNoi = []; }
      if (daBao && cu.ma === ma && cu.lyDo === lyDo) return;
      daBao = true;
      ghiNho({ tt: { ma, lyDo, code, luc }, soLanDut: (nho.soLanDut ?? 0) + (cu.ma === 'ONLINE' && !truc ? 1 : 0) });
      log(truc ? 'tin' : 'canh-bao', 'zalo-phien', { nick: accountId, trangThai: ma, ...(code ? { ma: code } : {}) });
      void baoPhien(luc);
    }

    function luuPhien(a = api) {
      if (!a) return;
      try {
        const c = a.getContext(); const cookie = c.cookie.toJSON()?.cookies ?? [];
        if (cookie.length) ghiNho({ phien: { imei: c.imei, cookie, userAgent: c.userAgent, language: c.language } });
      } catch (e) { log('loi', 'zalo-luu-phien', { nick: accountId, loi: e.message }); }
    }
    const tatNghe = (a) => { try { a?.listener.stop(); } catch { /* chưa mở hoặc đã đóng */ } };
    function dongApi() { const a = api; api = null; truc = false; clearTimeout(henKeo); if (a) { luuPhien(a); tatNghe(a); } }
    const lui = (goc = han.luiGoc) => Math.round(Math.min(han.luiToiDa, goc * 2 ** Math.min(lan++, 10)) * (0.7 + ngauNhien() * 0.3));
    function henLai(ms) { clearTimeout(henNoi); if (!dung && nho.phien) { henNoi = setTimeout(() => { void noi(); }, ms); henNoi.unref?.(); } }

    /** Đăng nhập bằng phiên đã lưu. Lỗi mạng không bao giờ xoá phiên; lượt cũ về muộn thì bỏ. */
    async function noi() {
      if (dung || api || qr || !nho.phien) return;
      const cua = (luot += 1); datTrangThai('CONNECTING');
      const p = Promise.resolve().then(() => taoZalo().login(structuredClone(nho.phien)));
      try {
        const a = await trongHan(p, han.dangNhap);
        if (cua !== luot || dung) return tatNghe(a);
        tuChoi = 0; gan(a);
      } catch (e) {
        p.then(tatNghe, () => {});
        if (cua !== luot || dung) return;
        const biTuChoi = e?.name === 'ZcaApiError' && !/fetch|timeout|network/i.test(e.message); const code = maLoi(e);
        log('canh-bao', 'zalo-dang-nhap', { nick: accountId, loi: String(e.message).slice(0, 200), ma: code });
        if (biTuChoi && ++tuChoi >= han.tuChoiLan) { datTrangThai('NEED_LOGIN', { lyDo: 'Zalo không nhận phiên cũ nữa, cần quét mã lại', code }); return henLai(han.tuChoiNghi); }
        datTrangThai('OFFLINE', { lyDo: biTuChoi ? 'Zalo từ chối phiên, đang thử lại' : 'Không nối được Zalo, đang thử lại', code }); henLai(lui());
      }
    }

    function gan(a, moiQuet = false) {
      const l = a.listener; const con = (fn) => (...x) => { if (api === a && !dung) fn(...x); };
      api = a; camGui = null; ghiNho({ uid: String(a.getOwnId()), ...(moiQuet || !nho.tu ? { tu: now(), soLanDut: 0 } : {}) }); luuPhien();
      l.on('connected', con(() => {
        lan = 0; if (!camGui) datTrangThai('ONLINE');
        void docHoSoMinh(a); clearTimeout(henKeo);
        henKeo = setTimeout(con(() => { try { l.requestOldMessages(ThreadType.User, null); } catch { /* tin mới vẫn tới */ } }), han.keoTin); henKeo.unref?.();
      }));
      l.on('disconnected', con((code) => { if (!camGui) datTrangThai('OFFLINE', { lyDo: 'Đứt kết nối, đang nối lại', code: String(code) }); }));
      l.on('closed', con((code) => {
        const noiKhac = code === CloseReason.DuplicateConnection; const biNgat = code === CloseReason.KickConnection;
        dongApi(); datTrangThai('OFFLINE', { lyDo: noiKhac ? 'Tài khoản đang mở Zalo trên trình duyệt hoặc máy tính khác' : biNgat ? 'Zalo ngắt phiên này, đang thử lại' : 'Đứt kết nối, đang nối lại', code: String(code) });
        henLai(lui(noiKhac || biNgat ? han.noiKhac : han.luiGoc));
      }));
      l.on('error', con((e) => log('canh-bao', 'zalo-ket-noi', { nick: accountId, loi: String(e?.message ?? e).slice(0, 200) })));
      l.on('message', con((m) => xepTin(a, [m])));
      l.on('old_messages', con((ds, loai) => { if (loai === ThreadType.User) xepTin(a, [...ds].sort((x, y) => Number(x.data?.ts) - Number(y.data?.ts))); }));
      l.start({ retryOnClose: true });
    }

    async function docHoSoMinh(a) {
      try {
        const p = (await trongHan(a.fetchAccountInfo(), han.hoSoCho))?.profile; const ten = chu(p?.displayName ?? p?.zaloName, 200); const anh = https(p?.avatar);
        if (dung || api !== a || (ten === nho.ten && anh === nho.anh)) return;
        ghiNho({ ten: ten ?? nho.ten, anh: anh ?? nho.anh }); void baoPhien(now());
      } catch { /* thiếu tên không ảnh hưởng nhận gửi */ }
    }
    /** Điền tên và ảnh khách. Lỗi hay chậm thì bỏ qua, không được chặn tin. */
    async function napHoSo(a, ids) {
      const luc = now(); const thieu = [...new Set(ids)].filter((id) => !(hoSo.get(id)?.luc > luc - han.hoSoSong));
      if (hoSo.size > 5000) hoSo.clear();
      for (let i = 0; i < thieu.length; i += 50) {
        const lo = thieu.slice(i, i + 50); let kq = {};
        try { kq = (await trongHan(a.getUserInfo(lo), han.hoSoCho)) ?? {}; } catch { /* không có hồ sơ */ }
        for (const id of lo) { const p = [kq.changed_profiles, kq.unchanged_profiles].map((x) => x?.[id] ?? x?.[`${id}_0`]).find(Boolean); hoSo.set(id, { luc, ten: chu(p?.displayName ?? p?.zaloName, 200), anh: https(p?.avatar) }); }
      }
    }

    /** Tin đi vào sổ đúng thứ tự tới. Tin nhóm không rời máy. */
    function xepTin(a, ds) {
      const tin = ds.filter((m) => m?.type === ThreadType.User).map(docTin).filter(Boolean);
      if (tin.length) hangTin = hangTin.then(async () => { await napHoSo(a, tin.map((t) => t.thread)); for (const t of tin) await dayTin(a, t); }).catch((e) => log('loi', 'zalo-tin', { nick: accountId, loi: e.message }));
    }
    async function dayTin(a, t) {
      if (t.tuMinh) { // Zalo dội lại tin vừa gửi, có khi trước cả lúc lệnh gửi trả mã tin
        if (dangGui) await trongHan(dangGui, han.choGui).catch(() => {});
        if (daGui.has(t.id)) return;
      }
      if (t.stickerId) {
        if (sticker.size > 2000) sticker.clear();
        if (!sticker.has(t.stickerId)) sticker.set(t.stickerId, await trongHan(a.getStickersDetail(t.stickerId), han.hoSoCho).then(([c]) => https(c?.stickerWebpUrl) ?? https(c?.stickerUrl), () => undefined));
        const url = sticker.get(t.stickerId); if (url) { t.attachments = [{ type: 'sticker', url, name: 'Nhãn dán' }]; t.text = undefined; }
      }
      const k = hoSo.get(t.thread) ?? {}; const ten = t.tuMinh ? k.ten : t.ten ?? k.ten;
      await day(t.tuMinh ? 'message.echo' : 'message.received', {
        thread: { id: t.thread, kind: 'direct', ...(ten ? { name: ten } : {}), ...(k.anh ? { avatar: k.anh } : {}) },
        sender: { id: t.tuMinh ? nho.uid : t.thread, name: (t.tuMinh ? nho.ten : ten) ?? null },
        message: { id: t.id, ...(t.text ? { text: t.text } : {}), ...(t.attachments ? { attachments: t.attachments } : {}) },
      }, t.luc ?? now());
    }

    // ---- đăng nhập bằng mã QR ----
    const baoQr = (state, them = {}) => { void day('login.qr', { state, ...them }); };
    function dungQr() { const q = qr; qr = null; luot += 1; q?.huy?.(); }
    async function quetQr() {
      dungQr(); clearTimeout(henNoi); const q = { huy: null, lan: 1, het: null }; qr = q; const con = () => qr === q && !dung;
      baoQr('PREPARING');
      try {
        const a = await taoZalo().loginQR({ language: 'vi' }, (s) => {
          if (s.actions?.abort) q.huy = s.actions.abort;
          if (!con()) return q.huy?.();
          if (s.type === QR.QRCodeGenerated) baoQr('GENERATED', { image: `data:image/png;base64,${s.data.image}`, expires_at: new Date(now() + han.qrSong).toISOString() });
          else if (s.type === QR.QRCodeScanned) baoQr('SCANNED', { name: chu(s.data?.display_name, 200) ?? null });
          else if (s.type === QR.QRCodeExpired && q.lan < han.qrLan) { q.lan += 1; s.actions.retry(); }
          else if (s.type === QR.QRCodeExpired || s.type === QR.QRCodeDeclined) { q.het = s.type === QR.QRCodeExpired ? 'EXPIRED' : 'DECLINED'; q.huy(); }
        });
        if (!con()) return;
        qr = null;
        // Hội thoại của kênh thuộc về một tài khoản; quét bằng tài khoản khác thì trộn khách của hai người.
        if (nho.uid && nho.uid !== String(a.getOwnId())) { baoQr('FAILED', { reason: 'WRONG_ACCOUNT' }); if (!api) henLai(han.luiGoc); return; }
        dongApi(); tuChoi = 0; lan = 0; gan(a, true); baoQr('SUCCESS');
      } catch (e) {
        if (!con()) return;
        qr = null; log('canh-bao', 'zalo-quet-ma', { nick: accountId, loi: q.het ?? String(e.message).slice(0, 200), ma: maLoi(e) });
        baoQr(q.het ?? 'FAILED', q.het ? {} : { reason: 'ERROR' }); if (!api) henLai(han.luiGoc);
      }
    }

    // ---- gửi ----
    const choTrucTuyen = () => (truc ? null : new Promise((ok, loi) => {
      const xong = () => { clearTimeout(t); ok(); };
      const t = setTimeout(() => { choNoi = choNoi.filter((f) => f !== xong); loi(new LoiChuaGui('NICK_OFFLINE')); }, han.choNoi);
      choNoi.push(xong);
    }));
    async function gui({ thread_id: thread, text, attachments }, signal) {
      if (camGui) throw new LoiChuaGui(camGui);
      if (!nho.phien) throw new LoiChuaGui('NOT_LOGGED_IN');
      if (attachments?.length) throw new LoiChuaGui('ATTACHMENT_UNSUPPORTED');
      if (typeof thread !== 'string' || !/^\d{5,25}$/.test(thread)) throw new LoiChuaGui('BAD_THREAD');
      if (typeof text !== 'string' || !text.trim()) throw new LoiChuaGui('EMPTY_MESSAGE');
      await choTrucTuyen();
      const doi = guiKe - now(); if (doi > 0) await nghi(doi);
      const a = api; if (!a || !truc || signal?.aborted) throw new LoiChuaGui('NICK_OFFLINE');
      guiKe = now() + han.gianGui + ngauNhien() * han.gianThem;
      let xong; dangGui = new Promise((ok) => { xong = ok; });
      try {
        const id = (await a.sendMessage(text, thread, ThreadType.User))?.message?.msgId;
        if (id == null || String(id) === '0') throw new Error('Zalo không trả mã tin');
        if (daGui.size > 500) daGui.clear();
        daGui.add(String(id));
        return { id: String(id) };
      } catch (e) {
        if (typeof e?.code !== 'number') throw e; // không có mã số của Zalo: mạng đứt hoặc trả lời hỏng, không rõ tin đã đi chưa
        const khoa = KHOA_NICK.test(e.message);
        if (khoa || XAC_MINH.test(e.message)) { camGui = khoa ? 'ACCOUNT_SUSPECTED' : 'ACCOUNT_CHALLENGE'; datTrangThai(khoa ? 'SUSPECTED_BAN' : 'CHALLENGE', { lyDo: e.message.slice(0, 300), code: String(e.code) }); }
        throw new LoiChuaGui(`ZALO_${e.code}: ${e.message}`.slice(0, 300));
      } finally { xong(); dangGui = null; }
    }

    return {
      async mo() { henLuu = setInterval(() => luuPhien(), han.luuPhien); henLuu.unref?.(); if (nho.phien) void noi(); else datTrangThai('LOGGED_OUT'); },
      async dong() { dungQr(); dung = true; clearTimeout(henNoi); clearInterval(henLuu); dongApi(); },
      async lam(loai, payload, { signal } = {}) {
        if (loai === 'message.send') return gui(payload, signal);
        if (loai === 'login.start') void quetQr();
        else if (loai === 'login.cancel') { if (qr) { dungQr(); baoQr('CANCELLED'); if (!api) henLai(han.luiGoc); } }
        else if (loai === 'account.logout') { dungQr(); clearTimeout(henNoi); dongApi(); ghiNho({ phien: null, tu: null }); datTrangThai('LOGGED_OUT'); } else throw new LoiChuaGui('UNSUPPORTED');
        return { id: null };
      },
      trangThai: () => ({ ma: nho.tt?.ma ?? 'LOGGED_OUT', tu: nho.tu ?? null, luc: nho.tt?.luc ?? null, soLanDut: nho.soLanDut ?? 0 }),
    };
  };
}
