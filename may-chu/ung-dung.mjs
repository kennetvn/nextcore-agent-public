// Máy chủ HTTP: giao diện quản trị, web chat cho khách, API quản trị, giao thức Connector v1. Không phụ thuộc npm.
//   /                                giao diện quản trị đã dựng trong giao-dien/dist
//   /thu                             trang thử web chat, không trang trí
//   /api/tk · /api/dash              API của giao diện, xem giao-dien-api.mjs
//   /api/chat/phien · tin            khách: tạo phiên, gửi tin, lấy tin (chờ dài tối đa 25 giây)
//   /api/quan-tri/…                  cần «Authorization: Bearer <khoá quản trị>»
//   /api/connector/v1/…              Connector, xác thực bằng chữ ký Ed25519 của từng máy
import { createHash, timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { kiemGiong } from '../api/lib/agent/giong.mjs';
import { docBangSanPham } from '../api/lib/agent/san-pham.mjs';
import { GOC, docMa, maNgoai, vanTay } from '../api/lib/connector/giao-thuc.mjs';
import { boDem, taoMayChu, tranThan } from '../api/lib/connector/may-chu.mjs';
import { docCsv } from '../api/lib/tri-thuc-trich.mjs';
import { taoCauHinhMoHinh } from './cau-hinh-mo-hinh.mjs';
import { kiemLuat, taoGiaoDienApi } from './giao-dien-api.mjs';
import { taoKhoConnector } from './kho-connector.mjs';
import { moKho } from './kho.mjs';
import { CHUNG_MAC_DINH, taoLuot } from './luot.mjs';
import { docPhien, docQr } from './phien-nick.mjs';
import { docTrang } from './trang-tinh.mjs';
import { taoTriThuc } from './tri-thuc.mjs';

const DN = 1; const HAN_GUI_MS = 15 * 60_000; const DAI_TIN = 4000;
const NEN_TANG = /^[A-Z][A-Z_]{1,31}$/;
const DAU = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' };
class Loi extends Error { constructor(status, ma, them) { super(ma); Object.assign(this, { status, ma, them }); } }
const bam = (s) => createHash('sha256').update(s).digest();

/** Câu trả lời soạn sẵn: [{ tat, ten, chu }], gõ «/tat» trong ô soạn tin để chèn. */
export function docMau(ds) {
  const dung = Array.isArray(ds) && ds.length <= 200 && ds.every((m) => /^[\p{L}\p{N}_-]{1,30}$/u.test(m?.tat ?? '') && typeof m.ten === 'string' && m.ten.length <= 120 && typeof m.chu === 'string' && m.chu.trim() && m.chu.length <= 4000);
  if (!dung) throw new Loi(400, 'mau_sai', { chiTiet: 'mau = [{ tat, ten, chu }], tối đa 200 mẫu' });
  return ds.map((m, i) => ({ id: i + 1, shortcut: m.tat, title: m.ten, content: m.chu }));
}

export function taoUngDung({ duongDb, khoaQuanTri, biMatMa, moHinh = null, nguonChoPhep = [], tinProxy = false, now = Date.now, log = () => {}, tinMoiPhut = 20, phienMoiGio = 60, thuMucGiaoDien }) {
  if (typeof khoaQuanTri !== 'string' || khoaQuanTri.length < 32) throw new Error('KHOA_QUAN_TRI cần ít nhất 32 ký tự');
  const chuong = new EventEmitter().setMaxListeners(0); const kho = moKho(duongDb, { now, khiDoi: (loai, id) => chuong.emit('doi', loai, id) }); const triThuc = taoTriThuc(kho.db, { now, log }); const khoCn = taoKhoConnector(kho.db);
  const cauHinhMoHinh = taoCauHinhMoHinh({ kho, biMat: biMatMa, macDinh: moHinh, now }); const trang = docTrang(thuMucGiaoDien);
  const bamKhoa = bam(khoaQuanTri);
  const demTin = boDem(tinMoiPhut, 60_000, now); const demPhien = boDem(phienMoiGio, 3600_000, now); const demSai = boDem(20, 60_000, now);

  /** Đưa tin ra kênh ngoài qua Connector. Khoá theo mã tin nên xếp lại không gửi hai lần. */
  async function guiRa(c, maTin, chu) {
    chuong.emit(`ht:${c.id}`);
    if (c.accountId) await khoCn.xepViec({ tenantId: DN, accountId: c.accountId, type: 'message.send', payload: { thread_id: c.threadId, text: chu }, hetHan: now() + HAN_GUI_MS, khoa: `tin-${maTin}` });
  }
  const luot = taoLuot({ kho, triThuc, layMoHinh: cauHinhMoHinh.lay, guiRa, now, log });
  const rutTinAgent = async (id) => { for (const m of kho.tinAgentChuaGiao(id)) await khoCn.rutViec(`tin-${m}`, 'NGUOI_TIEP_QUAN'); };

  const mayChu = taoMayChu({
    kho: khoCn, biMatMa, now, log: (s) => log('connector', { loi: s }),
    nhanSuKien: async (tk, sk, { late, commandId }) => {
      const thuTu = sk.epoch * 10_000_000_000 + sk.seq;
      if (sk.type === 'login.qr') { await khoCn.ghiQr({ accountId: tk.id, thuTu, qr: docQr(sk.data, sk.luc) }); return; }
      if (sk.type === 'account.status') { const phien = docPhien(sk.data, sk.luc); if (phien) await khoCn.ghiPhien({ accountId: tk.id, thuTu, phien }); return; }
      if (commandId || !['message.received', 'message.echo'].includes(sk.type) || sk.data.thread.kind !== 'direct') return;
      const { thread, sender, message } = sk.data; const c = kho.theoKenh({ kenh: tk.nenTang, accountId: tk.id, threadId: thread.id, tenKhach: sender?.name ?? null });
      const v = { id: c.id, chu: String(message.text ?? '').slice(0, DAI_TIN), ngoaiId: message.id };
      // tin gửi tay từ điện thoại: người đã tiếp quản
      if (sk.type === 'message.echo') { if (kho.tinNguoi(v)) await rutTinAgent(c.id); return; }
      const m = kho.tinVao({ ...v, dinhKem: message.attachments?.length ? message.attachments.map((a) => ({ type: a?.type ?? 'file' })) : null }); if (!m) return;
      if (late) { kho.choNguoi(c.id, 'Tin tới trễ sau khi mất kết nối, Agent không tự trả lời'); kho.xongLuot(c.id, m); } else void luot.xep(c.id);
    },
  });

  const docThan = async (req, tran) => { const ch = []; let n = 0; for await (const c of req) { n += c.length; if (n > tran) throw new Loi(413, 'qua_lon'); ch.push(c); } return Buffer.concat(ch); };
  const docJson = async (req, tran = 64 * 1024) => { const b = await docThan(req, tran); try { const v = b.length ? JSON.parse(b.toString('utf8')) : {}; if (v && typeof v === 'object') return v; } catch { /* báo ở dưới */ } throw new Loi(400, 'json_sai'); };
  const bearer = (req) => /^Bearer ([\w-]{20,200})$/.exec(req.headers.authorization ?? '')?.[1] ?? null;
  const ipCua = (req) => (tinProxy && String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim()) || req.socket.remoteAddress || '?';
  const chu = (v, max, ma) => { const s = typeof v === 'string' ? v.trim() : ''; if (!s || s.length > max) throw new Loi(400, ma); return s; };
  const nhieuQua = (giay) => { throw new Loi(429, 'qua_nhieu', { choGiay: giay }); };

  /** Trình duyệt gửi Origin khi gọi chéo miền: chỉ nhận chính máy chủ này và các nguồn đã khai. */
  function kiemNguon(req, res) {
    const o = req.headers.origin; if (!o) return;
    let cung = false; try { cung = new URL(o).host === req.headers.host; } catch { /* Origin hỏng hoặc «null» */ }
    if (!cung && !nguonChoPhep.includes(o)) throw new Loi(403, 'nguon_khong_duoc_phep');
    if (!cung) { res.setHeader('access-control-allow-origin', o); res.setHeader('vary', 'Origin'); res.setHeader('access-control-allow-headers', 'authorization, content-type'); res.setHeader('access-control-allow-methods', 'GET, POST'); }
  }

  async function chat(req, res, duong, q) {
    kiemNguon(req, res); if (req.method === 'OPTIONS') return [204];
    const ip = ipCua(req);
    if (duong === '/api/chat/phien' && req.method === 'POST') {
      const cham = demPhien.con(ip); if (cham) nhieuQua(cham); demPhien.ghi(ip);
      return [201, { token: kho.taoPhienWeb().token }];
    }
    if (duong !== '/api/chat/tin') throw new Loi(404, 'khong_co');
    const token = bearer(req); const c = token && kho.theoToken(token); if (!c) throw new Loi(401, 'phien_sai');
    if (req.method === 'POST') {
      const cham = Math.max(demTin.con(`c${c.id}`), demTin.con(ip)); if (cham) nhieuQua(cham); demTin.ghi(`c${c.id}`); demTin.ghi(ip);
      const b = await docJson(req); const s = chu(b.chu, DAI_TIN, 'tin_rong_hoac_qua_dai'); const ngoaiId = typeof b.ma === 'string' && /^[\w-]{8,64}$/.test(b.ma) ? b.ma : null;
      const id = kho.tinVao({ id: c.id, chu: s, ngoaiId }); chuong.emit(`ht:${c.id}`); void luot.xep(c.id);
      return [202, { id, trung: id === null }];
    }
    if (req.method !== 'GET') throw new Loi(405, 'phuong_thuc');
    const sau = Math.max(0, Number.parseInt(q.get('sau') ?? '0', 10) || 0); const han = Math.min(25, Math.max(0, Number(q.get('cho')) || 0)) * 1000;
    const lay = () => kho.dsTin(c.id, { sau }).map(({ id, nguon, chu: s, luc }) => ({ id, nguon, chu: s, luc }));
    let ds = lay();
    if (!ds.length && han) {
      await new Promise((ok) => { const ten = `ht:${c.id}`; const het = () => { clearTimeout(t); chuong.off(ten, het); req.off('close', het); res.off('close', het); ok(); }; const t = setTimeout(het, han); chuong.once(ten, het); res.once('close', het); });
      ds = lay();
    }
    return [200, { tin: ds, cheDo: kho.doc(c.id).cheDo }];
  }

  const CAU_HINH = {
    async chung(req) {
      const b = await docJson(req); const v = { ...CHUNG_MAC_DINH };
      if (b.tenDoanhNghiep != null) v.tenDoanhNghiep = chu(b.tenDoanhNghiep, 120, 'ten_sai'); if (b.cauChao != null) v.cauChao = chu(b.cauChao, 500, 'cau_chao_sai');
      if (b.muiGio != null) { try { new Intl.DateTimeFormat('vi', { timeZone: b.muiGio }); v.muiGio = b.muiGio; } catch { throw new Loi(400, 'mui_gio_sai'); } }
      if (b.datLich != null) { if (!/^https:\/\/\S{4,500}$/.test(b.datLich)) throw new Loi(400, 'dat_lich_sai'); v.datLich = b.datLich; }
      return v;
    },
    async luat(req) { const k = kiemLuat((await docJson(req, 512 * 1024)).luat); if (!k.ok) throw new Loi(400, 'luat_sai', { viTri: k.viTri, chiTiet: k.loi }); return k.ds; },
    async giong(req) { const k = kiemGiong(await docJson(req)); if (!k.ok) throw new Loi(400, 'giong_sai', { chiTiet: k.loi }); return k.giong; },
    async 'san-pham'(req) { const k = docBangSanPham(docCsv((await docThan(req, 2 * 1024 * 1024)).toString('utf8'))); if (k.loi.length) throw new Loi(400, 'bang_sai', { chiTiet: k.loi.slice(0, 20) }); return k.ds.map(({ sp }, i) => ({ id: i + 1, ...sp })); },
  };
  CAU_HINH['tra-loi-nhanh'] = async (req) => docMau((await docJson(req, 256 * 1024)).mau);
  const KHOA_CH = { chung: 'chung', luat: 'luat', giong: 'giong', 'san-pham': 'sanPham', 'tra-loi-nhanh': 'mau' };
  const giaoDien = taoGiaoDienApi({ kho, khoCn, mayChu, triThuc, luot, cauHinhMoHinh, khoaQuanTri, chuong, demSai, Loi, docJson, ipCua, guiRa, rutTinAgent, tinProxy, now });

  async function quanTri(req, res, duong) {
    const ip = ipCua(req); const cham = demSai.con(ip); if (cham) nhieuQua(cham);
    if (!timingSafeEqual(bam(bearer(req) ?? ''), bamKhoa)) { demSai.ghi(ip); throw new Loi(401, 'khoa_quan_tri_sai'); }
    const p = duong.slice('/api/quan-tri/'.length).split('/'); const viec = `${req.method} ${p.map((x) => (/^(?:\d+|c[da]_\d+)$/.test(x) ? ':' : x)).join('/')}`; const id = Number(p[1]);
    const ht = () => { const c = kho.doc(id); if (!c) throw new Loi(404, 'khong_co'); return c; };
    switch (viec) {
      case 'GET hoi-thoai': return [200, { hoiThoai: kho.dsHoiThoai() }];
      case 'GET hoi-thoai/:': return [200, { ...ht(), tin: kho.dsTin(id) }];
      case 'POST hoi-thoai/:/tin': { const c = ht(); const s = chu((await docJson(req)).chu, DAI_TIN, 'tin_rong_hoac_qua_dai'); const m = kho.tinNguoi({ id, chu: s }); await rutTinAgent(id); await guiRa(c, m, s); return [201, { id: m }]; }
      case 'POST hoi-thoai/:/che-do': {
        ht(); const { cheDo } = await docJson(req); if (!['AUTO', 'HUMAN', 'PAUSED'].includes(cheDo)) throw new Loi(400, 'che_do_sai');
        kho.datCheDo(id, cheDo); if (cheDo !== 'AUTO') await rutTinAgent(id); return [200, ht()];
      }
      case 'GET khach': return [200, { khach: kho.dsKhach() }];
      case 'GET tri-thuc': return [200, { nguon: triThuc.dsNguon() }];
      case 'POST tri-thuc': { const b = await docJson(req); try { return [201, { soDoan: await triThuc.napDiaChi({ kind: String(b.kind), uri: String(b.uri) }) }]; } catch (e) { throw new Loi(400, 'nap_khong_duoc', { chiTiet: String(e.message).slice(0, 200) }); } }
      case 'POST connector/ma-ghep': return [201, await mayChu.taoMaGhep({ tenantId: DN, userId: 'quan-tri' })];
      case 'GET connector/may': return [200, { may: (await khoCn.dsMay(DN)).map(({ khoaCongKhai, ...m }) => ({ ...m, id: maNgoai('cd', m.id), vanTay: vanTay(khoaCongKhai) })) }];
      case 'POST connector/may/:/xac-nhan': return [200, { ok: await khoCn.xacNhanMay({ tenantId: DN, deviceId: docMa('cd', p[2]), vanTay: String((await docJson(req)).vanTay ?? ''), now: now() }) }];
      case 'POST connector/may/:/thu-hoi': return [200, { ok: await khoCn.thuHoiMay({ tenantId: DN, deviceId: docMa('cd', p[2]) }) }];
      case 'GET connector/tai-khoan': return [200, { taiKhoan: (await khoCn.dsTaiKhoan(DN)).map((t) => ({ ...t, id: maNgoai('ca', t.id) })) }];
      // tài khoản mới luôn ở trạng thái tắt: chủ phải tự bật
      case 'POST connector/tai-khoan': { const b = await docJson(req); if (!NEN_TANG.test(b.nenTang ?? '')) throw new Loi(400, 'nen_tang_sai'); return [201, { id: maNgoai('ca', await khoCn.taoTaiKhoan({ tenantId: DN, nenTang: b.nenTang, ten: b.ten ? chu(b.ten, 120, 'ten_sai') : null })), bat: false }]; }
      case 'POST connector/tai-khoan/:/bat': { const { bat } = await docJson(req); if (typeof bat !== 'boolean') throw new Loi(400, 'bat_sai'); return [200, { ok: await khoCn.datBat({ tenantId: DN, accountId: docMa('ca', p[2]), bat, now: now() }), bat }]; }
      default: {
        const khoa = p[0] === 'cau-hinh' && p.length === 2 && Object.hasOwn(KHOA_CH, p[1]) ? KHOA_CH[p[1]] : null; if (!khoa) throw new Loi(404, 'khong_co');
        if (req.method === 'PUT') { const v = await CAU_HINH[p[1]](req); kho.ghiCauHinh(khoa, v); return [200, { [khoa]: v }]; }
        if (req.method === 'GET') return [200, { [khoa]: kho.docCauHinh(khoa) }];
        throw new Loi(405, 'phuong_thuc');
      }
    }
  }

  async function xuLy(req, res) {
    const u = new URL(req.url, 'http://x'); const duong = u.pathname;
    if (duong === GOC || duong.startsWith(`${GOC}/`)) {
      const ac = new AbortController(); res.on('close', () => ac.abort());
      const k = await mayChu.xuLy({ method: req.method, path: req.url, headers: req.headers, body: await docThan(req, tranThan(req.url)), ip: ipCua(req), signal: ac.signal });
      return [k.status, k.body, k.headers];
    }
    if (duong.startsWith('/api/chat/')) return chat(req, res, duong, u.searchParams);
    if (duong.startsWith('/api/quan-tri/')) return quanTri(req, res, duong);
    if (req.method === 'GET' && duong === '/khoe') return [200, { ok: true, moHinh: cauHinhMoHinh.lay()?.ten ?? null }];
    if (duong.startsWith('/api/tk/') || duong.startsWith('/api/dash/')) return giaoDien.xuLy(req, res, duong, u.searchParams);
    const t = ['GET', 'HEAD'].includes(req.method) && !duong.startsWith('/api/') ? trang(duong) : null;
    if (t) { res.writeHead(200, { ...DAU, ...t.dau }); res.end(req.method === 'GET' ? t.than : undefined); return null; }
    throw new Loi(404, 'khong_co');
  }

  const sv = createServer({ requestTimeout: 60_000, headersTimeout: 10_000 }, async (req, res) => {
    let k;
    try { k = await xuLy(req, res); } catch (e) {
      if (!(e instanceof Loi)) log('loi', { duong: req.url.split('?')[0], loi: e.message });
      const loi = /^\/api\/(?:tk|dash)\//.test(req.url) ? 'error' : 'loi';
      k = e instanceof Loi ? [e.status, { [loi]: e.ma, ...e.them }, e.status === 429 ? { 'retry-after': String(e.them.choGiay) } : {}] : [500, { [loi]: 'loi_may_chu' }];
    }
    if (!k || res.destroyed || res.headersSent) return;
    const than = k[1] === undefined ? '' : JSON.stringify(k[1]);
    res.writeHead(k[0], { ...DAU, ...(than ? { 'content-type': 'application/json; charset=utf-8' } : {}), ...k[2] }); res.end(than);
  });
  const nhip = setInterval(() => { giaoDien.hop.danhThuc(); void mayChu.baoTri(); }, 30_000); nhip.unref();

  return {
    kho, khoCn, triThuc, luot, mayChu, moHinh: cauHinhMoHinh.lay,
    nghe: (cong, dia = '0.0.0.0') => new Promise((ok, hong) => { sv.once('error', hong); sv.listen(cong, dia, () => { for (const id of kho.dangDo()) void luot.xep(id); ok(sv.address().port); }); }),
    async dong() { clearInterval(nhip); const dongSv = new Promise((ok) => { sv.close(ok); }); sv.closeAllConnections(); await dongSv; await luot.choHet(); kho.dong(); },
  };
}
