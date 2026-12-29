// Bộ quét phải đỏ khi có khoá giả và xanh khi không có. Khoá giả ghép lúc chạy để chính tệp này không bị quét trúng.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { docCay, quet } from './quet-ro-ri.mjs';

const L = (n, c = 'aB3dE6gH9k') => c.repeat(9).slice(0, n);
const CAY = {
  'khoá riêng PEM': `-----BEGIN ${'PRIVATE'} KEY-----`, 'token GitHub': `ghp_${L(36)}`, 'khoá AWS': `AKIA${L(16, 'ABCDEFGH23')}`, 'khoá Google': `AIza${L(35)}`, 'khoá mô hình': `sk-${L(40)}`, 'khoá thanh toán': `sk_${'live'}_${L(24)}`,
  'token Slack': `xoxb-${L(20)}`, 'token npm': `npm_${L(36)}`, 'token Telegram': `1234567890:AA${L(33)}`, JWT: `eyJ${L(20)}.eyJ${L(20)}.${L(20)}`, 'chuỗi kết nối có mật khẩu': `mysql://${'app'}:${'matkhau1'}@db/x`,
  'mật khẩu viết thẳng': `pass${'word'} = "${'hoa-mai-2026'}"`, 'đường dẫn cá nhân': `/home/${'lan'}/du-an`, email: `lan@${'congty'}.vn`, 'địa chỉ IP công khai': ['8', '8', '4', '4'].join('.'), 'chuỗi ngẫu nhiên giống khoá': `k = "${'q7Zp2LxV9mRt4KcW8nYb'}${'E5sHd3JgF6uA1oTi'}"`,
};
test('mỗi loại rò rỉ cấy vào đều bị bắt, không in nguyên giá trị', () => {
  for (const [luat, chu] of Object.entries(CAY)) {
    const kq = quet([{ tep: 'a.mjs', chu: `dòng sạch\n${chu}\n` }]); assert.ok(kq.some((x) => x.luat === luat && x.dong === 2), `${luat}: ${JSON.stringify(kq)}`);
    if (chu.length > 20) assert.ok(kq.every((x) => !x.che.includes(chu)));
  }
});
test('mã băm trong package-lock.json không phải khoá; cùng dòng đó ở tệp khác, hoặc khoá ở dòng khác của package-lock.json, vẫn bị bắt', () => {
  const d = `  "integrity": "sha512-${L(86, 'q7Zp2LxV9mRt4KcW8nYb' + 'E5sHd3JgF6uA1oTi')}==",`; const k = CAY['chuỗi ngẫu nhiên giống khoá'];
  assert.deepEqual(quet([{ tep: 'x/package-lock.json', chu: d }]), []); assert.equal(quet([{ tep: 'x/a.json', chu: d }]).length, 1); assert.equal(quet([{ tep: 'package-lock.json', chu: `${d}\n${k}` }]).length, 1);
});
test('giá trị thử không bị báo oan; chữ cấm thêm và tên tệp cũng được quét', () => {
  assert.deepEqual(quet([{ tep: 'a.mjs', chu: `127.0.0.1 192.0.2.9 a@shop.example https://u:\${x}@y ${'0'.repeat(64)}\npassword = process.env.X\n${CAY.email} // quet-ro-ri: bo-qua` }]), []);
  assert.deepEqual(quet([{ tep: 'kho/bi-an.md', chu: 'Dự án BÍ ẨN\nkhác' }], { cam: [{ ten: 'x', mau: 'bí ẩn' }, { ten: 'y', mau: /bi-an/ }] }).map((x) => [x.dong, x.luat]), [[0, 'y trong tên tệp'], [1, 'x']]);
});
test('cây mã này sạch', () => { const cay = docCay(resolve(import.meta.dirname, '..')); assert.ok(cay.length > 50); assert.deepEqual(quet(cay), []); });
