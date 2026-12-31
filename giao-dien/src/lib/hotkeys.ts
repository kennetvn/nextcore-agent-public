export type HotkeyAction =
  | 'search'
  | 'next'
  | 'prev'
  | 'reply'
  | 'note'
  | 'close'
  | 'take'
  | 'snooze'
  | 'tag'
  | 'remind'
  | 'filter'
  | 'select'
  | 'help';

export const HOTKEYS: readonly { key: string; action: HotkeyAction; label: string }[] = [
  { key: '/', action: 'search', label: 'Tìm hội thoại' },
  { key: 'j', action: 'next', label: 'Hội thoại kế tiếp' },
  { key: 'k', action: 'prev', label: 'Hội thoại phía trên' },
  { key: 'r', action: 'reply', label: 'Trả lời khách' },
  { key: 'n', action: 'note', label: 'Ghi chú nội bộ' },
  { key: 'a', action: 'take', label: 'Nhận hội thoại về mình' },
  { key: 'e', action: 'close', label: 'Đóng hoặc mở lại' },
  { key: 's', action: 'snooze', label: 'Tạm ẩn' },
  { key: 't', action: 'tag', label: 'Gắn thẻ' },
  { key: 'h', action: 'remind', label: 'Tạo nhắc hẹn' },
  { key: 'f', action: 'filter', label: 'Mở bộ lọc' },
  { key: 'x', action: 'select', label: 'Chọn hội thoại đang mở' },
  { key: '?', action: 'help', label: 'Xem bảng phím tắt' },
];

const BY_KEY = new Map(HOTKEYS.map((h) => [h.key, h.action]));

type Press = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing' | 'repeat' | 'defaultPrevented'>;

/** Phím một chữ chỉ chạy khi con trỏ không ở ô nhập và không có hộp nào mở. Ctrl+K luôn mở ô tìm. */
export function hotkeyAction(e: Press, at: { typing: boolean; blocked: boolean; enabled: boolean }): HotkeyAction | null {
  if (e.defaultPrevented || e.isComposing || at.blocked) return null;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') return 'search';
  if (e.ctrlKey || e.metaKey || e.altKey || at.typing || !at.enabled) return null;
  const action = BY_KEY.get(e.key.toLowerCase()) ?? null;
  return e.repeat && action !== 'next' && action !== 'prev' ? null : action;
}

const FIELD = /^(INPUT|TEXTAREA|SELECT)$/;
export const isTyping = (el: Element | null) => el instanceof HTMLElement && (el.isContentEditable || FIELD.test(el.tagName));

const STORE = 'nc-agent-phim-tat';

export function hotkeysOn(): boolean {
  try {
    return localStorage.getItem(STORE) !== 'tat';
  } catch {
    return true;
  }
}

export function setHotkeysOn(on: boolean): void {
  try {
    localStorage.setItem(STORE, on ? 'bat' : 'tat');
  } catch {
    // Trình duyệt chặn lưu: lựa chọn chỉ giữ tới khi tải lại trang.
  }
}
