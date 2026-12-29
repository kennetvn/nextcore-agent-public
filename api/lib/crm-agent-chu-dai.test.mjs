// Chữ khách và chữ bên ngoài dài tới 64 KB không được làm đứng tiến trình: mọi mẫu trên đường trả lời chạy theo độ dài, không theo bình phương.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docGia, docPhanTram, docSoTien, huaHoiLai, soTienBia } from './agent/chan-bia.mjs';
import { hoiGia, soatGia } from './agent/san-pham.mjs';
import { chuKhongNguon } from './agent/rao-noi-dung.mjs';
import { boDauTrich, traLoiChung } from './agent/vai-chung.mjs';
import { boTrichSai } from './tri-thuc.mjs';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { goiCongCu, khachDaGo } from './agent/cong-cu-http.mjs';

const DAI = 64 * 1024;
const lap = (s) => s.repeat(Math.ceil(DAI / s.length)).slice(0, DAI);
const CHU = {
  'chữ số': lap('1'), 'chữ cái': lap('a'), 'hỗn hợp a1': lap('a1'), 'hỗn hợp khối': lap('a'.repeat(50) + '1'.repeat(50)), 'nhóm nghìn': lap('.111').slice(1), 'nhóm bốn số': lap('1111,'),
  'số rồi dấu cách': `1${lap(' ')}x`, 'dấu cách': `a${lap(' ')}b`, 'gạch nối': lap('a-'), 'triệu': lap('1tr'), 'co': lap('co '), 'dấu chấm than': `https://x.vn/${lap('!')}x`, 'base64': lap('QWxhZGRpbjpvcGVuIHNlc2FtZQ9x'),
};
/** Lần nhanh nhất trong ba lần: máy chạy test đang bận không làm đỏ oan. */
async function nhanhHon(tran, ten, f) {
  let it = Infinity; for (let i = 0; i < 3 && it >= tran; i++) { const t = performance.now(); await f(); it = Math.min(it, performance.now() - t); }
  assert.ok(it < tran, `${ten}: ${it.toFixed(0)} ms, trần ${tran} ms`);
}

for (const [ten, ham] of Object.entries({ docSoTien, docGia, docPhanTram })) {
  test(`${ten}: 64 KB chữ số, chữ cái và hỗn hợp đều dưới 50 ms`, async () => { for (const [k, s] of Object.entries(CHU)) await nhanhHon(50, k, () => ham(s)); });
}

const mon = { id: 1, ten: 'Cà phê sữa', gia: 25000, donVi: 'ly', conHang: true, trangThai: 'BAN' };
const HAM = {
  soTienBia: (s) => soTienBia(s, [25000]), huaHoiLai, hoiGia, boDauTrich, boTrichSai: (s) => boTrichSai(s, [1]),
  chuKhongNguon: (s) => chuKhongNguon(s, { taiLieu: [s], khach: [s] }),
  'soatGia, chữ ở câu trả lời': (s) => soatGia(s, [{ n: 1, sp: mon }]), 'soatGia, chữ ở đoạn trích': (s) => soatGia('Giá 25.000đ [1].', [{ n: 1, noiDung: s }]),
};
for (const [ten, ham] of Object.entries(HAM)) test(`${ten}: chữ 64 KB dưới 500 ms`, async () => { for (const [k, s] of Object.entries(CHU)) await nhanhHon(500, k, () => ham(s)); });

test('công cụ HTTP: phản hồi gần 64 KB và tin khách 64 KB dưới 500 ms', async () => {
  const cc = { diaChi: 'https://api.shop.vn/a', mien: 'api.shop.vn', thamSo: [], kieuKhoa: 'KHONG', choSdt: false };
  for (const [k, s] of [...Object.entries(CHU), ['tên miền', lap('a.')], ['tên miền có gạch', lap('a.vn/')], ['điện thoại', lap('09 ')], ['ngoặc nhọn', lap('<')], ['http', lap('http://')], ['mảng số', null]]) {
    const than = s ? JSON.stringify(s.slice(0, 60_000)) : JSON.stringify(Array.from({ length: 9000 }, (_, i) => 100000 + i));
    const req = (_u, _o, cb) => Object.assign(new EventEmitter(), { end() { cb(Object.assign(Readable.from([Buffer.from(than)]), { statusCode: 200, headers: { 'content-type': 'application/json' } })); }, destroy() {} });
    await nhanhHon(500, k, async () => assert.equal((await goiCongCu(cc, {}, { req })).ok, true)); if (s) await nhanhHon(500, `${k}, xác minh`, () => khachDaGo([s], '0912345678'));
  }
});

test('cả lượt trả lời: tin khách 64 KB dưới 500 ms, có và không có bảng sản phẩm', async () => {
  const luot = (s, sanPham) => traLoiChung({
    lichSu: [{ role: 'user', content: s }], vai: {}, loiDan: { ten: 'X', tenKenh: 'web' }, ma: 'zzzzzz', tim: async () => ({ ketQua: [] }), hanhDong: {}, sanPham,
    goiMoHinh: async () => ({ text: 'Mình chưa có thông tin về việc này.', buoc: ['x'], congCu: [] }),
  });
  for (const [k, s] of Object.entries(CHU)) for (const b of [null, [mon]]) await nhanhHon(500, `${k}${b ? ', có bảng' : ''}`, () => luot(s, b));
});

test('mô hình dẫn lặp hàng trăm số đoạn ⇒ soatGia không liệt kê tổng theo lập phương, tổng ba món vẫn được nhận', async () => {
  const bang = Array.from({ length: 24 }, (_, i) => ({ n: i + 1, sp: { ...mon, id: i + 1, ten: `Món ${i + 1}`, gia: 10_000 + i * 1000 } }));
  await nhanhHon(500, '[1] lặp 300 lần', () => soatGia(`${'[1] '.repeat(300)}x`, bang, { khachNoi: ['2 3 4 5 6 7 ly'] }));
  await nhanhHon(500, '24 dòng, mỗi dòng 12 lần', () => soatGia(`Tổng 1đ [${Array.from({ length: 288 }, (_, i) => (i % 24) + 1).join(',')}]`, bang, { khachNoi: ['2 3 4 5 6 7 ly'] }));
  assert.deepEqual(soatGia('Tổng 33.000đ [1, 2, 3].', bang), []); assert.deepEqual(soatGia('Tổng 30.000đ [1, 1, 1].', bang), []); assert.deepEqual(soatGia('Tổng 34.500đ [1, 2, 3].', bang), ['34.500đ']);
});

test('đọc tiền giữ nguyên kết quả; dãy số quá 15 chữ số vẫn bị coi là số lạ', () => {
  for (const [s, mong] of [['25k', [25000]], ['1tr2', [1200000]], ['1 triệu 200 nghìn', [1200000]], ['25.000/ly', [25000]], ['500đ', [500]], ['1,5 triệu', [1500000]], ['2 triệu rưỡi', [2500000]], ['1.250.000đ', [1250000]], ['350ml', []], ['ngày 12/12/2026 10h30', []], ['0912345678', []], ['1.200.300.400.500đ', [1200300400500]]]) assert.deepEqual(docGia(s), mong, s);
  for (const [s, mong] of [['25k', [25000]], ['1.250.000', [1250000]], ['combo-25000 giá 60000', [60000]], ['1,5tr', [1500000]], ['100000 nghìn', [100000000]], ['ab-1-200000 c', []]]) assert.deepEqual(docSoTien(s), mong, s);
  assert.equal(soTienBia(`giá ${'9'.repeat(40)}đ`, [25000]).length, 1); assert.equal(docGia(`${'9'.repeat(40)}đ`).length, 1);
  assert.equal(hoiGia('co ban nay khong'), true); assert.equal(hoiGia('khong co'), false); assert.equal(hoiGia('co, co, co'), false);
});
