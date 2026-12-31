// API cho giao diện quản trị trong giao-dien/. Lỗi trả { error: mã, message: câu cho người đọc }.
//   /api/tk/…     đăng nhập bằng khoá quản trị, phiên nằm trong cookie HttpOnly
//   /api/dash/…   hộp thư, kết nối, bảng sản phẩm, tài liệu, quy trình, mô hình
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { kiemBo, KENH, SaiKhuon } from '../api/lib/agent/luat.mjs';
import { kiemQuyTrinh } from '../api/lib/agent/quy-trinh.mjs';
import { docBangSanPham, khoaTen, kiemSanPham, TRAN_SAN_PHAM } from '../api/lib/agent/san-pham.mjs';
import { docMa, maNgoai, vanTay } from '../api/lib/connector/giao-thuc.mjs';
import { docCsv } from '../api/lib/tri-thuc-trich.mjs';
import { danhMa } from './kho.mjs';
import { KENH_WEB, QUAN_TRI, TRANG_THAI, taoKhoHopThu } from './kho-hop-thu.mjs';
import { nickChoWeb } from './phien-nick.mjs';

const DN = 1; const PHIEN_MS = 30 * 86_400_000; const NHIP_SSE_MS = 25_000; const MAY_SONG_MS = 120_000; const TOI_DA_NICK = 20; const TRANG_SP = 50;
const COOKIE = 'phien_quan_tri'; const LENH_NICK = { 'dang-nhap': 'login.start', 'huy-dang-nhap': 'login.cancel', 'dang-xuat': 'account.logout' };
const CHU = { nguon_khong_duoc_phep: 'Yêu cầu tới từ trang khác nên bị chặn.', chua_dang_nhap: 'Phiên đăng nhập đã hết. Đăng nhập lại.', khoa_quan_tri_sai: 'Khoá quản trị không đúng.' };
export const kiemLuat = (ds) => { const k = kiemBo(ds, { kiemThem: { QUY_TRINH: kiemQuyTrinh } }); return k.ok ? { ok: true, ds: danhMa(k.ds) } : k; };
const boDau = (s) => khoaTen(s).normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
const bam = (s) => createHash('sha256').update(s).digest('hex');
const bangNhau = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

export function taoGiaoDienApi({ kho, khoCn, mayChu, triThuc, luot, cauHinhMoHinh, khoaQuanTri, chuong, demSai, Loi, docJson, ipCua, guiRa, rutTinAgent, tinProxy = false, now = Date.now }) {
  const hop = taoKhoHopThu(kho, { now }); const { cau } = kho;
  kho.db.exec('CREATE TABLE IF NOT EXISTS phien_quan_tri (bam TEXT PRIMARY KEY, het_han INTEGER NOT NULL) WITHOUT ROWID');
  const J = (v = {}) => [200, { ok: true, ...v }]; const sai = (st, ma, loi, them) => { throw new Loi(st, ma, { message: loi, ...them }); };
  const chu = (v, max, loi) => { const s = typeof v === 'string' ? v.trim() : ''; if (!s) sai(400, 'thieu', loi); if (Array.from(s).length > max) sai(400, 'qua_dai', `Tối đa ${max} ký tự`); return s; };
  // đổi khoá quản trị thì mọi phiên cũ hết hiệu lực
  const bamPhien = (token) => bam(`${token}.${bam(khoaQuanTri)}`);
  const cookie = (req) => (req.headers.cookie ?? '').split(';').map((x) => x.trim().split('=')).find(([k]) => k === COOKIE)?.[1] ?? null;
  const datCookie = (req, v, giay) => ({ 'set-cookie': `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${giay}${tinProxy && req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}` });
  const coPhien = (req) => { const t = cookie(req); return !!t && (cau('SELECT het_han FROM phien_quan_tri WHERE bam = ?').get(bamPhien(t))?.het_han ?? 0) > now(); };
  const kiemGoc = (req) => { const o = req.headers.origin; let cung = false; try { cung = o === undefined || new URL(o).host === req.headers.host; } catch { /* Origin hỏng hoặc «null» */ } if (!cung || req.headers['sec-fetch-site'] === 'cross-site') sai(403, 'nguon_khong_duoc_phep', CHU.nguon_khong_duoc_phep); };

  const chung = () => kho.docCauHinh('chung', {}); const dn = () => ({ id: DN, name: chung().tenDoanhNghiep ?? 'Cửa hàng', role: 'OWNER' }); const cuaDn = () => ({ tenants: [dn()], tenant: dn() });
  const ht = (id) => kho.doc(id) ?? sai(404, 'khong_co', 'Hội thoại này không còn.');
  const maTin = (v) => (typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : null);
  const maGui = (v) => (typeof v === 'string' && /^[\w-]{8,64}$/.test(v) ? v : null);

  async function taiKhoan(req, viec) {
    if (viec === 'me' && req.method === 'GET') return coPhien(req) ? J({ email: QUAN_TRI.ten }) : sai(401, 'chua_dang_nhap', CHU.chua_dang_nhap);
    if (req.method !== 'POST') return sai(405, 'phuong_thuc');
    if (viec === 'logout') { const t = cookie(req); if (t) cau('DELETE FROM phien_quan_tri WHERE bam = ?').run(bamPhien(t)); return [200, { ok: true }, datCookie(req, '', 0)]; }
    if (viec !== 'login') return sai(404, 'khong_co');
    const ip = ipCua(req); const cham = demSai.con(ip); if (cham) sai(429, 'qua_nhieu', `Sai khoá quá nhiều lần. Thử lại sau ${cham} giây.`, { choGiay: cham });
    const { khoa } = await docJson(req); if (typeof khoa !== 'string' || !bangNhau(khoa.trim(), khoaQuanTri)) { demSai.ghi(ip); sai(401, 'khoa_quan_tri_sai', CHU.khoa_quan_tri_sai); }
    const token = randomBytes(32).toString('base64url'); cau('DELETE FROM phien_quan_tri WHERE het_han <= ?').run(now()); cau('INSERT INTO phien_quan_tri (bam, het_han) VALUES (?, ?)').run(bamPhien(token), now() + PHIEN_MS);
    return [200, { ok: true }, datCookie(req, token, PHIEN_MS / 1000)];
  }

  function suKien(req, res) {
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no', 'x-content-type-options': 'nosniff' }); res.write('event: lai\ndata: {}\n\n');
    const gui = (loai, id) => res.write(`event: dk\ndata: ${JSON.stringify({ bang: loai === 'TIN' ? 'crm_tin_moi' : 'crm_hoi_thoai', khoa: String(id) })}\n\n`);
    const nhip = setInterval(() => (coPhien(req) ? res.write(': \n\n') : res.end()), NHIP_SSE_MS); chuong.on('doi', gui); res.once('close', () => { clearInterval(nhip); chuong.off('doi', gui); }); return null;
  }

  // ── hộp thư ──
  const meta = async () => J({ ...cuaDn(), me: { id: QUAN_TRI.id, role: 'OWNER', quanLy: true, coGhi: true }, kenh: await dsKenh(), the: hop.dsThe(), nhanVien: [{ id: QUAN_TRI.id, name: QUAN_TRI.ten, role: 'OWNER' }], nhom: [], gioiHan: false, ghiBat: true });
  const dsKenh = async () => [{ id: KENH_WEB, type: 'WEB_CHAT', displayName: 'Web chat', status: 'ACTIVE' }, ...(await khoCn.dsTaiKhoan(DN)).map((t) => ({ id: t.id, type: t.nenTang, displayName: t.ten ?? 'Zalo cá nhân', status: t.bat ? 'ACTIVE' : 'PAUSED' }))];
  function danhSach(q) {
    const so = (k) => (/^-?\d{1,12}$/.test(q.get(k) ?? '') ? Number(q.get(k)) : null); const as = q.get('assigned'); hop.danhThuc();
    return J(hop.ds({
      nhan: as === 'me' ? true : as === 'unassigned' ? false : null, chuaDoc: q.get('unread') === '1', trangThai: TRANG_THAI.includes(q.get('status')) ? q.get('status') : null, canXuLy: q.get('canXuLy') === '1', cho: q.get('cho') === '1',
      kenhId: so('channelId'), theId: so('tagId'), nhom: q.get('loai') === 'nhom', q: (q.get('q') ?? '').trim().slice(0, 100),
    }, { truoc: q.get('cursor'), cuoi: Math.min(100, Math.max(1, so('limit') ?? 30)) }));
  }

  const HOI_THOAI = {
    async reply(id, b) {
      const c = ht(id); const s = chu(b.text, 4000, 'Nhập nội dung tin'); const ma = maGui(b.clientId); if (b.attachments?.length) sai(400, 'chua_ho_tro', 'Bản này chưa gửi được tệp.');
      const traLoi = b.replyToId == null ? null : maTin(b.replyToId); if (b.replyToId != null && !(traLoi && hop.coTin(id, traLoi))) sai(400, 'tin_khong_co', 'Tin được trích không còn.');
      const m = kho.tinNguoi({ id, chu: s, ngoaiId: ma, traLoi }); if (!m) return J({ messageId: String(hop.theoMaGui(id, ma)) });
      await rutTinAgent(id); await guiRa(c, m, s); return J({ messageId: String(m) });
    },
    async notes(id, b) { ht(id); const ma = maGui(b.clientId); return J({ messageId: String(hop.ghiChu({ id, chu: chu(b.text, 4000, 'Nhập ghi chú'), ngoaiId: ma }) ?? hop.theoMaGui(id, ma)) }); },
    async assign(id, b) { ht(id); if (!b.unassign && b.agentId !== QUAN_TRI.id) sai(400, 'nguoi_khong_co', 'Chọn người nhận'); hop.giao(id, !b.unassign); return J({ assignedAgentId: b.unassign ? null : QUAN_TRI.id }); },
    async agent(id, b) { ht(id); if (!['AUTO', 'HUMAN', 'PAUSED'].includes(b.mode)) sai(400, 'che_do_sai', 'Chế độ không có trong danh sách'); kho.datCheDo(id, b.mode); if (b.mode !== 'AUTO') await rutTinAgent(id); return J(); },
    async status(id, b) {
      ht(id); if (!TRANG_THAI.includes(b.status)) sai(400, 'trang_thai_sai', 'Trạng thái không có trong danh sách'); const den = b.status === 'SNOOZED' ? Date.parse(b.snoozedUntil ?? '') : null;
      if (den !== null && !(den > now() && den < now() + 366 * 86_400_000)) sai(400, 'gio_sai', 'Chọn giờ mở lại trong vòng một năm tới'); hop.trangThai(id, b.status, den); return J({ status: b.status });
    },
    async read(id) { ht(id); if (hop.daDoc(id)) chuong.emit('doi', 'HOI_THOAI', id); return J(); },
    async co(id, b) { ht(id); const ds = Array.isArray(b.tinIds) ? b.tinIds.map(maTin) : []; if (!hop.laCo(b.loai) || typeof b.bat !== 'boolean' || !ds.length || ds.length > 200 || ds.includes(null)) sai(400, 'co_sai', 'Chọn tin rồi thử lại'); hop.datCo(id, b.loai, b.bat, ds); chuong.emit('doi', 'HOI_THOAI', id); return J(); },
    async tags(id, b) {
      ht(id);
      if (b.action === 'create') { const ten = chu(b.name, 60, 'Nhập tên thẻ'); hop.taoThe(ten, /^[a-z]{2,12}$/.test(b.color ?? '') ? b.color : 'info'); kho.ganThe(id, [ten], { nguoi: true }); return J(); }
      const theId = Number(b.tagId); const ten = hop.tenThe(theId) ?? sai(404, 'khong_co', 'Thẻ này không còn.'); if (b.action === 'add') kho.ganThe(id, [ten], { nguoi: true }); else if (b.action === 'remove') hop.goThe(id, ten, theId); else sai(400, 'viec_sai'); return J();
    },
    async viewing() { return J(); }, async typing() { return J(); },
  };
  function viSao(ma) {
    const v = /^\d{1,15}$/.test(ma) ? hop.vetCuaTin(Number(ma)) : null; if (!v) sai(404, 'khong_co', 'Chưa có dấu vết cho tin này.');
    return J({ nguon: v.nguon ?? [], luat: v.luat ?? null, lyDo: v.lyDo ?? null, tomTat: v.moHinh ? `Mô hình ${v.moHinh}` : null });
  }
  async function viec(req, p, q) {
    if (p[1] === 'nguoi-nhan') return J({ doanhNghiep: [{ id: DN, ten: dn().name, nguoi: [{ userId: QUAN_TRI.id, name: QUAN_TRI.ten }] }] });
    if (req.method === 'GET') return J({ items: hop.dsViec(Number(q.get('conversationId')) || 0) }); const b = await docJson(req);
    if (req.method === 'POST' && !p[1]) { const id = Number(b.conversationId); ht(id); const han = Date.parse(b.hanLuc ?? ''); if (!Number.isFinite(han)) sai(400, 'gio_sai', 'Chọn hạn cho việc'); const item = hop.taoViec({ id, noiDung: chu(b.noiDung, 500, 'Nhập việc cần làm'), hanLuc: han }); chuong.emit('doi', 'HOI_THOAI', id); return J({ item }); }
    if (req.method !== 'PATCH' || !['MOI', 'DANG_LAM', 'XONG'].includes(b.trangThai)) return sai(400, 'viec_sai'); const ma = Number(p[1]); if (!hop.docViec(ma)) sai(404, 'khong_co', 'Việc này không còn.'); hop.suaViec(ma, b.trangThai); return J({ item: hop.docViec(ma) });
  }
  async function hoSo(req) {
    if (req.method !== 'GET') { const ds = (await docJson(req)).caiDat?.boLoc; if (!Array.isArray(ds) || ds.length > 30 || JSON.stringify(ds).length > 20_000) sai(400, 'bo_loc_sai', 'Tối đa 30 bộ lọc'); kho.ghiCauHinh('boLoc', ds); }
    return J({ caiDat: { boLoc: kho.docCauHinh('boLoc', []) } });
  }

  // ── kết nối ──
  async function ketNoi(req) {
    const theo = hop.theoKenh();
    return J({ ...cuaDn(), canManage: true, ghiBat: true, baseUrl: `${tinProxy && req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${req.headers.host ?? ''}`, aiTraLoiChung: 'LUON', nicks: [],
      channels: (await dsKenh()).map((k) => ({ ...k, aiTraLoi: null, aiTheoDoi: null, coCredential: true, createdAt: null, hoiThoai7Ngay: theo.get(k.id)?.so ?? 0, tinKhachCuoi: theo.get(k.id)?.cuoi ?? null })) });
  }
  async function connector(req, p) {
    if (req.method === 'GET' && p.length === 1) {
      const [may, nick] = await Promise.all([khoCn.dsMay(DN), khoCn.dsTaiKhoan(DN)]);
      return J({ taiVe: null, may: may.map((x) => ({ id: maNgoai('cd', x.id), ten: x.ten, os: x.os, phienBan: x.phienBan, trangThai: x.trangThai, vanTay: vanTay(x.khoaCongKhai), taoLuc: x.taoLuc, nhipLuc: x.nhipLuc, boNoi: x.khaNang.filter((k) => k.startsWith('platform.')).map((k) => k.slice(9).toUpperCase()) })), nick: nick.map((t) => nickChoWeb(t, now())) });
    }
    if (req.method !== 'POST') return sai(405, 'phuong_thuc'); const b = await docJson(req);
    if (p[1] === 'ma') return J(await mayChu.taoMaGhep({ tenantId: DN, userId: 'quan-tri' }));
    if (p[1] === 'may') {
      const deviceId = docMa('cd', p[2] ?? ''); const xacNhan = p[3] === 'xac-nhan'; if (!xacNhan && p[3] !== 'thu-hoi') return sai(404, 'khong_co');
      if (!(await (xacNhan ? khoCn.xacNhanMay({ tenantId: DN, deviceId, vanTay: String(b.vanTay ?? ''), now: now() }) : khoCn.thuHoiMay({ tenantId: DN, deviceId })))) sai(409, 'khong_ap_dung', xacNhan ? 'Máy không còn chờ xác nhận, hoặc vân tay không khớp' : 'Máy không tồn tại hoặc đã thu hồi'); return J();
    }
    if (p[1] !== 'nick') return sai(404, 'khong_co'); const nick = await khoCn.dsTaiKhoan(DN);
    if (!p[2]) {
      if (b.nenTang !== 'ZALO_PERSONAL') sai(400, 'nen_tang_sai', 'Bản này chỉ thêm được nick Zalo cá nhân'); if (b.chapNhanRuiRo !== true) sai(400, 'chua_chap_nhan', 'Cần xác nhận đã hiểu rủi ro bị khoá nick'); if (nick.length >= TOI_DA_NICK) sai(409, 'qua_nhieu_nick', `Tối đa ${TOI_DA_NICK} nick`);
      return J({ id: maNgoai('ca', await khoCn.taoTaiKhoan({ tenantId: DN, nenTang: b.nenTang, ten: chu(b.ten, 120, 'Nhập tên nick') })) }); // nick mới luôn tắt, chủ tự bật
    }
    const accountId = docMa('ca', p[2]); const t = nick.find((x) => x.id === accountId) ?? sai(404, 'khong_co', 'Không thấy nick này');
    if (p[3] === 'bat') { if (typeof b.bat !== 'boolean') sai(400, 'bat_sai'); await khoCn.datBat({ tenantId: DN, accountId, bat: b.bat, now: now() }); return J(); }
    if (!Object.hasOwn(LENH_NICK, p[3] ?? '')) return sai(404, 'khong_co'); if (!t.bat) sai(409, 'dang_tat', 'Nick đang tắt. Bật nick trước');
    if (t.deviceId == null || t.hetHan <= now()) {
      // nick vừa bật: có máy đang sống và đã bật bộ nối thì xếp việc trước, máy nhận nick ở nhịp kế
      const coMay = p[3] !== 'dang-xuat' && (await khoCn.dsMay(DN)).some((x) => x.trangThai === 'ACTIVE' && now() - (x.nhipLuc ?? 0) < MAY_SONG_MS && x.khaNang.includes(`platform.${t.nenTang.toLowerCase()}`));
      if (!coMay) sai(409, 'chua_co_may', 'Chưa có máy nào chạy được nick này. Mở Connector trên máy đã ghép và bật bộ nối Zalo');
    }
    if (p[3] === 'dang-nhap') { if (['PREPARING', 'GENERATED'].includes(t.qr?.ma) && now() - t.qr.luc < 5000) return J(); await khoCn.choQr({ accountId, luc: now() }); }
    await khoCn.xepViec({ tenantId: DN, accountId, type: LENH_NICK[p[3]], payload: {}, hetHan: now() + 60_000, khoa: `${LENH_NICK[p[3]]}-${accountId}-${randomUUID()}` }); return J();
  }

  // ── bảng sản phẩm ──
  const docSp = () => kho.docCauHinh('sanPham', []); const luuSp = (ds) => kho.ghiCauHinh('sanPham', ds); const moi = () => `${now()}-${randomBytes(3).toString('hex')}`;
  const raSp = (s) => ({ id: s.id, ma: s.ma ?? null, ten: s.ten, tenKhac: s.tenKhac ?? null, nhom: s.nhom ?? null, gia: s.gia ?? null, donVi: s.donVi ?? null, conHang: s.conHang !== false, moTa: s.moTa ?? null, anh: s.anh ?? null, trangThai: s.trangThai ?? 'BAN', capNhat: s.capNhat ?? '0' });
  const macDinhSp = { ma: null, tenKhac: null, nhom: null, gia: null, donVi: null, conHang: true, moTa: null, anh: null, trangThai: 'BAN' };
  const trungSp = (ds, sp, bo) => ds.find((x) => x.id !== bo && (khoaTen(x.ten) === khoaTen(sp.ten) || (sp.ma && x.ma?.toLowerCase() === sp.ma.toLowerCase())));
  const maKe = (ds) => Math.max(0, ...ds.map((x) => x.id)) + 1;
  async function sanPham(req, p, q) {
    if (req.method === 'GET') {
      const tim = boDau(q.get('tim') ?? ''); const sau = Number(q.get('sau')) || 0; const tt = q.get('trangThai');
      const loc = docSp().map(raSp).filter((s) => (!tt || s.trangThai === tt) && (!tim || [s.ten, s.ma, s.tenKhac, s.nhom].some((x) => x && boDau(x).includes(tim)))).sort((a, b) => a.id - b.id); const ds = loc.filter((s) => s.id > sau).slice(0, TRANG_SP + 1); const con = ds.length > TRANG_SP; if (con) ds.pop();
      return J({ ...cuaDn(), duocSua: true, ghiBat: true, ds, tiep: con ? ds.at(-1).id : null, tong: loc.length });
    }
    if (req.method !== 'POST') return sai(405, 'phuong_thuc'); const b = await docJson(req, 2 * 1024 * 1024); const ds = docSp();
    if (!p[1]) {
      const k = kiemSanPham(b); if (!k.ok) sai(400, 'san_pham_sai', k.loi); if (ds.length >= TRAN_SAN_PHAM) sai(409, 'qua_nhieu', `Tối đa ${TRAN_SAN_PHAM} sản phẩm`); if (trungSp(ds, k.sp)) sai(409, 'trung', 'Đã có sản phẩm cùng tên hoặc cùng mã');
      const sp = { ...macDinhSp, ...k.sp, id: maKe(ds), capNhat: moi() }; luuSp([...ds, sp]); return J({ sanPham: raSp(sp) });
    }
    if (p[2] === 'ngung') {
      const cu = ds.find((x) => x.id === Number(p[1])) ?? sai(404, 'khong_co', 'Sản phẩm này không còn.'); if (typeof b.ngung !== 'boolean') sai(400, 'viec_sai'); if ((cu.capNhat ?? '0') !== b.capNhat) sai(409, 'da_doi', 'Sản phẩm vừa được sửa ở nơi khác. Tải lại rồi thử lại.');
      const sp = { ...cu, trangThai: b.ngung ? 'NGUNG' : 'BAN', capNhat: moi() }; luuSp(ds.map((x) => (x.id === sp.id ? sp : x))); return J({ sanPham: raSp(sp) });
    }
    if (p[1] !== 'nhap') return sai(404, 'khong_co'); if (typeof b.csv !== 'string' || !b.csv.trim()) sai(400, 'thieu', 'Dán nội dung CSV');
    const bang = docBangSanPham(docCsv(b.csv)); const ra = ds.map((x) => ({ ...x })); const loi = [...bang.loi]; let them = 0; let suaDuoc = 0; let giu = 0; const doiGia = [];
    for (const { dong, sp } of bang.ds) {
      const cu = (sp.ma && ra.find((x) => x.ma?.toLowerCase() === sp.ma.toLowerCase())) || ra.find((x) => khoaTen(x.ten) === khoaTen(sp.ten));
      if (!cu) { if (ra.length >= TRAN_SAN_PHAM) { loi.push({ dong, loi: `Tối đa ${TRAN_SAN_PHAM} sản phẩm` }); continue; } ra.push({ ...macDinhSp, ...sp, id: maKe(ra), capNhat: moi() }); them++; continue; }
      if (trungSp(ra, sp, cu.id)) { loi.push({ dong, loi: 'Tên hoặc mã trùng với một sản phẩm khác đang có' }); continue; }
      const doi = Object.entries(sp).some(([k, v]) => (cu[k] ?? null) !== (v ?? null)); if (!doi) { giu++; continue; }
      if (sp.gia !== undefined && (sp.gia ?? null) !== (cu.gia ?? null)) doiGia.push({ ten: cu.ten, cu: cu.gia ?? null, moi: sp.gia ?? null }); Object.assign(cu, sp, { capNhat: moi() }); suaDuoc++;
    }
    if (b.thu !== true && (them || suaDuoc)) luuSp(ra); return J({ thu: b.thu === true, them, sua: suaDuoc, khongDoiDong: giu, doiGia: doiGia.slice(0, 50), loi: loi.slice(0, 50) });
  }

  // ── tài liệu ──
  async function taiLieu(req, p) {
    const id = Number(p[1]); const mat = () => sai(404, 'khong_co', 'Nguồn này không còn.');
    if (p[1]) { if (req.method === 'GET') return J({ items: triThuc.doan(id) ?? mat() }); if (req.method === 'DELETE') return triThuc.boNguon(id) ? J() : mat(); if (req.method === 'POST') { const n = (await triThuc.napLai(id)) ?? mat(); return J({ id, trangThai: n.trangThai }); } }
    if (req.method === 'GET') return J({ tenantId: DN, canManage: true, khongGuiModelNgoai: false, items: triThuc.ds() }); if (req.method !== 'POST') return sai(405, 'phuong_thuc');
    const b = await docJson(req, 512 * 1024);
    if (b.kind === 'FAQ') {
      const ds = Array.isArray(b.cauHoi) ? b.cauHoi : []; if (!ds.length || ds.length > 200) sai(400, 'thieu', 'Nhập câu hỏi và câu trả lời');
      const cauHoi = ds.map((c) => ({ hoi: chu(c?.hoi, 500, 'Nhập câu hỏi'), dap: chu(c?.dap, 5000, 'Nhập câu trả lời') })); return J({ nguon: await triThuc.themHoiDap({ ten: b.ten ? chu(b.ten, 120) : cauHoi[0].hoi.slice(0, 120), cauHoi }) });
    }
    if (!triThuc.laDiaChi(b.kind)) sai(400, 'loai_sai', 'Loại nguồn này chưa nạp được'); const uri = chu(b.uri, 1000, 'Nhập địa chỉ'); if (!/^https:\/\//i.test(uri)) sai(400, 'dia_chi_sai', 'Địa chỉ phải bắt đầu bằng https://'); return J({ nguon: await triThuc.themDiaChi({ kind: b.kind, uri }) });
  }

  // ── quy trình ──
  const banLuat = () => cau('SELECT so, ghi_chu, nguoi, luc FROM luat_ban ORDER BY so DESC LIMIT 30').all().map((x) => ({ so: x.so, phienBan: x.so, ghiChu: x.ghi_chu, luc: new Date(x.luc).toISOString(), nguoi: x.nguoi ? QUAN_TRI.ten : null }));
  async function quyTrinh(req, p) {
    if (req.method === 'GET') return J({ ...cuaDn(), duocSua: true, ghiBat: true, phienBan: kho.soLuat(), luat: kho.docCauHinh('luat', []), lichSu: banLuat() }); if (req.method !== 'POST') return sai(405, 'phuong_thuc');
    const b = await docJson(req, 512 * 1024); let ds = null; if (b.luat !== undefined) { const k = kiemLuat(b.luat); if (!k.ok) sai(400, 'LUAT_SAI', k.loi, { viTri: k.viTri }); ds = k.ds; }
    if (p[1] === 'chay-thu') {
      const s = chu(b.cau, 2000, 'Nhập câu khách nhắn'); const traLoi = b.traLoi ?? []; if (!KENH.includes(b.kenh)) sai(400, 'kenh_sai', 'Chọn kênh');
      if (!Array.isArray(traLoi) || traLoi.length > 10 || traLoi.some((x) => typeof x !== 'string' || !x.trim() || x.length > 2000)) sai(400, 'tra_loi_sai', 'Tối đa 10 câu khách trả lời tiếp, mỗi câu 1 đến 2000 ký tự');
      return J({ phienBan: ds ? null : kho.soLuat(), ...(await luot.chayThu({ luat: ds ?? kho.docCauHinh('luat', []), cau: s, kenh: b.kenh, traLoi, ...(typeof b.coKienThuc === 'boolean' ? { coKienThuc: b.coKienThuc } : {}) })) });
    }
    if ((b.goc ?? null) !== kho.soLuat()) sai(409, 'da_doi', 'Bộ luật vừa được sửa ở nơi khác. Tải lại rồi thử lại.');
    if (p[1] === 'quay-lai') { const r = cau('SELECT luat FROM luat_ban WHERE so = ?').get(Number(b.ve) || 0) ?? sai(404, 'khong_co', 'Phiên bản này không còn'); const luat = JSON.parse(r.luat); return J({ phienBan: kho.ghiLuat(luat, { ghiChu: `Quay lại bản ${b.ve}`, nguoi: true }), luat }); }
    if (p[1] || !ds) return sai(400, 'thieu', 'Thiếu bộ luật'); if (JSON.stringify(ds) === JSON.stringify(kho.docCauHinh('luat', []))) return J({ phienBan: kho.soLuat(), luat: ds, khongDoi: true });
    return J({ phienBan: kho.ghiLuat(ds, { ghiChu: b.ghiChu ? chu(b.ghiChu, 200) : null, nguoi: true }), luat: ds });
  }

  // ── mô hình ──
  async function llm(req, p) {
    const m = cauHinhMoHinh; if (req.method === 'GET') return J({ tenants: [dn()], tenant: DN, duocSua: true, nhaCungCap: m.nhaCungCap, khoa: m.ra(), macDinh: m.macDinh }); if (req.method !== 'POST') return sai(405, 'phuong_thuc'); const b = await docJson(req);
    if (p[1] === 'kiem') { const kq = b.nhaCungCap == null ? await m.thuDangLuu() : await m.thuBan(b); return kq ? J({ kq }) : sai(404, 'chua_co', 'Chưa lưu mô hình nào'); }
    if (!m.cu(b.capNhat)) sai(409, 'da_doi', 'Cấu hình vừa được sửa ở nơi khác. Tải lại rồi thử lại.'); const cu = m.ra(); if (p[1] && !cu) sai(404, 'chua_co', 'Chưa lưu mô hình nào');
    if (p[1] === 'xoa') { m.xoa(); return J({ khoa: null }); } if (p[1] && p[1] !== 'xoay') return sai(404, 'khong_co');
    const r = await m.luuBan(p[1] ? { nhaCungCap: cu.nhaCungCap, moHinh: cu.moHinh, ...(cu.nhaCungCap === 'TU_CHON' ? { diaChi: cu.diaChi } : {}), khoa: b.khoa || sai(400, 'thieu', 'Nhập khoá mới') } : b); return r.loi ? sai(400, 'mo_hinh_sai', r.loi) : J({ khoa: r.khoa });
  }

  const PHAN = {
    'crm-hop-thu': async (req, p, q) => {
      if (req.method !== 'GET') return sai(405, 'phuong_thuc'); if (!p[1]) return danhSach(q); if (p[1] === 'meta') return meta();
      if (p[2] !== 'messages' || !/^\d+$/.test(p[1])) return sai(404, 'khong_co'); return J(hop.trang(Number(p[1]), { truoc: maTin(q.get('truoc')), cuoi: Math.min(100, Math.max(1, Number(q.get('limit')) || 50)) }) ?? sai(404, 'khong_co', 'Hội thoại này không còn.'));
    },
    'crm-hoi-thoai': async (req, p) => {
      const id = Number(p[1]); if (!Number.isSafeInteger(id)) return sai(404, 'khong_co');
      if (req.method === 'GET') { ht(id); return p[2] === 'hanh-dong' ? J({ items: hop.nhatKy(id) }) : p[2] === 'hien-dien' ? J({ dangGo: [], dangXem: [] }) : sai(404, 'khong_co'); }
      if (req.method !== 'POST') return sai(405, 'phuong_thuc'); return Object.hasOwn(HOI_THOAI, p[2] ?? '') ? HOI_THOAI[p[2]](id, await docJson(req)) : sai(404, 'khong_co');
    },
    'crm-canned': async () => J({ items: kho.docCauHinh('mau', []) }), 'crm-vi-sao': async (_req, p) => viSao(p[1] ?? ''), 'crm-viec': viec, 'crm-ho-so-cua-toi': hoSo, 'crm-ket-noi': ketNoi, 'crm-connector': connector, 'crm-san-pham': sanPham, 'crm-tri-thuc': taiLieu, 'crm-luat': quyTrinh, 'crm-llm': llm,
  };

  return {
    hop,
    async xuLy(req, res, duong, q) {
      try {
        if (req.method !== 'GET') kiemGoc(req); if (duong.startsWith('/api/tk/')) return await taiKhoan(req, duong.slice('/api/tk/'.length));
        if (!coPhien(req)) sai(401, 'chua_dang_nhap', CHU.chua_dang_nhap); const p = duong.slice('/api/dash/'.length).split('/'); if (p[0] === 'su-kien' && req.method === 'GET') return suKien(req, res);
        return Object.hasOwn(PHAN, p[0]) ? await PHAN[p[0]](req, p, q) : sai(404, 'khong_co');
      } catch (e) { if (e instanceof SaiKhuon) throw new Loi(400, 'sai_khuon', { message: e.message }); throw e; }
    },
  };
}
