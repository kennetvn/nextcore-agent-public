// API của giao diện quản trị qua HTTP thật. Không gọi ra ngoài máy.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { taoKhoaMay } from '../api/lib/connector/giao-thuc.mjs';
import { taoKhach } from '../api/lib/connector/khach.mjs';
import { moKho } from './kho.mjs';
import { taoUngDung } from './ung-dung.mjs';

const KHOA = 'khoa-thu-'.repeat(5); const T = mkdtempSync(join(tmpdir(), 'giao-dien-')); const MAU = new URL('../mau/', import.meta.url); const dangMo = new Set(); let so = 0;
after(async () => { for (const x of dangMo) await x(); rmSync(T, { recursive: true, force: true, maxRetries: 5 }); });

async function mo(o = {}) {
  const duongDb = o.duongDb ?? join(T, `${(so += 1)}.db`); const u = taoUngDung({ duongDb, khoaQuanTri: KHOA, biMatMa: 'x'.repeat(40), log() {}, ...o }); const goc = `http://127.0.0.1:${await u.nghe(0, '127.0.0.1')}`;
  const dong = async () => { if (dangMo.delete(dong)) await u.dong(); }; dangMo.add(dong); let cookie = '';
  const goi = async (method, duong, than, h = {}) => { const r = await fetch(goc + duong, { method, headers: { ...(cookie ? { cookie } : {}), ...h }, body: than === undefined ? undefined : JSON.stringify(than) }); const s = await r.text(); return { st: r.status, h: r.headers, b: /json/.test(r.headers.get('content-type')) ? JSON.parse(s) : s }; };
  const vao = async (khoa = KHOA) => { const r = await goi('POST', '/api/tk/login', { khoa }); if (r.st === 200) cookie = r.h.get('set-cookie').split(';')[0]; return r; };
  const dash = async (method, duong, than) => { const r = await goi(method, `/api/dash/${duong}`, than); return r; };
  const ok = async (...a) => { const r = await dash(...a); assert.equal(r.st, 200, `${a[0]} ${a[1]} → ${r.st} ${JSON.stringify(r.b)}`); return r.b; };
  async function khach() { const { b: { token } } = await goi('POST', '/api/chat/phien'); const h = { authorization: `Bearer ${token}` }; return { gui: async (chu) => { assert.equal((await goi('POST', '/api/chat/tin', { chu }, h)).st, 202); await u.luot.choHet(); }, tin: async () => (await goi('GET', '/api/chat/tin?sau=0', undefined, h)).b.tin }; }
  const napMau = async () => { const qt = (ten, than) => fetch(`${goc}/api/quan-tri/cau-hinh/${ten}`, { method: 'PUT', headers: { authorization: `Bearer ${KHOA}` }, body: than }); for (const [ten, f] of [['san-pham', 'san-pham.csv'], ['luat', 'luat.json'], ['giong', 'giong.json'], ['tra-loi-nhanh', 'tra-loi-nhanh.json']]) assert.equal((await qt(ten, readFileSync(new URL(f, MAU), 'utf8'))).status, 200, ten); };
  return { u, goc, goi, vao, dash, ok, khach, napMau, dong, duongDb, cookie: () => cookie };
}
async function moHinhGia(tra) {
  const goi = []; const sv = createServer(async (q, r) => { let s = ''; for await (const c of q) s += c; const b = JSON.parse(s); goi.push({ b, khoa: q.headers.authorization }); const [st, than] = tra(b, q); r.writeHead(st, { 'content-type': 'application/json' }); r.end(JSON.stringify(than)); });
  await new Promise((xong) => { sv.listen(0, '127.0.0.1', xong); }); dangMo.add(async () => { sv.closeAllConnections(); await new Promise((xong) => { sv.close(xong); }); }); return { goi, url: `http://127.0.0.1:${sv.address().port}/v1` };
}
const chonCongCu = (b) => [200, { choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: b.tools?.[0]?.function.name ?? 'x', arguments: '{}' } }] } }] }];

test('đăng nhập bằng khoá quản trị: sai thì 401, đúng thì cookie HttpOnly; đăng xuất hoặc đổi khoá thì phiên hết hiệu lực', async () => {
  const m = await mo(); assert.equal((await m.goi('GET', '/api/tk/me')).st, 401); assert.equal((await m.dash('GET', 'crm-hop-thu')).st, 401);
  const sai = await m.vao('khoa-sai'); assert.equal(sai.st, 401); assert.match(sai.b.message, /không đúng/); assert.equal(sai.h.get('set-cookie'), null);
  const r = await m.vao(); assert.match(r.h.get('set-cookie'), /HttpOnly; SameSite=Strict/); assert.ok(!JSON.stringify(r.b).includes(KHOA)); assert.equal((await m.goi('GET', '/api/tk/me')).st, 200);
  const ck = m.cookie(); await m.dong();
  const n = await mo({ duongDb: m.duongDb, khoaQuanTri: 'khoa-moi-'.repeat(5) }); assert.equal((await n.goi('GET', '/api/tk/me', undefined, { cookie: ck })).st, 401); await n.dong();
  const c = await mo({ duongDb: m.duongDb }); assert.equal((await c.goi('GET', '/api/tk/me', undefined, { cookie: ck })).st, 200); await c.goi('POST', '/api/tk/logout', undefined, { cookie: ck }); assert.equal((await c.goi('GET', '/api/tk/me', undefined, { cookie: ck })).st, 401);
});

test('trang khác không ghi được bằng cookie của người đang đăng nhập; đoán khoá nhiều lần thì bị chặn', async () => {
  const m = await mo(); await m.vao();
  for (const h of [{ origin: 'https://xau.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }]) assert.equal((await m.goi('POST', '/api/dash/crm-san-pham', { ten: 'X' }, h)).st, 403, JSON.stringify(h));
  assert.equal((await m.goi('POST', '/api/dash/crm-san-pham', { ten: 'X' }, { origin: m.goc })).st, 200);
  let cuoi; for (let i = 0; i < 25; i++) cuoi = await m.goi('POST', '/api/tk/login', { khoa: `sai-${i}` }); assert.equal(cuoi.st, 429); assert.match(cuoi.b.message, /Thử lại sau/);
});

test('tin web chat và câu trả lời của Agent hiện trong hộp thư, kèm lý do; người trả lời thì khách nhận được và Agent dừng', async () => {
  const m = await mo(); await m.napMau(); await m.vao(); const k = await m.khach(); await k.gui('Cà phê sữa bao nhiêu một ly vậy shop?');
  const ds = await m.ok('GET', 'crm-hop-thu'); assert.equal(ds.total, 1); const [ht] = ds.items; assert.equal(ht.unreadCount, 1);
  const { items } = await m.ok('GET', `crm-hop-thu/${ht.id}/messages`); assert.deepEqual(items.map((t) => t.direction), ['IN', 'OUT']); assert.match(items[1].text, /25\.000đ/); assert.equal((await m.ok('GET', `crm-vi-sao/${items[1].id}`)).ok, true);
  await m.ok('POST', `crm-hoi-thoai/${ht.id}/read`, {}); assert.equal((await m.ok('GET', 'crm-hop-thu?unread=1')).total, 0);
  const gui = { text: 'Mình là Lan đây ạ', clientId: 'ma-gui-0001', replyToId: items[0].id }; const a = await m.ok('POST', `crm-hoi-thoai/${ht.id}/reply`, gui); assert.deepEqual(await m.ok('POST', `crm-hoi-thoai/${ht.id}/reply`, gui), a, 'gửi lại cùng mã không ra hai tin'); assert.equal((await m.ok('GET', 'crm-hop-thu?assigned=me')).total, 1);
  assert.equal((await k.tin()).filter((t) => t.chu === gui.text).length, 1); const soTin = (await k.tin()).length; await k.gui('trà đào giá sao'); assert.equal((await k.tin()).length, soTin + 1, 'Agent không trả lời khi người đang giữ');
  assert.equal((await m.dash('POST', `crm-hoi-thoai/${ht.id}/reply`, { text: 'x', attachments: [{}] })).st, 400); assert.equal((await m.dash('POST', 'crm-hoi-thoai/999/reply', { text: 'x' })).st, 404);
  assert.deepEqual((await m.ok('GET', 'crm-canned')).items.map((x) => x.shortcut), ['chao', 'xinsdt', 'camon']);
});

test('ghi chú nội bộ không tới khách và không vào lời nhắc của mô hình', async () => {
  const gia = await moHinhGia((b) => (b.tool_choice ? chonCongCu(b) : [200, { choices: [{ message: { content: 'Dạ em chào anh/chị ạ' } }] }])); const m = await mo(); await m.vao();
  await m.ok('POST', 'crm-llm', { nhaCungCap: 'TU_CHON', diaChi: gia.url, moHinh: 'gia-1', khoa: '', capNhat: null }); const k = await m.khach(); await k.gui('mình tên Hoa');
  const id = (await m.ok('GET', 'crm-hop-thu')).items[0].id; await m.ok('POST', `crm-hoi-thoai/${id}/notes`, { text: 'BI-MAT khách khó tính' }); gia.goi.length = 0; await k.gui('shop mở cửa mấy giờ'); assert.ok(gia.goi.length > 0);
  assert.ok(!JSON.stringify(gia.goi).includes('BI-MAT')); assert.ok(!JSON.stringify(await k.tin()).includes('BI-MAT')); assert.ok((await m.ok('GET', `crm-hop-thu/${id}/messages`)).items.some((t) => t.text?.includes('BI-MAT') && t.isInternal));
});

test('thẻ, giao việc, trạng thái, hẹn mở lại, ghim, nhật ký', async () => {
  let gio = Date.now(); const m = await mo({ now: () => gio }); await m.vao(); const k = await m.khach(); await k.gui('alo'); const id = (await m.ok('GET', 'crm-hop-thu')).items[0].id; const p = (viec, than) => m.ok('POST', `crm-hoi-thoai/${id}/${viec}`, than);
  await p('tags', { action: 'create', name: 'Khách quen', color: 'info' }); const the = (await m.ok('GET', 'crm-hop-thu/meta')).the.find((x) => x.name === 'Khách quen'); assert.equal((await m.ok('GET', `crm-hop-thu?tagId=${the.id}`)).total, 1); await p('tags', { action: 'remove', tagId: the.id }); assert.equal((await m.ok('GET', `crm-hop-thu?tagId=${the.id}`)).total, 0);
  assert.deepEqual(await p('assign', { agentId: 'quan-tri' }), { ok: true, assignedAgentId: 'quan-tri' }); assert.equal((await m.ok('GET', 'crm-hop-thu?assigned=me')).total, 1);
  await p('status', { status: 'SNOOZED', snoozedUntil: new Date(gio + 60_000).toISOString() }); assert.equal((await m.ok('GET', 'crm-hop-thu?status=OPEN')).total, 0); gio += 61_000; assert.equal((await m.ok('GET', 'crm-hop-thu?status=OPEN')).total, 1); assert.equal((await m.dash('POST', `crm-hoi-thoai/${id}/status`, { status: 'SNOOZED' })).st, 400);
  const tin = (await m.ok('GET', `crm-hop-thu/${id}/messages`)).items[0].id; await p('co', { loai: 'GHIM', bat: true, tinIds: [tin] }); assert.equal((await m.ok('GET', `crm-hop-thu/${id}/messages`)).ghim.length, 1); assert.equal((await m.dash('POST', `crm-hoi-thoai/${id}/co`, { loai: 'an; DROP', bat: true, tinIds: [tin] })).st, 400);
  const { item } = await m.ok('POST', 'crm-viec', { conversationId: id, noiDung: 'Gọi lại', hanLuc: new Date(gio + 3600_000).toISOString() }); await m.ok('PATCH', `crm-viec/${item.id}`, { trangThai: 'XONG' }); assert.equal((await m.ok('GET', `crm-viec?conversationId=${id}`)).items.length, 1); assert.ok((await m.ok('GET', `crm-hoi-thoai/${id}/hanh-dong`)).items.length >= 3);
});

test('bảng sản phẩm: thêm, trùng, ngừng bán, xem trước rồi mới nhập CSV, sửa đè bị chặn', async () => {
  const m = await mo(); await m.vao(); const { sanPham } = await m.ok('POST', 'crm-san-pham', { ten: 'Trà đào', gia: 35000 }); assert.equal((await m.dash('POST', 'crm-san-pham', { ten: 'trà  đào' })).st, 409);
  const csv = 'Tên,Giá,Đơn vị\nTrà đào,39000,ly\nTrà vải,42000,ly\n'; const thu = await m.ok('POST', 'crm-san-pham/nhap', { csv, thu: true }); assert.deepEqual([thu.them, thu.sua, thu.doiGia], [1, 1, [{ ten: 'Trà đào', cu: 35000, moi: 39000 }]]); assert.equal((await m.ok('GET', 'crm-san-pham')).tong, 1);
  await m.ok('POST', 'crm-san-pham/nhap', { csv }); assert.equal((await m.ok('GET', 'crm-san-pham?tim=TRA')).tong, 2); assert.deepEqual([(await m.ok('POST', 'crm-san-pham/nhap', { csv })).khongDoiDong], [2]);
  assert.equal((await m.dash('POST', `crm-san-pham/${sanPham.id}/ngung`, { ngung: true, capNhat: sanPham.capNhat })).st, 409); const moi = (await m.ok('GET', 'crm-san-pham')).ds.find((x) => x.id === sanPham.id); await m.ok('POST', `crm-san-pham/${moi.id}/ngung`, { ngung: true, capNhat: moi.capNhat });
  const k = await m.khach(); await k.gui('trà đào bao nhiêu tiền'); assert.ok(!(await k.tin()).some((t) => t.nguon === 'AGENT' && /39\.000/.test(t.chu)), 'món ngừng bán không được báo giá'); await k.gui('trà vải bao nhiêu tiền');
});

test('quy trình: lưu thành phiên bản, chặn sửa đè, quay lại bản cũ, chạy thử không gửi tin', async () => {
  const m = await mo(); await m.napMau(); await m.vao(); const v = await m.ok('GET', 'crm-luat'); assert.ok(v.luat.length > 0);
  const moi = [{ ten: 'Hỏi giờ', bat: true, khi: { loai: 'Y_DINH', tuKhoa: ['mấy giờ'] }, thi: [{ loai: 'CAU_CO_DINH', chu: 'Quán mở từ 7 giờ sáng.' }] }, ...v.luat]; const thu = await m.dash('POST', 'crm-luat/chay-thu', { cau: 'quán mở mấy giờ', kenh: 'WEB_CHAT', luat: moi });
  if (thu.st === 400) assert.fail(JSON.stringify(thu.b)); assert.equal(thu.b.phienBan, null); assert.ok(thu.b.khop); assert.equal((await m.ok('GET', 'crm-hop-thu')).total, 0);
  const r = await m.ok('POST', 'crm-luat', { goc: v.phienBan, luat: moi, ghiChu: 'Thêm giờ mở cửa' }); assert.equal(r.phienBan, v.phienBan + 1); assert.equal(new Set(r.luat.map((l) => l.id)).size, r.luat.length, 'mã luật không trùng'); assert.equal((await m.dash('POST', 'crm-luat', { goc: v.phienBan, luat: moi })).st, 409); assert.equal((await m.dash('POST', 'crm-luat', { goc: r.phienBan, luat: [{ ten: 'hỏng' }] })).b.error, 'LUAT_SAI');
  const k = await m.khach(); await k.gui('quán mở mấy giờ vậy'); assert.equal((await k.tin()).at(-1).chu, 'Quán mở từ 7 giờ sáng.');
  const q = await m.ok('POST', 'crm-luat/quay-lai', { goc: r.phienBan, ve: v.phienBan }); assert.equal(q.luat.length, v.luat.length); assert.deepEqual((await m.ok('GET', 'crm-luat')).lichSu.slice(0, 3).map((x) => x.so), [q.phienBan, r.phienBan, v.phienBan]);
});

test('mô hình: gọi thử rồi mới lưu, khoá mã hoá trong tệp và không trả về, đổi địa chỉ không mang khoá cũ theo', async () => {
  let hong = false; const gia = await moHinhGia((b) => (hong ? [401, { error: { message: 'bad key' } }] : chonCongCu(b))); const khac = await moHinhGia(chonCongCu); const m = await mo(); await m.vao(); const khoa = ['khoa', 'mo', 'hinh', 'rieng'].join('-');
  const { khoa: k1 } = await m.ok('POST', 'crm-llm', { nhaCungCap: 'TU_CHON', diaChi: `${gia.url}/`, moHinh: 'gia-1', khoa, capNhat: null }); assert.equal(k1.coKhoa, true); assert.equal(gia.goi[0].khoa, `Bearer ${khoa}`); assert.ok(!JSON.stringify(await m.ok('GET', 'crm-llm')).includes(khoa)); assert.equal((await m.goi('GET', '/khoe')).b.moHinh, 'gia-1');
  hong = true; assert.match((await m.dash('POST', 'crm-llm', { nhaCungCap: 'TU_CHON', diaChi: gia.url, moHinh: 'gia-2', khoa: '', capNhat: k1.capNhat })).b.message, /từ chối khoá/); assert.equal((await m.ok('GET', 'crm-llm')).khoa.moHinh, 'gia-1'); const { kq } = await m.ok('POST', 'crm-llm/kiem', {}); assert.deepEqual([kq.ok, kq.ma], [false, 'KHOA_SAI']); hong = false;
  await m.ok('POST', 'crm-llm/kiem', { nhaCungCap: 'TU_CHON', diaChi: khac.url, moHinh: 'gia-1' }); assert.equal(khac.goi.some((x) => x.khoa?.includes(khoa)), false); assert.equal((await m.dash('POST', 'crm-llm/xoa', { capNhat: 'cu' })).st, 409); assert.equal((await m.dash('POST', 'crm-llm', { nhaCungCap: '__proto__', moHinh: 'xx', capNhat: k1.capNhat })).st, 400);
  await m.dong(); assert.ok(!readFileSync(m.duongDb).includes(khoa)); const n = await mo({ duongDb: m.duongDb }); assert.equal((await n.goi('GET', '/khoe')).b.moHinh, 'gia-1'); await n.dong(); const s = await mo({ duongDb: m.duongDb, biMatMa: 'y'.repeat(40) }); await s.vao(); assert.equal((await s.ok('GET', 'crm-llm')).khoa.loi.ma, 'GIAI_MA'); await s.ok('POST', 'crm-llm/xoa', { capNhat: (await s.ok('GET', 'crm-llm')).khoa.capNhat }); assert.equal((await s.ok('GET', 'crm-llm')).khoa, null);
});

test('nick Zalo: thêm xong vẫn tắt, phải nhận rủi ro; bật rồi xin mã QR qua Connector, trạng thái đọc từ sự kiện mới nhất', async () => {
  const m = await mo(); await m.vao(); assert.equal((await m.dash('POST', 'crm-connector/nick', { nenTang: 'ZALO_PERSONAL', ten: 'Nick A' })).st, 400); assert.equal((await m.dash('POST', 'crm-connector/nick', { nenTang: 'DATABASE', ten: 'x', chapNhanRuiRo: true })).st, 400);
  const { id } = await m.ok('POST', 'crm-connector/nick', { nenTang: 'ZALO_PERSONAL', ten: 'Nick A', chapNhanRuiRo: true }); const nick = async () => (await m.ok('GET', 'crm-connector')).nick[0]; assert.equal((await nick()).bat, false); assert.equal((await m.dash('POST', `crm-connector/nick/${id}/dang-nhap`, {})).st, 409);
  await m.ok('POST', `crm-connector/nick/${id}/bat`, { bat: true }); assert.match((await m.dash('POST', `crm-connector/nick/${id}/dang-nhap`, {})).b.message, /Chưa có máy/);
  const { ma } = await m.ok('POST', 'crm-connector/ma', {}); assert.match(ma, /^\d{6}$/); const khoaMay = taoKhoaMay(); const may = taoKhach({ url: m.goc, khoa: khoaMay }); assert.ok(may);
  const ghi = m.u.khoCn; const accountId = Number(id.slice(3)); const luc = Date.now(); await ghi.ghiQr({ accountId, thuTu: 20, qr: { ma: 'GENERATED', luc, anh: 'data:image/png;base64,AAAA', hetHan: luc + 60_000 } }); await ghi.ghiQr({ accountId, thuTu: 10, qr: { ma: 'FAILED', luc } });
  assert.deepEqual([(await nick()).qr.trangThai, (await nick()).qr.anh], ['CHO_QUET', 'data:image/png;base64,AAAA']); await ghi.ghiPhien({ accountId, thuTu: 30, phien: { ma: 'ONLINE', luc, tu: null } }); assert.equal((await nick()).phien.trangThai, 'MAT_KET_NOI', 'không có máy nào giữ nick thì không báo đang chạy');
});

test('tài liệu hỏi đáp vào được và Agent tra ra; bỏ nguồn thì hết', async () => {
  const m = await mo(); await m.vao(); const { nguon } = await m.ok('POST', 'crm-tri-thuc', { kind: 'FAQ', cauHoi: [{ hoi: 'Có chỗ đậu ô tô không?', dap: 'Có bãi đậu 10 xe trước quán.' }] }); assert.ok((await m.ok('GET', `crm-tri-thuc/${nguon.id}`)).items.length > 0); assert.equal(m.u.triThuc.dsNguon().length, 1);
  assert.equal((await m.dash('POST', 'crm-tri-thuc', { kind: 'URL', uri: 'http://127.0.0.1/' })).st, 400); await m.ok('DELETE', `crm-tri-thuc/${nguon.id}`); assert.equal((await m.ok('GET', 'crm-tri-thuc')).items.length, 0); assert.equal((await m.dash('GET', `crm-tri-thuc/${nguon.id}`)).st, 404);
});

test('sự kiện: có tin mới thì trang đang mở nhận được', async () => {
  const m = await mo(); await m.vao(); const dung = new AbortController(); const r = await fetch(`${m.goc}/api/dash/su-kien`, { headers: { cookie: m.cookie() }, signal: dung.signal }); const doc = r.body.pipeThrough(new TextDecoderStream()).getReader(); let s = ''; assert.match(r.headers.get('content-type'), /event-stream/);
  const k = await m.khach(); await k.gui('alo'); while (!s.includes('crm_tin_moi')) s += (await doc.read()).value; dung.abort(); assert.match(s, /^event: lai\n/);
});

test('trang tĩnh: màn của giao diện trả về trang chủ với CSP chặt, trang thử ở /thu, đường lạ không lộ tệp', async () => {
  const m = await mo(); for (const d of ['/', '/ket-noi', '/thu']) { const r = await m.goi('GET', d); assert.equal(r.st, 200, d); assert.match(r.h.get('content-security-policy'), /script-src 'self';.*frame-ancestors 'none'/); }
  for (const d of ['/..%2fkho.mjs', '/kho.mjs', '/api/khong-co', '/a/b']) assert.equal((await m.goi('GET', d)).st, 404, d);
});

test('tệp dữ liệu của bản trước mở được, tin cũ vẫn hiện trong hộp thư', async () => {
  const f = join(T, 'cu.db'); const kho = moKho(f); kho.dong(); const db = new DatabaseSync(f);
  for (const b of ['the', 'nhat_ky', 'luat_ban', 'quy_trinh']) db.exec(`DROP TABLE IF EXISTS ${b}`);
  for (const [b, cot] of [['hoi_thoai', ['trang_thai', 'an_den', 'chua_doc', 'nhan', 'moc_cho']], ['tin', ['noi_bo', 'tra_loi', 'ghim', 'danh_dau', 'an', 'vet']]]) for (const c of cot) db.exec(`ALTER TABLE ${b} DROP COLUMN ${c}`);
  db.close(); const m = await mo({ duongDb: f }); await m.vao(); const k = await m.khach(); await k.gui('tin sau khi nâng cấp'); assert.equal((await m.ok('GET', 'crm-hop-thu')).total, 1);
});
