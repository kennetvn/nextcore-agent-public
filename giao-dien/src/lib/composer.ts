import type { CannedItem, MessageAttachment } from './types';

/** Tệp chờ gửi. `uploaded` có sau khi tải lên, để gửi lại không phải tải lần nữa. */
export type PendingFile = { id: string; file: File; uploaded?: MessageAttachment };

export interface Quote {
  id: string;
  name: string;
  text: string;
}

export interface Draft {
  text: string;
  mode: 'reply' | 'note';
  files: PendingFile[];
  /** Tin của khách đang được trả lời trích dẫn. */
  quote?: Quote;
  /** Máy chủ bỏ qua lần gửi trùng mã, nên sửa nội dung là phải đổi mã. */
  clientId: string;
}

export const makeClientId = () => `ag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const EMPTY: Draft = { text: '', mode: 'reply', files: [], clientId: '' };

/** Nháp theo từng hội thoại. Nằm ngoài component để sang màn khác rồi quay lại vẫn còn. */
export function createDrafts() {
  let all: Readonly<Record<number, Draft>> = {};
  const listeners = new Set<() => void>();
  const get = (id: number | null): Draft => (id === null ? EMPTY : all[id] ?? EMPTY);
  const edit = (id: number, patch: Partial<Draft>) => {
    all = { ...all, [id]: { ...get(id), clientId: makeClientId(), ...patch } };
    listeners.forEach((fn) => fn());
  };
  return {
    get,
    edit,
    /** Gửi xong: bỏ đúng phần đã gửi, giữ chữ và tệp người dùng thêm trong lúc chờ. */
    sent(id: number, was: Draft) {
      const now = get(id);
      const text = now.text.startsWith(was.text) ? now.text.slice(was.text.length).trimStart() : now.text;
      const gone = new Set(was.files.map((f) => f.id));
      const quote = was.mode === 'reply' && now.quote?.id === was.quote?.id ? undefined : now.quote;
      edit(id, { text, quote, files: now.files.filter((f) => !gone.has(f.id)) });
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

type Key = { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number };

/** Phím trong ô soạn. Đang ghép dấu thì phím thuộc về bộ gõ; Safari báo Enter chốt chữ bằng keyCode 229. */
export function composerKey(e: Key, listOpen: boolean): 'send' | 'pick' | 'up' | 'down' | 'close' | null {
  if (e.isComposing || e.keyCode === 229) return null;
  if (listOpen) {
    if (e.key === 'ArrowUp') return 'up';
    if (e.key === 'ArrowDown') return 'down';
    if (e.key === 'Escape') return 'close';
    if (e.key === 'Tab' && !e.shiftKey) return 'pick';
  }
  if (e.key !== 'Enter' || e.shiftKey) return null;
  return listOpen ? 'pick' : 'send';
}

const CANNED_SHOWN = 6;

export function matchCanned(draft: string, list: CannedItem[]): CannedItem[] {
  if (!draft.startsWith('/')) return [];
  const key = draft.slice(1).toLowerCase();
  return list
    .filter((c) => !key || c.shortcut.toLowerCase().includes(key) || c.title.toLowerCase().includes(key))
    .slice(0, CANNED_SHOWN);
}

/** «/» đứng một mình là phím mở mẫu, không phải lời nhắn cho khách. */
/** Chèn chuỗi vào đúng vị trí con trỏ trong ô soạn, trả về chữ mới và vị trí con trỏ mới. */
export function insertAtCursor(text: string, insert: string, start?: number | null, end?: number | null): { text: string; cursor: number } {
  const a = start == null || start < 0 ? text.length : Math.min(start, text.length);
  const b = end == null || end < a ? a : Math.min(end, text.length);
  return { text: `${text.slice(0, a)}${insert}${text.slice(b)}`, cursor: a + insert.length };
}

/** Rút tệp từ sự kiện dán (Ctrl+V). Ưu tiên clipboardData.items (chụp màn hình chỉ có ảnh không tên) rồi tới files. */
export function extractClipboardFiles(dt: Pick<DataTransfer, 'files' | 'items'> | null | undefined): File[] {
  if (!dt) return [];
  const files: File[] = [];
  if (dt.items) {
    for (const item of Array.from(dt.items)) {
      if (item.kind !== 'file') continue;
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  if (files.length) return files;
  return dt.files ? Array.from(dt.files) : [];
}

export const isSendable = (d: Draft) => {
  const text = d.text.trim();
  return d.mode === 'note' ? text !== '' : text !== '/' && (text !== '' || d.files.length > 0);
};

type Sent = { id: string; direction: string; text: string; deliveryStatus: string; isInternal: boolean };

/** Tin hỏng đã có tin sau cùng nội dung gửi được: thôi mời gửi lại, để khách không nhận hai lần. */
export function wasResent(msgs: readonly Sent[], failedId: string): boolean {
  const at = msgs.findIndex((m) => m.id === failedId);
  const text = msgs[at]?.text;
  return msgs.slice(at + 1).some((m) => m.direction === 'OUT' && !m.isInternal && m.text === text && m.deliveryStatus !== 'FAILED');
}
