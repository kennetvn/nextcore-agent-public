// Khoá mã hoá dữ liệu, giữ trong kho của hệ điều hành: DPAPI (Windows, gắn với tài khoản người dùng), Keychain (macOS).
// TEP chỉ dành cho lượt thử trên máy không có hai kho trên: khoá nằm trong tệp 0600.
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { WIN, MAC, ghiTep, goiHe, goiPs } from './chung.mjs';

export const khoMacDinh = () => (WIN ? 'DPAPI' : MAC ? 'KEYCHAIN' : null);
const dpapi = (viec, b64) => {
  const r = goiPs(`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadLine()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${viec}($b,$null,'CurrentUser'))`, { vao: `${b64}\n` });
  if (r.ma !== 0 || !r.ra.trim()) throw new Error(`KHO_KHOA: Windows không ${viec === 'Protect' ? 'khoá' : 'mở'} được khoá (mã ${r.ma})`);
  return r.ra.trim();
};

export function docKhoa(kho, p, ten) {
  if (kho === 'KEYCHAIN') { const r = goiHe('/usr/bin/security', ['find-generic-password', '-a', 'du-lieu', '-s', ten, '-w']); if (r.ma !== 0) throw new Error(`KHO_KHOA: Keychain không trả khoá (mã ${r.ma})`); return r.ra.trim(); }
  if (!existsSync(p.khoa)) throw new Error('KHO_KHOA: thiếu tệp khoá');
  const v = readFileSync(p.khoa, 'utf8').trim();
  return kho === 'DPAPI' ? Buffer.from(dpapi('Unprotect', v), 'base64').toString('utf8') : v;
}
export function coKhoa(kho, p, ten) { return kho === 'KEYCHAIN' ? goiHe('/usr/bin/security', ['find-generic-password', '-a', 'du-lieu', '-s', ten]).ma === 0 : existsSync(p.khoa); }

export function taoKhoa(kho, p, ten) {
  const v = randomBytes(48).toString('base64');
  if (kho === 'KEYCHAIN') goiHe('/usr/bin/security', ['-i'], { vao: `add-generic-password -U -a du-lieu -s "${ten}" -w "${v}" -T /usr/bin/security\n` }); // qua stdin để khoá không nằm trong danh sách tiến trình
  else ghiTep(p.khoa, kho === 'DPAPI' ? dpapi('Protect', Buffer.from(v).toString('base64')) : v);
  if (docKhoa(kho, p, ten) !== v) throw new Error('KHO_KHOA: ghi khoá xong đọc lại không khớp');
}
export function xoaKhoa(kho, p, ten) { if (kho === 'KEYCHAIN') goiHe('/usr/bin/security', ['delete-generic-password', '-a', 'du-lieu', '-s', ten]); else rmSync(p.khoa, { force: true }); }

/** Thư mục chỉ chủ máy đọc. Windows: bỏ quyền thừa kế, chỉ còn đúng tài khoản này. */
export function khoaThuMuc(d) {
  mkdirSync(d, { recursive: true, ...(WIN ? {} : { mode: 0o700 }) });
  if (!WIN) return chmodSync(d, 0o700);
  const r = goiHe('icacls.exe', [d, '/inheritance:r', '/grant:r', `*${maNguoiDung()}:(OI)(CI)F`, '/remove', '*S-1-5-18', '*S-1-5-32-544', '/q']);
  if (r.ma !== 0) throw new Error(`QUYEN: không đặt được quyền thư mục ${d} (mã ${r.ma})`);
}
export function maNguoiDung() {
  const m = /"(S-1-[\d-]+)"/.exec(goiHe('whoami.exe', ['/user', '/fo', 'csv', '/nh']).ra);
  if (!m) throw new Error('QUYEN: không đọc được mã tài khoản Windows');
  return m[1];
}
