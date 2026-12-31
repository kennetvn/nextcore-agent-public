// Tệp tĩnh: giao diện quản trị đã dựng và trang thử web chat. Đọc hết vào bộ nhớ lúc khởi động nên không có đường dẫn nào chạm đĩa.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join, posix } from 'node:path';

const LOAI = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const CHUA_DUNG = '<!doctype html><html lang="vi"><meta charset="utf-8"><title>Chưa dựng giao diện</title><p>Chưa có giao diện. Chạy <code>npm ci</code> rồi <code>npm run build</code> trong thư mục <code>giao-dien</code> và khởi động lại máy chủ. Trang thử web chat ở <a href="/thu">/thu</a>.</p></html>';

function docThuMuc(goc, tien = '') {
  return readdirSync(join(goc, tien), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? docThuMuc(goc, posix.join(tien, e.name)) : [posix.join(tien, e.name)]));
}

/** Trả hàm (đường dẫn) → { than, dau } hoặc null. Đường dẫn của một màn trong giao diện trả về index.html. */
export function docTrang(giaoDien = join(import.meta.dirname, '../giao-dien/dist')) {
  const tep = new Map(); const them = (duong, than, ten) => tep.set(duong, { than, dau: { 'content-type': LOAI[extname(ten)] ?? 'application/octet-stream', 'content-security-policy': CSP, ...(duong.startsWith('/assets/') ? { 'cache-control': 'public, max-age=31536000, immutable' } : {}) } });
  for (const f of existsSync(giaoDien) ? docThuMuc(giaoDien) : []) them(`/${f}`, readFileSync(join(giaoDien, f)), f);
  if (!tep.has('/index.html')) them('/index.html', CHUA_DUNG, 'index.html');
  for (const [duong, f] of [['/thu', 'index.html'], ['/thu.js', 'thu.js']]) them(duong, readFileSync(join(import.meta.dirname, 'trang', f)), f);
  return (duong) => tep.get(duong) ?? (/^\/(?:[a-z-]+\/?)?$/.test(duong) ? tep.get('/index.html') : null);
}
