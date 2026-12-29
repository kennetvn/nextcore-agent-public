// Tệp cố định ở gốc bản cài, chỉ bộ cài mới thay được. Chọn bản đang dùng rồi chạy giám sát (không tham số) hoặc một lệnh (lenh …) của bản đó.
// Giám sát của bản mới hỏng ngay khi nạp, hoặc chết ba lần liền trước khi ổn định, thì dùng giám sát của bản trước.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const goc = import.meta.dirname; const { ban, truoc } = JSON.parse(readFileSync(join(goc, 'hien-tai.json'), 'utf8'));
const nap = (b, tep) => import(pathToFileURL(join(goc, 'ban', b, 'connector', 'may-khach', tep)).href);

if (process.argv[2] === 'lenh') {
  const { lenh } = await nap(ban, 'lenh.mjs').catch((e) => { if (truoc) return nap(truoc, 'lenh.mjs'); throw e; });
  process.exitCode = await lenh(process.argv.slice(3), { goc });
} else {
  process.umask(0o077);
  const demTep = join(goc, 'du-lieu', 'lan-mo'); let dem = 0; try { dem = Number(readFileSync(demTep, 'utf8')) || 0; } catch { /* lần đầu */ }
  try { writeFileSync(demTep, String(dem + 1)); } catch { /* đĩa đầy: vẫn chạy */ }
  let ma = 1;
  for (const b of (dem >= 3 && truoc ? [truoc, ban] : [ban, truoc]).filter(Boolean)) {
    try { const { giamSat } = await nap(b, 'giam-sat.mjs'); ma = (await giamSat({ goc })) === 'TIN_HIEU' ? 1 : 0; break; } catch (e) { try { appendFileSync(join(goc, 'du-lieu', 'nhat-ky.log'), `${JSON.stringify({ luc: new Date().toISOString(), muc: 'loi', viec: 'khoi-dong', ban: b, loi: String(e.message).slice(0, 300) })}\n`); } catch { /* không ghi được nhật ký */ } }
  }
  process.exit(ma);
}
