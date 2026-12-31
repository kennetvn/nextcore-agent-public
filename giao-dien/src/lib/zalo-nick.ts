import type { KetNoiNick, TroLyNhomKenh, ZaloQrRes } from './types';

/** «22:19 ngày 8/12» theo giờ Việt Nam; cùng ngày chỉ hiện giờ. */
export function fmtLuc(ms: number | null, bayGio = Date.now()): string {
  if (!ms) return '';
  const d = new Date(ms + 7 * 3600_000);
  const n = new Date(bayGio + 7 * 3600_000);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return d.toISOString().slice(0, 10) === n.toISOString().slice(0, 10) ? `${hh}:${mm}` : `${hh}:${mm} ngày ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}

/** CSDL trả giờ UTC không có chữ Z. */
export function docGioDb(v: string | null | undefined): number | null {
  if (!v) return null;
  const ms = Date.parse(/[zZ]$/.test(v) ? v : `${v.replace(' ', 'T')}Z`);
  return Number.isFinite(ms) ? ms : null;
}

export type NickNhan = { mau: 'ok' | 'bad' | 'wait' | 'skip'; chu: string; canQuet: boolean };

export function nhanNick(n: KetNoiNick): NickNhan {
  if (n.status === 'BANNED') return { mau: 'bad', chu: 'Zalo đã khoá', canQuet: false };
  if (n.status === 'ONLINE') return n.matNhip ? { mau: 'wait', chu: 'Chưa thấy tín hiệu', canQuet: true } : { mau: 'ok', chu: 'Đang chạy', canQuet: false };
  if (n.chuaQuet) return { mau: 'skip', chu: 'Chưa đăng nhập', canQuet: true };
  return { mau: 'bad', chu: 'Cần đăng nhập lại', canQuet: true };
}

export function moTaNick(n: KetNoiNick, bayGio = Date.now()): string {
  if (n.status === 'ONLINE' && !n.matNhip) return n.soNhom ? `${n.soNhom} nhóm, ${n.soNhomBat} nhóm đổ tin về hộp thư` : 'Chưa có nhóm nào';
  const luc = fmtLuc(docGioDb(n.lastSeenAt), bayGio);
  return luc ? `Lần cuối hoạt động ${luc}` : 'Chưa từng hoạt động';
}

const GAN_DAY_MS = 60 * 86_400_000;
/** Nick đang chạy và nick mới ngắt hiện sẵn; nick bỏ lâu nằm trong phần xem thêm. */
export function chiaNick(ds: KetNoiNick[], bayGio = Date.now()): { chinh: KetNoiNick[]; cu: KetNoiNick[] } {
  const moi = (n: KetNoiNick) => n.status === 'ONLINE' || n.status === 'PENDING_QR' || bayGio - (docGioDb(n.lastSeenAt) ?? 0) < GAN_DAY_MS;
  const chinh = ds.filter(moi);
  return { chinh: [...chinh].sort((a, b) => Number(b.status === 'ONLINE') - Number(a.status === 'ONLINE') || a.id - b.id), cu: ds.filter((n) => !moi(n)) };
}

export type BuocQr = 'lay' | 'cho' | 'quet' | 'het' | 'xong' | 'loi';
/** Worker nhận yêu cầu trong vài giây; quá mốc này mà chưa có mã thì cho lấy lại. */
export const QUA_HAN_LAY_MA_MS = 45_000;

export function buocQr(r: ZaloQrRes | null, daCho = 0): BuocQr {
  if (r?.accountStatus === 'ONLINE') return 'xong';
  const st = r?.qr.state ?? null;
  // Quét xong thì máy chủ xoá hạn mã nên hetHan = true, lúc đó vẫn đang chờ xác nhận.
  if (st === 'SCANNED' || st === 'SUCCESS') return 'quet';
  if (st === 'EXPIRED' || st === 'DECLINED' || (r?.qr.hetHan && st)) return 'het';
  if (r?.qr.image) return 'cho';
  return daCho > QUA_HAN_LAY_MA_MS ? 'loi' : 'lay';
}

export const fmtConLai = (giay: number) => `${Math.floor(Math.max(0, giay) / 60)}:${String(Math.max(0, Math.floor(giay)) % 60).padStart(2, '0')}`;

/** Các nhóm đã gán, kèm nick và tên người được trả lời. */
export function nhomDaGan(kenh: TroLyNhomKenh[]) {
  return kenh.flatMap((k) =>
    k.nhom.filter((n) => n.vai).map((n) => ({ ...n, kenhId: k.id, kenhTen: k.ten, nguoiTen: k.nguoi.find((p) => p.id === n.nguoi)?.ten ?? null })),
  );
}
