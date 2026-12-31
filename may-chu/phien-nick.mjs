// Phiên đăng nhập và mã QR của nick chạy qua Connector. Mã QR là chìa khoá đăng nhập: chỉ giữ khi đang chờ quét.
import { maNgoai } from '../api/lib/connector/giao-thuc.mjs';

const PHIEN = { ONLINE: 'TRUC_TUYEN', CONNECTING: 'DANG_NOI', OFFLINE: 'MAT_KET_NOI', NEED_LOGIN: 'CAN_DANG_NHAP', LOGGED_OUT: 'CHUA_DANG_NHAP', SUSPECTED_BAN: 'NGHI_KHOA', CHALLENGE: 'NGHI_XAC_MINH' };
const QR = { PREPARING: 'DANG_TAO', GENERATED: 'CHO_QUET', SCANNED: 'DA_QUET', EXPIRED: 'HET_HAN', DECLINED: 'TU_CHOI', FAILED: 'LOI' };
const QR_CHO_MS = 60_000; const QR_SONG_MS = 180_000;
const RE_ANH = /^data:image\/png;base64,[A-Za-z0-9+/]{16,120000}={0,2}$/;
const chu = (v, max) => (typeof v === 'string' && v.trim() ? Array.from(v.replace(/\p{Cc}/gu, ' ').trim()).slice(0, max).join('') : null);

export function docPhien(d, luc) {
  return Object.hasOwn(PHIEN, d?.status ?? '') ? { ma: d.status, lyDo: chu(d.reason, 300), luc, tu: Number.isSafeInteger(d.since) && d.since > 0 ? d.since : null, uid: typeof d.uid === 'string' && /^\d{5,25}$/.test(d.uid) ? d.uid : null, ten: chu(d.name, 190) } : null;
}
export function docQr(d, luc) {
  if (!Object.hasOwn(QR, d?.state ?? '')) return null;
  const anh = d.state === 'GENERATED' && typeof d.image === 'string' && RE_ANH.test(d.image) ? d.image : null; const het = Date.parse(d.expires_at ?? '');
  const lyDo = d.state !== 'FAILED' ? null : d.reason === 'WRONG_ACCOUNT' ? 'Mã vừa quét là của tài khoản khác. Quét lại bằng đúng tài khoản, hoặc thêm nick mới' : 'Chưa đăng nhập được. Tạo mã mới rồi thử lại';
  return { ma: d.state, luc, anh, hetHan: anh ? Math.min(Number.isFinite(het) ? het : Infinity, luc + QR_SONG_MS) : null, nguoiQuet: chu(d.name, 190), lyDo };
}

/** Một nick như giao diện đọc. Máy tắt thì trạng thái cuối cùng nó báo không còn đúng nữa. */
export function nickChoWeb(t, now) {
  const coMay = t.bat && t.deviceId != null && t.hetHan > now; const p = t.phien ?? { ma: 'LOGGED_OUT' }; let phien = { trangThai: PHIEN[p.ma], lyDo: p.lyDo ?? null, luc: p.luc ?? null, tu: p.tu ?? null };
  if (!t.bat) phien = { ...phien, trangThai: p.ma === 'LOGGED_OUT' ? 'CHUA_DANG_NHAP' : 'MAT_KET_NOI', lyDo: 'Nick đang tắt' };
  else if (!coMay && ['ONLINE', 'CONNECTING', 'OFFLINE'].includes(p.ma)) phien = { ...phien, trangThai: 'MAT_KET_NOI', lyDo: 'Máy chạy nick đang tắt hoặc mất mạng' };
  const q = t.qr; let qr = null;
  if (q) {
    const cu = q.ma === 'PREPARING' ? now - q.luc > QR_CHO_MS : q.ma === 'GENERATED' ? !q.anh || q.hetHan <= now : now - q.luc > QR_SONG_MS;
    if (!cu) qr = { trangThai: QR[q.ma], anh: q.anh ?? null, nguoiQuet: q.nguoiQuet ?? null, lyDo: q.lyDo ?? null, luc: q.luc };
    else if (now - q.luc < 2 * QR_SONG_MS && ['PREPARING', 'GENERATED', 'SCANNED'].includes(q.ma)) qr = { trangThai: 'HET_HAN', anh: null, nguoiQuet: null, lyDo: null, luc: q.luc };
  }
  return { id: maNgoai('ca', t.id), kenhId: t.id, nenTang: t.nenTang, ten: t.ten ?? p.ten ?? null, bat: t.bat, mayDangChay: coMay ? maNgoai('cd', t.deviceId) : null, phien, qr };
}
