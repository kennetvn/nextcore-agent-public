import type { MessageItem } from './types';

export const REMINDER_MAX = 500;

// ── Xoá, thu hồi ──

export type DeleteWay = 'THU_HOI' | 'PHIA_TOI' | 'CA_NHOM' | 'AN';
export interface DeleteChoice {
  way: DeleteWay;
  label: string;
  hint: string;
  blocked?: string;
}

export const recallable = (m: MessageItem, channelType: string) =>
  channelType === 'ZALO_PERSONAL' && m.direction === 'OUT' && !m.isInternal && Boolean(m.coMaZalo) && !m.thuHoi;

const HIDE = 'Xoá khỏi giao diện CRM';

export function deleteChoices(msgs: MessageItem[], channelType: string): DeleteChoice[] {
  const [m] = msgs;
  if (!m) return [];
  if (msgs.length > 1) {
    return [{
      way: 'PHIA_TOI',
      label: `Xoá ${msgs.length} tin phía mình`,
      hint: 'Tin Zalo xoá được thì mất khỏi Zalo của nick này, tin khác chỉ ẩn khỏi CRM. Khách vẫn thấy tin.',
    }];
  }
  if (m.isInternal) return [{ way: 'AN', label: HIDE, hint: 'Không ai trong đội còn thấy ghi chú này.' }];
  if (m.direction === 'OUT') {
    return [
      {
        way: 'THU_HOI',
        label: 'Thu hồi',
        hint: 'Khách không còn thấy tin. Zalo chỉ cho thu hồi trong thời gian ngắn sau khi gửi.',
        blocked: recallable(m, channelType) ? undefined : 'Tin này không thu hồi được. Chỉ tin gửi bằng Zalo cá nhân mới thu hồi được.',
      },
      { way: 'AN', label: HIDE, hint: 'Khách vẫn thấy tin ở ứng dụng của họ.' },
    ];
  }
  const list: DeleteChoice[] = [
    m.xoaPhiaToi
      ? { way: 'PHIA_TOI', label: 'Xoá phía mình', hint: 'Tin mất khỏi CRM và khỏi Zalo của nick này. Người gửi vẫn thấy tin.' }
      : { way: 'AN', label: HIDE, hint: 'Kênh này không cho xoá tin ở ứng dụng, tin chỉ ẩn khỏi CRM.' },
  ];
  if (m.xoaCaNhom != null) {
    list.push({ way: 'CA_NHOM', label: 'Xoá cho cả nhóm', hint: 'Mọi người trong nhóm không còn thấy tin.', blocked: m.xoaCaNhom || undefined });
  }
  return list;
}

/** Tin nào gửi lệnh xoá sang Zalo, tin nào chỉ ẩn khỏi CRM. */
export function splitDelete(msgs: MessageItem[], way: DeleteWay): { zalo: string[]; hide: string[] } {
  const ids = (list: MessageItem[]) => list.map((m) => m.id);
  if (way === 'AN') return { zalo: [], hide: ids(msgs) };
  if (way === 'CA_NHOM') return { zalo: ids(msgs), hide: [] };
  const onZalo = (m: MessageItem) => Boolean(m.xoaPhiaToi) && !m.isInternal;
  return { zalo: ids(msgs.filter(onZalo)), hide: ids(msgs.filter((m) => !onZalo(m))) };
}

// ── Chép, chuyển tiếp ──

const links = (m: MessageItem) => (m.attachments ?? []).flatMap((a) => (a.url?.startsWith('https://') ? [a.url] : []));

export const forwardable = (m: MessageItem) => !m.isInternal && !m.thuHoi && (m.text.trim() !== '' || links(m).length > 0);

export const forwardText = (msgs: MessageItem[]) =>
  msgs
    .filter(forwardable)
    .map((m) => [m.text.trim(), ...links(m)].filter(Boolean).join('\n'))
    .join('\n\n');

export const copyText = (msgs: MessageItem[], nameOf: (m: MessageItem) => string, timeOf: (iso: string | null) => string) =>
  msgs.map((m) => `[${timeOf(m.sentAt)}] ${nameOf(m)}: ${m.text.trim() || links(m).join(' ') || 'Tệp đính kèm'}`).join('\n');

const PHONE = /(?<![\d.])(?:\+?84|0)(?:[\s.-]?\d){9,10}(?!\d)/g;

export function phonesIn(text: string, max = 3): string[] {
  const found = new Set<string>();
  for (const [raw] of text.matchAll(PHONE)) {
    const digits = raw.replace(/\D/g, '').replace(/^84/, '0');
    if (digits.length === 10 || digits.length === 11) found.add(digits);
  }
  return [...found].slice(0, max);
}

export const reminderText = (name: string, m: MessageItem | null) =>
  `${m?.direction === 'OUT' ? 'Nhắn lại' : 'Trả lời'} ${name}${m ? `: ${m.text.trim() || 'tệp đính kèm'}` : ''}`.replace(/\s+/g, ' ').slice(0, REMINDER_MAX);

// ── Chọn nhiều hội thoại ──

export interface BulkResult {
  ok: number[];
  failed: { id: number; message: string }[];
}

export async function runBulk(ids: readonly number[], job: (id: number) => Promise<unknown>, limit = 4): Promise<BulkResult> {
  const out: BulkResult = { ok: [], failed: [] };
  let at = 0;
  const worker = async () => {
    for (let id = ids[at++]; id !== undefined; id = ids[at++]) {
      try {
        await job(id);
        out.ok.push(id);
      } catch (e) {
        out.failed.push({ id, message: e instanceof Error ? e.message : 'Không rõ lỗi' });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, ids.length) }, worker));
  return out;
}
