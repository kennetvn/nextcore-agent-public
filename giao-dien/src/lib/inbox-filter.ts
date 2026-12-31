import type { ConvStatus } from './types';

export type InboxTab = 'all' | 'cho' | 'me' | 'unread' | 'nhac';
export type StatusFilter = 'CAN_LAM' | ConvStatus;
export interface InboxFilter {
  tab: InboxTab;
  status?: StatusFilter;
  loai?: 'nhom' | 'motmot';
  channelId?: number;
  tagId?: number;
}
export interface SavedFilter extends InboxFilter {
  ten: string;
  q?: string;
}

export const SAVED_MAX = 12;

export const STATUS_LABEL: Record<StatusFilter, string> = {
  CAN_LAM: 'Còn việc',
  OPEN: 'Đang mở',
  PENDING: 'Chờ khách trả lời',
  SNOOZED: 'Tạm ẩn',
  CLOSED: 'Đã đóng',
};
export const KIND_LABEL = { motmot: 'Chat riêng', nhom: 'Nhóm' } as const;

/** «Khách đang chờ» luôn là hội thoại đang mở, nên trạng thái không áp dụng ở đó. */
const statusOf = (f: InboxFilter) => (f.tab === 'cho' ? undefined : f.status);

export function filterParams(f: InboxFilter) {
  const status = statusOf(f);
  return {
    assigned: f.tab === 'me' || f.tab === 'nhac' ? f.tab : undefined,
    cho: f.tab === 'cho' ? ('1' as const) : undefined,
    unread: f.tab === 'unread' ? ('1' as const) : undefined,
    status: status === 'CAN_LAM' ? undefined : status,
    canXuLy: status === 'CAN_LAM' ? ('1' as const) : undefined,
    loai: f.loai,
    channelId: f.channelId,
    tagId: f.tagId,
  };
}

export const countFilters = (f: InboxFilter) => [statusOf(f), f.loai, f.channelId, f.tagId, f.tab === 'nhac'].filter(Boolean).length;

const keyOf = (f: InboxFilter, q = '') =>
  JSON.stringify([f.tab, statusOf(f) ?? '', f.loai ?? '', f.channelId ?? 0, f.tagId ?? 0, q.trim()]);
export const sameFilter = (saved: SavedFilter, f: InboxFilter, q: string) => keyOf(saved, saved.q) === keyOf(f, q);

const lower = (s: string) => s.trim().toLocaleLowerCase('vi');

/** Trả danh sách mới, hoặc câu báo lỗi. Trùng tên thì ghi đè bộ cũ. */
export function addSaved(list: SavedFilter[], next: SavedFilter): SavedFilter[] | string {
  const ten = next.ten.trim();
  if (!ten) return 'Đặt tên cho bộ lọc';
  const rest = list.filter((f) => lower(f.ten) !== lower(ten));
  if (rest.length >= SAVED_MAX) return `Lưu được tối đa ${SAVED_MAX} bộ lọc, hãy xoá bớt một bộ`;
  return [...rest, { ...next, ten }];
}
