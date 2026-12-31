import type { LuatThi } from './types';

/** Việc quyết định khách nhận được gì. Gắn thẻ luôn là việc kèm; gọi người là việc kèm khi luật có câu gửi khách. */
export function viecChinh(thi: readonly LuatThi[]): LuatThi | null {
  return thi.find((t) => t.loai !== 'GAN_THE' && t.loai !== 'GOI_NGUOI') ?? thi.find((t) => t.loai === 'GOI_NGUOI') ?? null;
}

/** Đổi việc chính, giữ việc kèm. Máy chủ chỉ nhận gọi người đi cùng câu cố định. */
export function doiViecChinh(thi: readonly LuatThi[], moi: LuatThi): LuatThi[] {
  const cu = viecChinh(thi);
  return [...thi.filter((t) => t !== cu && (t.loai === 'GAN_THE' || (t.loai === 'GOI_NGUOI' && moi.loai === 'CAU_CO_DINH'))), moi];
}

/** «gắn thẻ «Gấp», gọi nhân viên»; null khi luật không có việc kèm. */
export function chuViecKem(thi: readonly LuatThi[]): string | null {
  const chinh = viecChinh(thi);
  const chu = thi.flatMap((t) => (t === chinh ? [] : t.loai === 'GAN_THE' ? [`gắn thẻ «${t.ten}»`] : t.loai === 'GOI_NGUOI' ? ['gọi nhân viên'] : []));
  return chu.length ? chu.join(', ') : null;
}
