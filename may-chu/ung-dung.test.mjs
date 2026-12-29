// Máy chủ thật qua HTTP, mô hình giả qua HTTP. Không gọi ra ngoài máy.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { kiemBo } from '../api/lib/agent/luat.mjs';
import { taoKhoaMay } from '../api/lib/connector/giao-thuc.mjs';
import { taoKhach } from '../api/lib/connector/khach.mjs';
import { taoMoHinh } from './mo-hinh.mjs';
import { taoUngDung } from './ung-dung.mjs';

const KHOA = 'khoa-thu-'.repeat(5); const MAU = new URL('../mau/', import.meta.url); const T = mkdtempSync(join(tmpdir(), 'crm-thu-')); const dangMo = new Set();
after(async () => { for (const x of dangMo) await x(); rmSync(T, { recursive: true, force: true, maxRetries: 5 }); });
let so = 0;

/** kich = hàm (thân lời gọi) → message của mô hình giả. Lời gọi phân loại ý của bộ luật luôn trả «không ý nào» và đếm riêng. */
async function moHinhGia(kich) {
  const goi = []; let phanLoai = 0; const sv = createServer(async (q, r) => { let s = ''; for await (const c of q) s += c; const b = JSON.parse(s); const laPhanLoai = b.tool_choice?.function?.name === 'phan_loai'; if (laPhanLoai) phanLoai += 1; else goi.push(b); let m; try { m = laPhanLoai ? cc('phan_loai', { so: [] }) : await kich(b, goi.length); } catch { r.writeHead(500); return r.end('hong'); } r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ choices: [{ message: m }] })); });
  await new Promise((ok) => { sv.listen(0, '127.0.0.1', ok); }); const dong = async () => { dangMo.delete(dong); sv.closeAllConnections(); await new Promise((ok) => { sv.close(ok); }); }; dangMo.add(dong);
  return { goi, dem: () => phanLoai, moHinh: taoMoHinh({ url: `http://127.0.0.1:${sv.address().port}/v1`, khoa: 'khoa-mo-hinh', ten: 'gia' }) };
}
const cc = (name, args) => ({ content: null, tool_calls: [{ id: `c${(so += 1)}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });

async function mo(o = {}) {
  const nhatKy = []; const duongDb = o.duongDb ?? join(T, `${(so += 1)}.db`);
  const u = taoUngDung({ duongDb, khoaQuanTri: KHOA, biMatMa: 'x'.repeat(40), log: (v, t) => nhatKy.push({ v, ...t }), ...o }); const goc = `http://127.0.0.1:${await u.nghe(0, '127.0.0.1')}`;
  const dong = async () => { if (dangMo.delete(dong)) await u.dong(); }; dangMo.add(dong);
  const goi = async (method, duong, than, h = {}) => { const r = await fetch(goc + duong, { method, headers: h, body: than == null ? undefined : typeof than === 'string' ? than : JSON.stringify(than) }); const s = await r.text(); return { status: r.status, headers: r.headers, b: s ? JSON.parse(s) : null }; };
  const qt = (method, duong, than) => goi(method, `/api/quan-tri/${duong}`, than, { authorization: `Bearer ${KHOA}` });
  async function khach() {
    const { b: { token } } = await goi('POST', '/api/chat/phien'); const h = { authorization: `Bearer ${token}` }; let sau = 0;
    const lay = async (cho = 0) => { const { b } = await goi('GET', `/api/chat/tin?sau=${sau}&cho=${cho}`, null, h); if (b.tin.length) sau = b.tin.at(-1).id; return b.tin.filter((t) => t.nguon !== 'KHACH'); };
    return { h, token, lay, gui: (chu, ma) => goi('POST', '/api/chat/tin', { chu, ma }, h), async hoi(chu) { await this.gui(chu); await u.luot.choHet(); return (await lay()).map((t) => t.chu); } };
  }
  return { u, goc, goi, qt, khach, nhatKy, dong, duongDb };
}
async function napMau(m) {
  assert.equal((await m.qt('PUT', 'cau-hinh/san-pham', readFileSync(new URL('san-pham.csv', MAU), 'utf8'))).status, 200);
  assert.equal((await m.qt('PUT', 'cau-hinh/luat', readFileSync(new URL('luat.json', MAU), 'utf8'))).status, 200);
  assert.equal((await m.qt('PUT', 'cau-hinh/giong', readFileSync(new URL('giong.json', MAU), 'utf8'))).status, 200);
  m.u.triThuc.napThuMuc(join(import.meta.dirname, '../mau/tri-thuc'));
}

test('không có mô hình: hỏi giá đọc thẳng từ bảng, chào thì chào lại, câu khác gọi người một lần', async () => {
  const m = await mo(); await napMau(m); const k = await m.khach();
  assert.deepEqual(await k.hoi('Cà phê sữa bao nhiêu một ly vậy shop?'), ['Cà phê sữa: 25.000đ/ly, còn hàng.']);
  assert.deepEqual(await k.hoi('chào shop'), ['Chào bạn, bạn cần hỏi gì ạ?']);
  assert.match((await k.hoi('Quán có chỗ đậu ô tô không?'))[0], /báo nhân viên/); assert.deepEqual(await k.hoi('Có wifi không?'), []);
  const { b } = await m.qt('GET', 'hoi-thoai'); assert.match(b.hoiThoai[0].cho.lyDo, /đậu ô tô/);
});

test('luật chạy trước mô hình; người trả lời thì Agent dừng; trả lại quyền thì chỉ trả lời tin mới', async () => {
  const { goi, dem, moHinh } = await moHinhGia(() => ({ content: 'Dạ em chào anh/chị ạ' })); const m = await mo({ moHinh }); await napMau(m); const k = await m.khach();
  assert.match((await k.hoi('Giao sai món rồi, hoàn tiền cho tôi'))[0], /xin lỗi/); assert.deepEqual([goi.length, dem()], [0, 0]);
  const { b: { hoiThoai: [ht] } } = await m.qt('GET', 'hoi-thoai'); assert.deepEqual(ht.the, ['Gấp']); assert.equal(ht.cho.lyDo, 'Khách phàn nàn hoặc đòi hoàn tiền');
  await m.qt('POST', `hoi-thoai/${ht.id}/tin`, { chu: 'Mình là Lan, để mình xử lý' }); assert.deepEqual(await k.hoi('xin chào'), ['Mình là Lan, để mình xử lý']); assert.equal(goi.length, 0);
  await m.qt('POST', `hoi-thoai/${ht.id}/che-do`, { cheDo: 'AUTO' }); await m.u.luot.xep(ht.id); assert.equal(goi.length, 0, 'tin cũ không được trả lời lại');
  assert.deepEqual(await k.hoi('chào em'), ['Dạ em chào anh/chị ạ']); assert.equal(goi.length, 1);
});

test('có mô hình: tra kho rồi trả lời có dẫn nguồn; giá bịa bị chặn, thay bằng dòng trong bảng', async () => {
  const { goi, moHinh } = await moHinhGia((b, n) => (n === 1 ? cc('tra_tri_thuc', { q: 'phí giao hàng' }) : n === 2 ? { content: 'Dạ phí giao 15.000đ một đơn ạ [1].' } : { content: 'Dạ phin nhôm 50.000đ ạ [1].' }));
  const m = await mo({ moHinh }); await napMau(m); const k = await m.khach();
  assert.deepEqual(await k.hoi('Phí giao hàng thế nào?'), ['Dạ phí giao 15.000đ một đơn ạ [1].']);
  assert.equal(goi[0].tool_choice.function.name, 'tra_tri_thuc'); assert.match(goi[1].messages.at(-1).content, /bán kính 5 km/);
  assert.deepEqual(await k.hoi('Phin nhôm giá bao nhiêu?'), ['Phin nhôm: 65.000đ/cái, còn hàng.']);
});

test('người tiếp quản trong lúc mô hình đang viết: câu của Agent không được gửi', async () => {
  let tha; const cong = new Promise((ok) => { tha = ok; }); const { goi, moHinh } = await moHinhGia(async () => { await cong; return { content: 'Dạ em chào ạ' }; }); const m = await mo({ moHinh }); const k = await m.khach();
  await k.gui('xin chào'); while (!goi.length) await new Promise((ok) => { setTimeout(ok, 5); });
  await m.qt('POST', 'hoi-thoai/1/tin', { chu: 'Mình trả lời đây' }); tha(); await m.u.luot.choHet();
  assert.deepEqual((await k.lay()).map((t) => [t.nguon, t.chu]), [['NGUOI', 'Mình trả lời đây']]); assert.ok(m.nhatKy.some((x) => x.v === 'nguoi-tiep-quan'));
});

test('mô hình hỏng: vẫn trả lời từ bảng, nhật ký không có khoá mô hình', async () => {
  const { moHinh } = await moHinhGia(() => { throw new Error('x'); }); const m = await mo({ moHinh }); await napMau(m); const k = await m.khach();
  assert.deepEqual(await k.hoi('phin nhôm giá sao'), ['Phin nhôm: 65.000đ/cái, còn hàng.']); assert.ok(m.nhatKy.some((x) => x.v === 'mo-hinh-loi')); assert.doesNotMatch(JSON.stringify(m.nhatKy), /khoa-mo-hinh/);
});

test('tắt máy lúc chưa trả lời: mở lại thì trả lời nốt, đúng một lần; gửi trùng mã không tạo tin thứ hai', async () => {
  const m = await mo(); const k = await m.khach(); const ma = randomBytes(8).toString('hex'); m.u.kho.ghiCauHinh('chung', { cauChao: 'Chào bạn' });
  m.u.kho.tinVao({ id: 1, chu: 'chào shop', ngoaiId: ma }); await m.dong();
  const n = await mo({ duongDb: m.duongDb }); await n.u.luot.choHet(); const r = await n.goi('POST', '/api/chat/tin', { chu: 'chào shop', ma }, k.h); assert.equal(r.b.trung, true); await n.u.luot.choHet();
  assert.deepEqual(n.u.kho.dsTin(1).map((t) => [t.nguon, t.chu]), [['KHACH', 'chào shop'], ['AGENT', 'Chào bạn']]);
});

test('quyền: quản trị cần khoá, sai nhiều lần thì chặn; phiên khách không đọc được hội thoại khác; nguồn lạ bị từ chối', async () => {
  const m = await mo({ nguonChoPhep: ['https://shop.example'] }); const a = await m.khach(); const b = await m.khach(); await a.gui('bí mật của a');
  assert.deepEqual(await b.lay(), []); assert.equal((await m.goi('GET', '/api/chat/tin', null, { authorization: `Bearer ${'z'.repeat(32)}` })).status, 401); assert.equal((await m.goi('GET', '/api/quan-tri/hoi-thoai')).status, 401);
  assert.equal((await m.goi('POST', '/api/chat/phien', null, { origin: 'https://la.example' })).status, 403);
  const ok = await m.goi('POST', '/api/chat/phien', null, { origin: 'https://shop.example' }); assert.equal(ok.status, 201); assert.equal(ok.headers.get('access-control-allow-origin'), 'https://shop.example');
  assert.equal((await m.goi('OPTIONS', '/api/chat/tin', null, { origin: 'https://shop.example' })).status, 204);
  assert.equal((await a.gui('x'.repeat(4001))).status, 400); assert.equal((await m.goi('POST', '/api/chat/tin', 'y'.repeat(70_000), a.h)).status, 413);
  for (let i = 0; i < 25; i++) await m.goi('GET', '/api/quan-tri/hoi-thoai', null, { authorization: `Bearer ${'k'.repeat(40)}` }); assert.equal((await m.qt('GET', 'hoi-thoai')).status, 429);
  assert.throws(() => taoUngDung({ duongDb: ':memory:', khoaQuanTri: 'ngan', biMatMa: 'x'.repeat(40) }), /32 ký tự/);
});

test('cấu hình sai bị từ chối và không ghi đè bản đang chạy; dữ liệu mẫu hợp lệ', async () => {
  const m = await mo(); await napMau(m); assert.ok(kiemBo(JSON.parse(readFileSync(new URL('luat.json', MAU))).luat).ok);
  assert.equal((await m.qt('PUT', 'cau-hinh/san-pham', 'Cột lạ\n1')).status, 400); assert.equal((await m.qt('PUT', 'cau-hinh/luat', { luat: [{ khi: { loai: 'X' } }] })).status, 400); assert.equal((await m.qt('PUT', 'cau-hinh/chung', { muiGio: 'Sao/Hoa' })).status, 400);
  assert.equal((await m.qt('GET', 'cau-hinh/san-pham')).b.sanPham.length, 8); assert.equal((await m.qt('GET', 'cau-hinh/khac')).status, 404);
  const { b } = await m.qt('POST', 'tri-thuc', { kind: 'URL', uri: 'http://127.0.0.1/x' }); assert.equal(b.loi, 'nap_khong_duoc'); assert.match(b.chiTiet, /Chỉ nhận địa chỉ https/);
});

test('Connector: tài khoản tắt sẵn; bật rồi tin vào được Agent trả lời qua hàng việc; người nhắn từ điện thoại thì việc chưa giao bị rút', async () => {
  const m = await mo(); await napMau(m); const kh = taoKhoaMay();
  const k = taoKhach({ khoaRieng: kh.khoaRieng, gui: async ({ method, path, headers, body }) => { const r = await fetch(m.goc + path, { method, headers, body: method === 'GET' ? undefined : body }); return { status: r.status, headers: Object.fromEntries(r.headers), json: await r.json() }; } });
  const { b: { ma } } = await m.qt('POST', 'connector/ma-ghep'); const g = await k.ghep({ code: ma, public_key: kh.khoaCongKhai, device_name: 'Máy thử', os: 'linux', version: '1.0.0' }); k.may.deviceId = g.json.device_id;
  assert.equal((await k.chao({ version: '1.0.0' })).json.error, 'DEVICE_PENDING'); const { b: { may } } = await m.qt('GET', 'connector/may'); assert.equal(may[0].vanTay, g.json.fingerprint); assert.equal(may[0].khoaCongKhai, undefined);
  assert.equal((await m.qt('POST', `connector/may/${may[0].id}/xac-nhan`, { vanTay: may[0].vanTay })).b.ok, true);
  const { b: tk } = await m.qt('POST', 'connector/tai-khoan', { nenTang: 'ZALO_PERSONAL', ten: 'Nick bán hàng' }); assert.equal(tk.bat, false);
  assert.equal((await k.xinQuyen(tk.id)).json.error, 'ACCOUNT_DISABLED'); await m.qt('POST', `connector/tai-khoan/${tk.id}/bat`, { bat: true }); const { lease_epoch: epoch } = (await k.xinQuyen(tk.id)).json;
  const sk = (type, id, text, them = {}) => ({ event_id: `ev_${randomBytes(12).toString('base64url')}`, account_id: tk.id, lease_epoch: epoch, seq: (so += 1), type, occurred_at: new Date().toISOString(), data: { thread: { id: 'k1', kind: 'direct' }, sender: { id: 'k1', name: 'Khách' }, message: { id, text, attachments: [], reply_to: null } }, ...them });
  const vao = async (...ds) => { const r = await k.guiSuKien(ds); assert.equal(r.status, 200, JSON.stringify(r.json)); await m.u.luot.choHet(); };
  const v1 = sk('message.received', 'm1', 'phin inox hay phin nhôm giá sao'); await vao(v1); await vao(v1);
  const { json: { commands } } = await k.layViec(); assert.equal(commands.length, 1); assert.deepEqual(commands[0].payload, { thread_id: 'k1', text: 'Phin nhôm: 65.000đ/cái, còn hàng.' });
  await vao(sk('message.received', 'm2', 'bạc xỉu giá sao')); await vao(sk('message.echo', 'm3', 'Để chị trả lời nhé'));
  assert.deepEqual((await k.layViec()).json.commands.map((c) => c.command_id).filter((c) => c !== commands[0].command_id), [], 'việc chưa giao phải bị rút');
  assert.equal(m.u.kho.doc(1).cheDo, 'HUMAN'); await vao(sk('message.received', 'm4', 'cà phê đen giá sao')); assert.equal(m.u.kho.dsTin(1).at(-1).nguon, 'KHACH');
  await m.qt('POST', 'hoi-thoai/1/tin', { chu: 'Dạ 20 nghìn ạ' }); assert.equal((await k.layViec()).json.commands.at(-1).payload.text, 'Dạ 20 nghìn ạ');
});
