// Đường dẫn và tệp dùng chung của bản cài trên máy người dùng.
//   <gốc>/node(.exe) · khoi-dong.mjs · nc-connector(.cmd) · khoa-cap-nhat.pem · cau-hinh.json · hien-tai.json · ban/<số bản>/ · du-lieu/
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const WIN = process.platform === 'win32'; export const MAC = process.platform === 'darwin';
export const TEN_MAC_DINH = 'NextCore Connector';
export const CO_NODE = ['--disable-warning=ExperimentalWarning', '--use-system-ca'];
/** Biến môi trường được phép lưu trong cấu hình; chỉ dùng khi thử. */
export const BIEN_THU = ['NC_BO_NOI_GIA', 'NC_CHO_HTTP', 'NC_NHIP_CAP_NHAT_MS'];

export const gocMacDinh = (ten) => join(WIN ? process.env.LOCALAPPDATA : join(homedir(), 'Library', 'Application Support'), ten);
export function duong(goc) {
  const d = join(goc, 'du-lieu');
  return {
    goc, duLieu: d, ban: (b) => join(goc, 'ban', b), node: join(goc, WIN ? 'node.exe' : 'node'), khoiDong: join(goc, 'khoi-dong.mjs'), lenh: join(goc, WIN ? 'nc-connector.cmd' : 'nc-connector'),
    cauHinh: join(goc, 'cau-hinh.json'), hienTai: join(goc, 'hien-tai.json'), khoaCong: join(goc, 'khoa-cap-nhat.pem'),
    khoa: join(d, 'khoa'), trangThai: join(d, 'trang-thai.json'), khoaChay: join(d, 'dang-chay.db'), lanMo: join(d, 'lan-mo'), nhatKy: join(d, 'nhat-ky.log'),
    tamDung: join(d, 'tam-dung'), napLai: join(d, 'nap-lai'), choCapNhat: join(d, 'cho-cap-nhat.ncgoi'), ketQua: join(d, 'cap-nhat.json'),
  };
}

/** Windows từ chối đổi tên khi tệp đích đang có người đọc (lệnh khác, phần mềm diệt virus). Tệp được nhả sau vài mili giây nên thử lại, quá hạn mới báo lỗi. */
export function benBi(viec, hanMs = 2000) {
  for (const het = Date.now() + hanMs; ;) {
    try { return viec(); } catch (e) { if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || Date.now() >= het) throw e; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
}

export const docJson = (f, macDinh = null) => { try { return JSON.parse(benBi(() => readFileSync(f, 'utf8'))); } catch (e) { if (e.code === 'ENOENT' || e instanceof SyntaxError) return macDinh; throw e; } };
/** Ghi xuống đĩa rồi đổi tên: mất điện giữa chừng thì còn nguyên tệp cũ. */
export function ghiTep(f, nd) {
  const fd = openSync(`${f}.moi`, 'w', 0o600);
  try { writeSync(fd, nd); fsyncSync(fd); } finally { closeSync(fd); }
  benBi(() => renameSync(`${f}.moi`, f));
}
export const ghiJson = (f, v) => ghiTep(f, JSON.stringify(v, null, 1));

/** Một thư mục dữ liệu chỉ có một tiến trình giám sát. Hệ điều hành tự nhả khoá khi tiến trình chết. Trả hàm nhả, hoặc null khi đã có người giữ. */
export function giuKhoa(f) {
  const db = new DatabaseSync(f, { timeout: 0 });
  try { db.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS x (a); COMMIT; BEGIN EXCLUSIVE;'); } catch (e) { db.close(); if (/locked|busy/i.test(e.message)) return null; throw e; }
  return () => db.close();
}

/** Gọi chương trình của hệ điều hành bằng đường dẫn đầy đủ, không mở cửa sổ. */
export function goiHe(ten, thamSo, { vao = '', env = {} } = {}) {
  const f = WIN ? join(process.env.SystemRoot, 'System32', ten) : ten;
  const r = spawnSync(f, thamSo, { encoding: 'utf8', input: vao, windowsHide: true, timeout: 60_000, env: { ...process.env, ...env } });
  return { ma: r.status ?? -1, ra: r.stdout ?? '', loi: `${r.stderr ?? ''}${r.error?.code ?? ''}`.trim() };
}
/** Đường dẫn đưa vào bằng biến môi trường: stdin của PowerShell làm hỏng chữ có dấu. */
export const goiPs = (lenh, them) => goiHe('WindowsPowerShell\\v1.0\\powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', lenh], them);
export const cho = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
