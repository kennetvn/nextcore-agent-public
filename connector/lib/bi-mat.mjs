// Mã hoá dữ liệu trên đĩa bằng khoá cấp từ ngoài (tệp secret). Thiếu khoá hoặc sai khoá thì không chạy.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

export function docBiMat(duong) {
  let v = '';
  try { v = readFileSync(duong === '-' ? 0 : duong, 'utf8').trim(); } catch (e) { throw new Error(`THIEU_KHOA: không đọc được ${duong} (${e.code})`); }
  if (v.length < 32) throw new Error(`THIEU_KHOA: ${duong} cần ít nhất 32 ký tự`);
  return v;
}

/** AES-256-GCM, mỗi lần đóng một iv ngẫu nhiên; `nhan` buộc bản mã vào đúng ô của nó. */
export function taoHop(biMat, muoi) {
  const khoa = Buffer.from(hkdfSync('sha256', biMat, muoi, 'nc-connector-v1', 32));
  return {
    dong(chu, nhan) {
      const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', khoa, iv); c.setAAD(Buffer.from(nhan));
      const than = Buffer.concat([c.update(chu, 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), than]);
    },
    mo(goi, nhan) {
      const b = Buffer.from(goi); const d = createDecipheriv('aes-256-gcm', khoa, b.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(Buffer.from(nhan)); d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    },
  };
}
