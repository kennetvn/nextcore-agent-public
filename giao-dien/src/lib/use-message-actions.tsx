import { useEffect, useState } from 'react';
import { DeleteDialog, ForwardDialog, ReminderDialog, WrongAnswerDialog } from '../components/InboxDialogs';
import { MessageMenu, type MenuAction } from '../components/MessageMenu';
import { BAN } from './ban';
import { copyText, forwardable, phonesIn, recallable, splitDelete, type DeleteWay } from './inbox-actions';
import { deleteOnZalo, recallMessage, setFlag, waitZaloOrder } from './inbox-api';
import { fmtTime } from './inbox-time';
import type { MessageItem, ThreadDetailRes } from './types';

type Box = { kind: 'delete' | 'forward' | 'remind' | 'wrong'; msgs: MessageItem[] } | null;

interface Options {
  thread: ThreadDetailRes['hoiThoai'] | null;
  msgs: MessageItem[];
  meId: string | undefined;
  canWrite: boolean;
  nameOf: (m: MessageItem) => string;
  onQuote: (m: MessageItem) => void;
  /** Sửa tin đang hiện; null là bỏ khỏi khung. Tin ở trang cũ không được tải lại nên phải sửa tại chỗ. */
  onPatch: (ids: string[], patch: Partial<MessageItem> | null) => void;
  reload: (convId: number) => Promise<void>;
  onTaskSaved: () => void;
  onToast: (loai: 'ok' | 'bad' | 'wait', chu: string) => void;
}

const say = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
export const quotable = (m: MessageItem) => m.direction === 'IN' && !m.isInternal && !m.thuHoi;

/** Menu của từng tin, chế độ chọn nhiều tin và các hộp đi kèm. */
export function useMessageActions({ thread, msgs, meId, canWrite, nameOf, onQuote, onPatch, reload, onTaskSaved, onToast }: Options) {
  const convId = thread?.id ?? null;
  const [menu, setMenu] = useState<{ m: MessageItem; anchor: HTMLElement } | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [box, setBox] = useState<Box>(null);
  const [deleting, setDeleting] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    setMenu(null);
    setPicked(null);
    setBox(null);
  }, [convId]);

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast('ok', done);
    } catch {
      onToast('bad', 'Trình duyệt không cho chép, hãy bôi đen rồi chép tay');
    }
  };

  const flag = async (loai: 'DANH_DAU' | 'GHIM' | 'AN', bat: boolean, ids: string[], done: string) => {
    if (!convId) return;
    try {
      await setFlag(convId, loai, bat, ids);
      onPatch(ids, loai === 'AN' ? null : loai === 'GHIM' ? { ghim: bat } : { danhDau: bat });
      onToast('ok', done);
      await reload(convId);
    } catch (e) {
      onToast('bad', say(e, 'Chưa lưu được'));
    }
  };

  const mark = (ids: string[], on: boolean) =>
    setDeleting((now) => new Set(on ? [...now, ...ids] : [...now].filter((id) => !ids.includes(id))));

  const remove = async (list: MessageItem[], way: DeleteWay) => {
    if (!convId) return;
    setBox(null);
    setPicked(null);
    const ids = list.map((m) => m.id);
    if (way === 'AN') return flag('AN', true, ids, ids.length > 1 ? `Đã xoá ${ids.length} tin khỏi CRM` : 'Đã xoá tin khỏi CRM');
    mark(ids, true);
    try {
      let problem: string | undefined;
      if (way === 'THU_HOI') {
        const [id] = ids;
        if (!id) return;
        await waitZaloOrder((await recallMessage(convId, id)).lenhId);
        onPatch(ids, { thuHoi: true });
      } else {
        const { zalo, hide } = splitDelete(list, way);
        if (hide.length) {
          await setFlag(convId, 'AN', true, hide);
          onPatch(hide, null);
        }
        if (zalo.length) {
          const res = await deleteOnZalo(convId, way, zalo);
          const ends = await Promise.allSettled(res.lenh.map((l) => waitZaloOrder(l.lenhId)));
          onPatch(res.lenh.filter((_, i) => ends[i]?.status === 'fulfilled').map((l) => l.tinId), null);
          const failed = ends.find((r) => r.status === 'rejected');
          problem = res.boQua[0]?.lyDo ?? (failed && say(failed.reason, 'Zalo không nhận lệnh này'));
        }
      }
      if (problem) onToast('bad', `Có tin chưa xoá được: ${problem}`);
      else onToast('ok', way === 'THU_HOI' ? 'Đã thu hồi tin' : ids.length > 1 ? `Đã xoá ${ids.length} tin` : 'Đã xoá tin');
    } catch (e) {
      onToast('bad', say(e, 'Chưa xoá được tin'));
    } finally {
      mark(ids, false);
      await reload(convId);
    }
  };

  const actionsFor = (m: MessageItem): MenuAction[] => {
    const list: (MenuAction | false)[] = [
      canWrite && quotable(m) && { key: 'reply', icon: 'reply', label: 'Trả lời', run: () => onQuote(m) },
      canWrite && forwardable(m) && { key: 'forward', icon: 'forward', label: 'Chuyển tiếp', run: () => setBox({ kind: 'forward', msgs: [m] }) },
      m.text.trim() !== '' && !m.thuHoi && { key: 'copy', icon: 'copy', label: 'Chép nội dung', run: () => void copy(m.text, 'Đã chép nội dung') },
      ...phonesIn(m.text).map((p): MenuAction => ({ key: p, icon: 'phone', label: 'Chép số', hint: p, run: () => void copy(p, `Đã chép ${p}`) })),
      { key: 'pick', icon: 'select', label: 'Chọn nhiều tin', run: () => setPicked(new Set([m.id])) },
      BAN.dayCauSai && canWrite && m.isBot && { key: 'wrong', icon: 'warn', label: 'Trả lời này sai', sep: true, run: () => setBox({ kind: 'wrong', msgs: [m] }) },
      canWrite && {
        key: 'pin',
        icon: 'pin',
        label: m.ghim ? 'Bỏ ghim' : 'Ghim tin',
        sep: true,
        run: () => void flag('GHIM', !m.ghim, [m.id], m.ghim ? 'Đã bỏ ghim' : 'Đã ghim tin'),
      },
      canWrite && {
        key: 'star',
        icon: 'star',
        label: m.danhDau ? 'Bỏ đánh dấu' : 'Đánh dấu',
        run: () => void flag('DANH_DAU', !m.danhDau, [m.id], m.danhDau ? 'Đã bỏ đánh dấu' : 'Đã đánh dấu'),
      },
      canWrite && { key: 'remind', icon: 'bell', label: 'Tạo nhắc hẹn', run: () => setBox({ kind: 'remind', msgs: [m] }) },
      canWrite && {
        key: 'delete',
        icon: thread && recallable(m, thread.channel.type) ? 'undo' : 'trash',
        label: thread && recallable(m, thread.channel.type) ? 'Thu hồi hoặc xoá' : 'Xoá tin',
        danger: true,
        sep: true,
        run: () => setBox({ kind: 'delete', msgs: [m] }),
      },
    ];
    return list.filter((a): a is MenuAction => a !== false);
  };

  const pickedMsgs = picked ? msgs.filter((m) => picked.has(m.id)) : [];

  const layer = thread && (
    <>
      {menu && (
        <MessageMenu
          anchor={menu.anchor}
          title={`${nameOf(menu.m)} · ${fmtTime(menu.m.sentAt)}`}
          actions={actionsFor(menu.m)}
          onClose={() => setMenu(null)}
        />
      )}
      {box?.kind === 'delete' && (
        <DeleteDialog
          msgs={box.msgs}
          channelType={thread.channel.type}
          nameOf={nameOf}
          onClose={() => setBox(null)}
          onConfirm={(way) => void remove(box.msgs, way)}
        />
      )}
      {box?.kind === 'forward' && (
        <ForwardDialog
          msgs={box.msgs}
          tenantId={thread.tenantId}
          channelId={thread.channel.id}
          fromConvId={thread.id}
          nameOf={nameOf}
          onClose={() => setBox(null)}
          onSent={(n) => {
            setBox(null);
            setPicked(null);
            onToast('ok', `Đã chuyển tiếp tới ${n} nơi`);
          }}
        />
      )}
      {box?.kind === 'remind' && (
        <ReminderDialog
          convId={thread.id}
          msg={box.msgs[0] ?? null}
          name={box.msgs[0]?.direction === 'IN' ? nameOf(box.msgs[0]) : thread.contactName || 'khách'}
          meId={meId}
          onClose={() => setBox(null)}
          onSaved={() => {
            setBox(null);
            onToast('ok', 'Đã tạo nhắc hẹn');
            onTaskSaved();
          }}
        />
      )}
      {box?.kind === 'wrong' && box.msgs[0] && (
        <WrongAnswerDialog
          msg={box.msgs[0]}
          onClose={() => setBox(null)}
          onSaved={() => {
            setBox(null);
            onToast('ok', 'Đã lưu câu đúng thành bản nháp chờ duyệt');
          }}
        />
      )}
    </>
  );

  return {
    layer,
    deleting,
    picked,
    pickedMsgs,
    openMenu: (m: MessageItem, anchor: HTMLElement) => setMenu({ m, anchor }),
    togglePick: (id: string) =>
      setPicked((now) => {
        const next = new Set(now);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    cancelPick: () => setPicked(null),
    copyPicked: () => {
      void copy(copyText(pickedMsgs, nameOf, fmtTime), `Đã chép ${pickedMsgs.length} tin`);
      setPicked(null);
    },
    forwardPicked: () => setBox({ kind: 'forward', msgs: pickedMsgs }),
    deletePicked: () => setBox({ kind: 'delete', msgs: pickedMsgs }),
    remind: () => setBox({ kind: 'remind', msgs: [] }),
    unpin: (id: string) => void flag('GHIM', false, [id], 'Đã bỏ ghim'),
  };
}
