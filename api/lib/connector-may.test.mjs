// Lõi Connector (connector/) chạy với máy chủ giao thức thật, đồng hồ giả, mạng và nền tảng giả. Mỗi khẳng định «không mất, không đôi» có một bản đối chứng.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { taoMayChu } from './connector/may-chu.mjs';
import { taoKhoBoNho } from './connector/kho-bo-nho.mjs';
import { taoKhach } from './connector/khach.mjs';
import { docMa, maNgoai, taoKhoaMay, vanTay } from './connector/giao-thuc.mjs';
import { moSo } from '../../connector/lib/so-dia.mjs';
import { taoLoi } from '../../connector/lib/loi.mjs';
import { docBiMat } from '../../connector/lib/bi-mat.mjs';
import { LoiChuaGui } from '../../connector/lib/bo-noi-gia.mjs';
import { docMayChu } from '../../connector/lib/mang.mjs';
import { taoDongHoGia } from '../../connector/thu/dong-ho-gia.mjs';
import { chayGietNong } from '../../connector/thu/giet-nong.mjs';

const BI_MAT = 'khoa-thu-cho-so-dia-cua-connector-0001'; const PHUT = 60_000;
const goc = mkdtempSync(join(tmpdir(), 'nc-may-')); const dangMo = new Set();
test.after(() => { for (const m of dangMo) try { m.so.dong(); } catch { /* đã đóng */ } rmSync(goc, { recursive: true, force: true, maxRetries: 5 }); });
let soThuMuc = 0; const duongMoi = () => join(goc, `${(soThuMuc += 1)}.db`);
/** Ngẫu nhiên lặp lại được. */
const gieo = (x) => () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };

async function canh({ matTraLoi = 0, hat = 7 } = {}) {
  const dh = taoDongHoGia(); const kho = taoKhoBoNho(); const nhan = []; let tho = 0; const rd = gieo(hat);
  const s = taoMayChu({ kho, now: dh.now, cho: dh.cho, biMatMa: 'x'.repeat(40), toiDaMoiPhut: 1e6, nhanSuKien: async (_t, sk, { late, commandId }) => { nhan.push({ ma: sk.data.message?.id, type: sk.type, late, commandId }); } });
  const mang = { dut: false, cat: new AbortController(), matTraLoi };
  const gui = (ten) => async ({ method, path, headers, body, signal }) => {
    if (mang.dut || mang[ten]) { await dh.cho(5); throw Object.assign(new Error('mat mang'), { cause: { code: 'ENETUNREACH' } }); }
    if (path.includes('/commands')) mang.hoiViec = (mang.hoiViec ?? 0) + 1;
    if (mang.loi5xx) return { status: 502, headers: { 'retry-after': '60' }, json: {}, ...mang.loi5xx };
    if (path.endsWith('/events')) tho += JSON.parse(body).events.length;
    const ngat = new AbortController(); const huy = () => ngat.abort(); signal?.addEventListener('abort', huy, { once: true });
    const cat = new Promise((_, loi) => { const c = () => { huy(); loi(new Error('cat')); }; mang.cat.signal.addEventListener('abort', c, { once: true }); signal?.addEventListener('abort', c, { once: true }); });
    const r = await Promise.race([s.xuLy({ method, path, headers, body: Buffer.from(body ?? ''), ip: '1', signal: ngat.signal }), cat]);
    if (rd() < mang.matTraLoi) throw new Error('mat tra loi');
    return { status: r.status, headers: r.headers, json: JSON.parse(JSON.stringify(r.body)) };
  };
  const nick = await kho.taoTaiKhoan({ tenantId: 1, channelId: 9, nenTang: 'THU' }); await kho.datBat({ tenantId: 1, accountId: nick, bat: true, now: dh.now() });
  let soViec = 0;
  return {
    dh, kho, nhan, mang, nick, ca: maNgoai('ca', nick), tho: () => tho,
    dut() { mang.dut = true; mang.cat.abort(); }, noi() { mang.dut = false; mang.cat = new AbortController(); },
    xepViec: (text, songMs = 10 * PHUT) => kho.xepViec({ tenantId: 1, accountId: nick, type: 'message.send', payload: { thread_id: 'k', text }, hetHan: dh.now() + songMs, khoa: `v${(soViec += 1)}` }),
    async may(ten = 'm1', duong = duongMoi()) {
      const so = moSo({ duong, biMat: BI_MAT, now: dh.now }); const k = taoKhoaMay(); const { ma } = await s.taoMaGhep({ tenantId: 1, userId: ten });
      const g = await taoKhach({ gui: gui(ten) }).ghep({ code: ma, public_key: k.khoaCongKhai, device_name: ten, os: 'linux', version: '1.0.0' });
      so.ghiMay({ ...k, deviceId: g.json.device_id }); const id = docMa('cd', g.json.device_id);
      const nt = { nhan: [], gui: [], tre: 0, hong: null, mo: 0, dong: 0, nhanTin: null, giu: [] };
      const xa = async () => { while (nt.nhanTin && nt.giu.length) { const t = nt.giu[0]; await nt.nhanTin(t); nt.giu.shift(); } };
      const m = {
        so, nt, id, duong, nhatKy: [],
        duyet: () => kho.xacNhanMay({ tenantId: 1, deviceId: id, vanTay: vanTay(k.khoaCongKhai), now: dh.now(), userId: 'u' }),
        thuHoi: () => kho.thuHoiMay({ tenantId: 1, deviceId: id, now: dh.now() }),
        bat(boNoi, llm = null) {
          m.loi = taoLoi({
            so: m.so, gui: gui(ten), llm, phienBan: '1.0.0', now: dh.now, mono: dh.mono, cho: dh.cho, ngauNhien: rd, log: (muc, viec, t) => m.nhatKy.push(JSON.stringify({ muc, viec, ...t })),
            boNoi: boNoi ?? { THU: ({ nhan: n }) => ({
              async mo() { nt.mo += 1; nt.nhanTin = n; await xa(); }, async dong() { nt.dong += 1; nt.nhanTin = null; },
              async lam(_l, p) { if (nt.hong === 'chua-gui') throw new LoiChuaGui('OFFLINE'); nt.gui.push(p.text); if (nt.hong === 'mat-ket-noi') throw new Error('ECONNRESET'); if (nt.tre) await dh.cho(nt.tre); return { id: `${ten}-o${nt.gui.length}` }; },
            }) },
          });
          m.loi.chay();
        },
        /** Khách nhắn. Phiên đang đóng thì nền tảng giữ tin và giao khi phiên mở lại. */
        async khachNhan(id2) { nt.nhan.push(id2); nt.giu.push({ type: 'message.received', luc: dh.now(), data: { thread: { id: 'k', kind: 'direct' }, sender: { id: 'k' }, message: { id: id2, text: `noi-dung-${id2}` } } }); await xa(); },
        async tat() { const p = m.loi.dung(); await dh.troi(10_000); await p; },
        async moLai({ matSo = false } = {}) { await m.tat(); const may = m.so.docMay(); m.so.dong(); m.so = moSo({ duong: matSo ? duongMoi() : duong, biMat: BI_MAT, now: dh.now }); if (matSo) m.so.ghiMay(may); m.bat(); await dh.troi(2000); },
      };
      dangMo.add(m);
      return m;
    },
    async mayChay(ten, duong) { const m = await this.may(ten, duong); await m.duyet(); m.bat(); await dh.troi(3000); return m; },
  };
}
const doiChieu = (c, m) => {
  const den = c.nhan.filter((x) => x.type === 'message.received').map((x) => x.ma); const co = new Set(den);
  return { nhan: m.nt.nhan.length, mat: m.nt.nhan.filter((x) => !co.has(x)).length, doi: den.length - co.size };
};

async function mat30Phut({ matSo }) {
  const c = await canh(); const m = await c.mayChay(); let i = 0;
  const chay = async (phut) => { for (let k = 0; k < phut * 6; k++) { await m.khachNhan(`t${(i += 1)}`); await c.dh.troi(10_000); } };
  await chay(5); const truoc = i;
  c.dut(); await chay(12); await m.moLai({ matSo }); await chay(18); const trongLucDut = i - truoc;
  c.noi(); await chay(3); await c.dh.troi(2 * PHUT);
  return { c, m, truoc, trongLucDut, ...doiChieu(c, m) };
}

test('tắt mạng 30 phút, giữa chừng tắt mở lại tiến trình: không mất, không đôi; tin cũ mang cờ late, tin trước và sau thì không', async () => {
  const r = await mat30Phut({ matSo: false });
  assert.deepEqual([r.nhan, r.trongLucDut, r.mat, r.doi], [228, 180, 0, 0]);
  const late = new Map(r.c.nhan.map((x) => [x.ma, x.late]));
  assert.equal(late.get('t1'), false); for (const i of [20, 71, 73, 179]) assert.equal(late.get(`t${r.truoc + i}`), true, `t+${i}`); assert.equal(late.get(`t${r.nhan}`), false);
  assert.equal(r.m.so.dem().suKienCho, 0);
});

test('ĐỐI CHỨNG: cùng kịch bản nhưng sổ không sống qua lượt tắt mở thì có mất tin', async () => {
  const r = await mat30Phut({ matSo: true });
  assert.ok(r.mat > 50, `mất ${r.mat}`);
});

test('đứt mạng dưới 90 giây: quyền chưa hết hạn nên tin không bị đánh dấu trễ', async () => {
  const c = await canh(); const m = await c.mayChay();
  await c.dh.troi(28_000); c.dut(); for (let i = 0; i < 5; i++) { await m.khachNhan(`a${i}`); await c.dh.troi(8000); } c.noi(); await c.dh.troi(PHUT);
  assert.deepEqual(doiChieu(c, m), { nhan: 5, mat: 0, doi: 0 }); assert.ok(c.nhan.every((x) => !x.late));
});

/** Máy chỉ chạy mô hình, không có nick nên không có vòng gia hạn quyền nào đánh thức hộ. Trả số giây từ lượt hỏi việc trúng 5xx tới lượt hỏi kế. */
async function hoiLaiSau5xx(loi5xx) {
  const c = await canh(); const m = await c.may(); await m.duyet();
  m.bat({}, { kiemSanSang: async () => ({ ready: true, models: ['m'], max_concurrency: 1, active: 0, timeout_ms: 45_000 }), xuLy: async () => ({}), huyHet() {} });
  await c.dh.troi(10_000); const truoc = c.mang.hoiViec; assert.ok(truoc >= 1, 'chưa hỏi việc');
  c.mang.loi5xx = loi5xx; for (let i = 0; i < 80 && c.mang.hoiViec === truoc; i++) await c.dh.troi(500);
  c.mang.loi5xx = null; const trung = c.mang.hoiViec; assert.ok(trung > truoc, 'chưa trúng 5xx');
  let giay = 0; while (c.mang.hoiViec === trung && giay < 120) { await c.dh.troi(1000); giay += 1; }
  return giay;
}

test('máy chủ đổi bản, proxy trả 502 kèm Retry-After 60: máy hỏi lại trong vài giây, không đứng im 60 giây', async () => {
  const giay = await hoiLaiSau5xx({}); assert.ok(giay <= 3, `${giay} giây`);
});

test('ĐỐI CHỨNG: Retry-After do chính API gửi kèm mã lỗi thì vẫn đợi đủ', async () => {
  const giay = await hoiLaiSau5xx({ status: 503, json: { error: 'TEMPORARILY_UNAVAILABLE' } }); assert.ok(giay >= 50, `${giay} giây`);
});

/** Máy chỉ chạy mô hình; trả số lượt chạy và trạng thái việc sau `cho` mili giây. nuot: lượt long-poll của tiến trình vừa tắt lấy mất việc. */
async function viecLlmSau({ nuot, chayMs, cho }) {
  const c = await canh(); const m = await c.may(); await m.duyet(); let chay = 0;
  const xep = () => c.kho.xepViecLlm({ tenantId: 1, deviceId: m.id, payload: { messages: [{ role: 'user', content: 'x' }] }, hetHan: c.dh.now() + 45_000, khoa: 'l1' });
  let viec; if (nuot) { viec = await xep(); assert.equal((await c.kho.layViecLlm({ deviceId: m.id, tenantId: 1, now: c.dh.now() })).viec.length, 1); }
  m.bat({}, { kiemSanSang: async () => ({ ready: true, models: ['m'], max_concurrency: 1, active: 0, timeout_ms: 45_000 }), huyHet() {},
    xuLy: async (v) => { chay += 1; await c.dh.cho(chayMs); return { job_id: v.command_id, status: 'DONE', response: { choices: [{ message: { role: 'assistant', content: 'ok' } }] }, latency_ms: chayMs }; } });
  await c.dh.troi(3000); viec ??= await xep(); await c.dh.troi(cho);
  return { chay, status: (await c.kho.docViecLlm(viec)).status };
}

test('việc llm.chat bị lượt long-poll của tiến trình vừa tắt nuốt mất thì tiến trình mới vẫn nhận và trả lời trong 10 giây', async () => {
  assert.deepEqual(await viecLlmSau({ nuot: true, chayMs: 2000, cho: 10_000 }), { chay: 1, status: 'DONE' });
});

test('mô hình chạy 20 giây: việc được giao lại nhiều lần nhưng máy chỉ chạy một lần', async () => {
  assert.deepEqual(await viecLlmSau({ nuot: false, chayMs: 20_000, cho: 30_000 }), { chay: 1, status: 'DONE' });
});

test('mất 40 % trả lời của máy chủ: gửi lại nhiều lần nhưng ứng dụng nhận đúng một lần, việc gửi đúng một lần', async () => {
  const c = await canh({ matTraLoi: 0.4 }); const m = await c.mayChay(); await c.dh.troi(PHUT);
  for (let i = 0; i < 60; i++) { await m.khachNhan(`b${i}`); if (i % 6 === 0) await c.xepViec(`v${i}`); await c.dh.troi(5000); }
  c.mang.matTraLoi = 0; await c.dh.troi(12 * PHUT);
  assert.deepEqual(doiChieu(c, m), { nhan: m.nt.nhan.length, mat: 0, doi: 0 });
  assert.ok(m.nt.nhan.length >= 50); assert.ok(c.tho() > m.nt.nhan.length, 'phải có lượt gửi lại thì bài này mới có nghĩa');
  assert.equal(new Set(m.nt.gui).size, m.nt.gui.length, 'gửi đôi'); assert.ok(m.nt.gui.length > 0);
});

test('mất mạng quá hạn thuê: ngừng gửi việc đã nhận, có mạng lại thì việc quá hạn không gửi', async () => {
  const c = await canh(); const m = await c.mayChay(); m.nt.tre = 20_000;
  for (let i = 0; i < 8; i++) await c.xepViec(`v${i}`, 5 * PHUT);
  await c.dh.troi(5000); c.dut(); await c.dh.troi(30 * PHUT); const luc = m.nt.gui.length;
  assert.ok(luc >= 1 && luc < 8, `${luc}`);
  c.noi(); await c.dh.troi(5 * PHUT); assert.equal(m.nt.gui.length, luc);
  assert.ok(m.nhatKy.some((x) => x.includes('mat-quyen')));
});

test('máy ngủ 10 phút: đồng hồ đơn điệu đứng yên nhưng quyền vẫn bị coi là hết', async () => {
  const c = await canh(); const m = await c.mayChay(); await c.dh.troi(1000);
  assert.equal(m.loi.trangThai().nick[0].coQuyen, true); c.dut(); c.dh.ngu(10 * PHUT);
  assert.equal(m.loi.trangThai().nick[0].coQuyen, false); await m.khachNhan('ngu'); c.noi(); await c.dh.troi(2 * PHUT);
  assert.equal(c.nhan.find((x) => x.ma === 'ngu').late, true);
});

test('UNKNOWN: mất kết nối giữa lúc gửi thì báo không rõ và không gửi lại; chắc chưa gửi thì báo FAILED', async () => {
  const c = await canh(); const m = await c.mayChay();
  m.nt.hong = 'mat-ket-noi'; const a = await c.xepViec('a'); await c.dh.troi(5000);
  m.nt.hong = 'chua-gui'; const b = await c.xepViec('b'); await c.dh.troi(5000); m.nt.hong = null; await c.dh.troi(15 * PHUT);
  assert.deepEqual([(await c.kho.docViec(a)).trangThai, (await c.kho.docViec(b)).trangThai, m.nt.gui], ['UNKNOWN', 'FAILED', ['a']]);
});

test('gửi quá 30 giây: báo UNKNOWN trước, gửi xong muộn thì echo gỡ thành SENT', async () => {
  const c = await canh(); const m = await c.mayChay(); m.nt.tre = 40_000; const a = await c.xepViec('cham');
  await c.dh.troi(33_000); assert.equal((await c.kho.docViec(a)).trangThai, 'UNKNOWN');
  await c.dh.troi(15_000); assert.deepEqual([(await c.kho.docViec(a)).trangThai, m.nt.gui.length], ['SENT', 1]);
});

test('máy khác lấy quyền lúc mất mạng: máy cũ đóng phiên, tin cũ thành late, không gửi việc; ack muộn gỡ bằng echo', async () => {
  const c = await canh(); const m = await c.mayChay('m1'); m.nt.tre = 10_000; const a = await c.xepViec('truoc'); await c.dh.troi(2000);
  c.mang.m1 = true; c.mang.cat.abort(); c.mang.cat = new AbortController(); await m.khachNhan('cu'); await c.dh.troi(3 * PHUT);
  const m2 = await c.mayChay('m2'); await c.dh.troi(2000); assert.equal(m2.loi.trangThai().nick[0].coQuyen, true);
  assert.equal((await c.kho.docViec(a)).trangThai, 'UNKNOWN');
  await c.xepViec('sau'); await c.dh.troi(5000); c.mang.m1 = false; await c.dh.troi(3 * PHUT);
  assert.equal(c.nhan.find((x) => x.ma === 'cu').late, true); assert.equal((await c.kho.docViec(a)).trangThai, 'SENT');
  assert.deepEqual([m.nt.gui, m2.nt.gui, m.nt.dong >= 1, m.loi.trangThai().nick[0].coQuyen], [['truoc'], ['sau'], true, false]);
});

test('chờ duyệt thì hỏi mỗi 3 giây; thu hồi máy thì đóng phiên, nằm yên, dữ liệu trên đĩa còn', async () => {
  const c = await canh(); const m = await c.may('m1'); m.bat(); await c.dh.troi(30_000); assert.equal(m.loi.trangThai().trangThai, 'DEVICE_PENDING');
  await m.duyet(); await c.dh.troi(5000); assert.equal(m.loi.trangThai().trangThai, 'SAN_SANG'); assert.equal(m.nt.mo, 1);
  c.dut(); await m.khachNhan('x'); await m.thuHoi(); c.noi(); await c.dh.troi(2 * PHUT);
  assert.equal(m.loi.trangThai().trangThai, 'DEVICE_REVOKED'); assert.equal(m.nt.dong, 1); assert.equal(m.so.dem().suKienCho, 1);
  const luc = c.tho(); await c.dh.troi(30 * PHUT); assert.equal(c.tho(), luc);
});

test('nick thêm trên web lúc máy đang chạy được nhận trong 10 giây; máy chưa có bộ nối thì hỏi thưa', async () => {
  const c = await canh(); const m = await c.mayChay(); const them = await c.kho.taoTaiKhoan({ tenantId: 1, channelId: 10, nenTang: 'THU' }); await c.kho.datBat({ tenantId: 1, accountId: them, bat: true, now: c.dh.now() });
  await c.dh.troi(12_000); assert.deepEqual([m.nt.mo, m.loi.trangThai().nick.filter((x) => x.coQuyen).length], [2, 2]);
  let nhip = 0; const goc = c.kho.ghiNhip; c.kho.ghiNhip = (x) => { nhip += 1; return goc(x); }; await c.dh.troi(60_000); assert.ok(nhip >= 5 && nhip <= 7, `${nhip} nhịp mỗi phút`);
  await m.tat(); nhip = 0; m.bat({}); await c.dh.troi(5 * PHUT); assert.ok(nhip >= 4 && nhip <= 7, `${nhip} nhịp trong 5 phút khi chưa có bộ nối`);
});

test('tắt nick trên web thì đóng phiên, bật lại thì mở', async () => {
  const c = await canh(); const m = await c.mayChay(); await c.kho.datBat({ tenantId: 1, accountId: c.nick, bat: false, now: c.dh.now() }); await c.dh.troi(70_000);
  assert.deepEqual([m.nt.mo, m.nt.dong], [1, 1]); await c.kho.datBat({ tenantId: 1, accountId: c.nick, bat: true, now: c.dh.now() }); await c.dh.troi(70_000); assert.equal(m.nt.mo, 2);
});

test('sổ đĩa: việc đang gửi dở lúc chết thành UNKNOWN; command_id tới lại không làm lại; ĐỐI CHỨNG bỏ dấu đang gửi thì làm lại', () => {
  const v = { command_id: 'cc_1', account_id: 'ca_1', lease_epoch: 1, type: 'message.send', payload: { text: 'x' }, expires_at: new Date(Date.now() + 1e6).toISOString() };
  const luot = (danhDau) => { const duong = duongMoi(); let so = moSo({ duong, biMat: BI_MAT }); so.nhanViec(v); if (danhDau) so.batDauGui('cc_1'); so.dong(); so = moSo({ duong, biMat: BI_MAT }); so.khoiPhuc(); const lai = so.nhanViec(v); const r = [lai, !!so.viecKe('ca_1'), so.chuaBao(9).map((x) => x.status)]; so.dong(); return r; };
  assert.deepEqual(luot(true), ['UNKNOWN', false, ['UNKNOWN']]); assert.deepEqual(luot(false), ['NHAN', true, []]);
});

test('sổ đĩa: sai khoá, thiếu khoá, hai tiến trình cùng thư mục đều bị từ chối; trên đĩa và nhật ký không có nội dung tin hay khoá riêng', async () => {
  const c = await canh(); const m = await c.mayChay(); c.dut(); await m.khachNhan('bimat'); await c.xepViec('x');
  assert.throws(() => moSo({ duong: m.duong, biMat: BI_MAT }), /DANG_CHAY/);
  const ten = m.duong.split(/[\\/]/).pop(); const tho = Buffer.concat(readdirSync(goc).filter((f) => f.startsWith(ten)).map((f) => { try { return readFileSync(join(goc, f)); } catch { return Buffer.alloc(0); } }));
  await m.tat(); m.so.dong(); const sau = readFileSync(m.duong);
  for (const b of [tho, sau]) { assert.equal(b.includes('noi-dung-bimat'), false); assert.equal(b.includes('PRIVATE KEY'), false); }
  assert.ok(sau.length > 0); assert.doesNotMatch(m.nhatKy.join('\n'), /noi-dung|PRIVATE/);
  assert.throws(() => moSo({ duong: m.duong, biMat: `${BI_MAT}x` }), /SAI_KHOA/); assert.throws(() => docBiMat(join(goc, 'khong-co')), /THIEU_KHOA/);
});

test('địa chỉ máy chủ: chỉ https, http chỉ khi cho phép và là địa chỉ nội bộ', () => {
  assert.equal(docMayChu('https://crm.example/'), 'https://crm.example');
  for (const [v, o] of [['http://crm.example'], ['http://127.0.0.1:1'], ['http://evil.example', { choHttp: true }], ['https://a.b/x'], ['https://u@a.b']]) assert.throws(() => docMayChu(v, o), /MAY_CHU/);
  assert.equal(docMayChu('http://127.0.0.1:1', { choHttp: true }), 'http://127.0.0.1:1');
});

test('tắt nóng tiến trình thật lúc đang ghi và đang gửi: không mất tin, không gửi đôi', { timeout: 120_000 }, async () => {
  const r = await chayGietNong({ vong: Number(process.env.NC_THU_VONG ?? 4) });
  assert.deepEqual([r.matTin, r.doiTin, r.guiDoi, r.baoSai], [0, 0, 0, 0], JSON.stringify(r)); assert.ok(r.daNhan > 50, JSON.stringify(r));
});

test('mã chạy trên máy khách chỉ import node: và hai tệp giao thức', () => {
  const nha = new URL('../../connector/', import.meta.url); const tep = ['chay.mjs', ...readdirSync(new URL('lib/', nha)).map((f) => `lib/${f}`)];
  for (const f of tep) for (const [, nguon] of readFileSync(new URL(f, nha), 'utf8').matchAll(/(?:from |import |import[(])'([^']+)'/g)) assert.ok(/^node:|^[.][/][a-z/-]+[.]mjs$|^(?:[.][.][/])+api[/]lib[/]connector[/](?:giao-thuc|khach)[.]mjs$/.test(nguon), `${f} import ${nguon}`);
  for (const f of ['giao-thuc.mjs', 'khach.mjs']) for (const [, nguon] of readFileSync(new URL(`./connector/${f}`, import.meta.url), 'utf8').matchAll(/(?:from |import |import[(])'([^']+)'/g)) assert.ok(nguon.startsWith('node:') || nguon === './giao-thuc.mjs', `${f} import ${nguon}`);
});
