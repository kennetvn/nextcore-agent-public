import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { taoMayChu } from './connector/may-chu.mjs';
import { taoKhoBoNho } from './connector/kho-bo-nho.mjs';
import { kiemTuanThu } from './connector/kiem-tuan-thu.mjs';
import { docKhoaCongKhai, docMa, maNgoai, soPhienBan, taoKhoaMay } from './connector/giao-thuc.mjs';
import { taoMoiTruong } from './connector/moi-truong-thu.mjs';

for (const c of kiemTuanThu(() => taoMoiTruong({ kho: taoKhoBoNho() }))) test(`bộ nhớ · ${c.ten}`, c.chay);

test('mô-đun giao thức chỉ import thư viện chuẩn và tệp cùng thư mục', () => {
  const goc = new URL('./connector/', import.meta.url);
  for (const f of readdirSync(goc).filter((x) => x.endsWith('.mjs'))) {
    for (const [, tu] of readFileSync(new URL(f, goc), 'utf8').matchAll(/^import .* from '([^']+)'/gm)) assert.match(tu, /^(node:|\.\/[a-z-]+\.mjs$)/, `${f} import ${tu}`);
  }
});

test('khoá công khai, mã ngoài và phiên bản', () => {
  const k = taoKhoaMay().khoaCongKhai;
  assert.ok(docKhoaCongKhai(k));
  for (const v of [null, '', k.slice(1), `${k}=`, 'A'.repeat(44), k.replace(/=$/, '')]) assert.equal(docKhoaCongKhai(v), null);
  assert.equal(docMa('cd', maNgoai('cd', 12)), 12);
  for (const v of ['cd_0', 'cd_-1', 'ca_1', 'cd_1x', 'cd_', 12, null, `cd_${'9'.repeat(20)}`]) assert.equal(docMa('cd', v), null);
  assert.equal(soPhienBan('1.10.0', '1.9.9'), 1); assert.equal(soPhienBan('1.2.0-beta', '1.2.0'), -1); assert.equal(soPhienBan('1.2.0', '1.2.0'), 0);
});

test('kho lỗi trả 503 có Retry-After, không lộ chi tiết', async () => {
  const s = taoMayChu({ kho: { docMay: async () => { throw new Error('mật khẩu CSDL abc'); } }, biMatMa: 'x'.repeat(32) });
  const r = await s.xuLy({ method: 'GET', path: '/api/connector/v1/commands', ip: '1', headers: { 'x-nc-device': 'cd_1', 'x-nc-nonce': 'a'.repeat(20), 'x-nc-ts': new Date().toISOString(), 'x-nc-signature': 'x' } });
  assert.equal(r.status, 503); assert.ok(r.headers['retry-after']); assert.doesNotMatch(JSON.stringify(r.body), /abc/);
  assert.throws(() => taoMayChu({ kho: {}, biMatMa: 'ngan' }));
});
