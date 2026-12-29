// Chuẩn hoá email và số điện thoại của khách. Thuần, không import.
export function normalizeEmail(raw) {
  if (!raw) return null;
  const e = String(raw).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e.slice(0, 255) : null;
}
export function normalizePhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length < 8) return null;
  let n = digits;
  if (n.startsWith('84') && n.length >= 10) n = `0${n.slice(2)}`;
  return n.slice(0, 32);
}
