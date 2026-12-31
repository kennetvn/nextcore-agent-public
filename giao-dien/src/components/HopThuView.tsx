import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  assignConv,
  getHopThuMeta,
  getKetNoi,
  getThread,
  getViSao,
  listCanned,
  listHopThu,
  listSanPham,
  listTriThuc,
  markRead,
  noteConv,
  replyConv,
  setAgentMode,
  setConvStatus,
  uploadConvFiles,
} from '../lib/crm-api';
import { describeActivity, threadRows } from '../lib/activity';
import { LoiApi } from '../lib/api';
import {
  chunkFiles,
  MAX_UPLOAD_FILES,
  supportsImagePaste,
  supportsVoiceMessage,
  UPLOAD_BATCH_SIZE,
  uploadAccept,
  uploadError,
} from '../lib/attachments';
import { effectiveAiMode } from '../lib/channel-ai';
import {
  composerKey,
  createDrafts,
  extractClipboardFiles,
  insertAtCursor,
  isSendable,
  makeClientId,
  matchCanned,
  wasResent,
  type PendingFile,
} from '../lib/composer';
import { formatDuration, useVoiceRecorder } from '../lib/voice-recorder';
import { useVoiceToText } from '../lib/voice-to-text';
import { hotkeyAction, hotkeysOn, isTyping, type HotkeyAction } from '../lib/hotkeys';
import { runBulk } from '../lib/inbox-actions';
import { getActivity, getSavedFilters, putSavedFilters } from '../lib/inbox-api';
import { countFilters, filterParams, type InboxFilter, type SavedFilter } from '../lib/inbox-filter';
import { fmtTime } from '../lib/inbox-time';
import { fmtSo, tagTone } from '../lib/nhan';
import { mergeLatest, prependOlder } from '../lib/thread-pages';
import { useMenu } from '../lib/use-menu';
import { quotable, useMessageActions } from '../lib/use-message-actions';
import { usePresence } from '../lib/use-presence';
import type {
  ActivityItem,
  CannedItem,
  ConvItem,
  ConvStatus,
  HopThuMeta,
  MessageItem,
  PinRef,
  TabAgent,
  ThreadDetailRes,
  ViSaoRes,
} from '../lib/types';
import { Avatar } from './Avatar';
import { BulkBar, type AssignTo } from './BulkBar';
import { ComposerTray } from './ComposerTray';
import { EmojiPicker } from './EmojiPicker';
import { ChannelIcon, channelLabel, Icon } from './Icons';
import { ShortcutsDialog, SnoozeDialog } from './InboxDialogs';
import { FilterButton, FilterChips } from './InboxFilters';
import { InboxSetup, isSetupDone, type SetupState } from './InboxSetup';
import { InfoPanel } from './InfoPanel';
import { MessageRow } from './MessageRow';
import { PinnedBar } from './PinnedBar';
import { ThreadHeader } from './ThreadHeader';

const NEAR_BOTTOM_PX = 120;
const PAGE = 40;
const ROW_TAGS = 2;
const PAGE_MAX = 100;
/** Bấm tin ghim hoặc tin trích: tự tải tối đa ngần này trang tin cũ để tìm. */
const JUMP_PAGES = 10;
const FLASH_MS = 1_600;
const NO_FILTER: InboxFilter = { tab: 'all' };

const drafts = createDrafts();

/** Thời gian khách đã chờ theo ngôn ngữ tự nhiên (chờ lâu nhất xếp lên đầu ở tab «Khách đang chờ»). */
export function fmtWait(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const phut = Math.max(0, Math.floor((nowMs - ms) / 60_000));
  if (phut < 1) return 'Vừa nhắn';
  if (phut < 60) return `Chờ ${phut} phút`;
  const gio = Math.floor(phut / 60);
  if (gio < 24) return `Chờ ${gio} giờ`;
  return `Chờ ${Math.floor(gio / 24)} ngày`;
}

function statusPill(c: ConvItem, meId?: string): { cls: string; text: string } {
  if (c.status === 'CLOSED') return { cls: 'cv-st--dung', text: 'Đã đóng' };
  if (c.status === 'SNOOZED') return { cls: 'cv-st--dung', text: `Tạm ẩn tới ${fmtTime(c.snoozedUntil) || 'khi mở lại'}` };
  if (c.status === 'PENDING') return { cls: 'cv-st--dung', text: 'Chờ khách trả lời' };
  if (c.assignedAgentId && meId && c.assignedAgentId === meId) return { cls: 'cv-st--ok', text: 'Bạn đang giữ' };
  if (c.assignedAgentId) return { cls: 'cv-st--ok', text: 'Nhân viên giữ' };
  if (c.troLyGiu) return { cls: 'cv-st--ai', text: 'Trợ lý đang trả lời' };
  return { cls: 'cv-st--wait', text: 'Chờ người' };
}

export function HopThuView({
  tenantId,
  refreshKey,
  linkedConvId,
  onLinkedTenant,
  onOpenConv,
  onCloseConv,
  onNavigate,
  onToast,
}: {
  tenantId: number;
  refreshKey: number;
  /** Hội thoại mở từ link; có thể thuộc workspace khác hoặc nằm ngoài trang danh sách đầu. */
  linkedConvId: number | null;
  onLinkedTenant: (tenantId: number) => void;
  onOpenConv: (id: number) => void;
  onCloseConv: () => void;
  onNavigate: (tab: TabAgent, subTab?: 'san-pham') => void;
  onToast: (loai: 'ok' | 'bad' | 'wait', chu: string) => void;
}) {
  const [meta, setMeta] = useState<HopThuMeta | null>(null);
  const [items, setItems] = useState<ConvItem[]>([]);
  const [dem, setDem] = useState<{ all: number; unassigned: number; me: number; unread: number; khachCho?: number }>({ all: 0, unassigned: 0, me: 0, unread: 0, khachCho: 0 });
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [filter, setFilter] = useState<InboxFilter>(NO_FILTER);
  const { tab } = filter;
  const [saved, setSaved] = useState<SavedFilter[]>([]);
  /** Hội thoại đang chọn để giao hoặc đóng cùng lúc; null là không ở chế độ chọn. */
  const [bulk, setBulk] = useState<ReadonlySet<number> | null>(null);
  const [bulkDone, setBulkDone] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const filterMenu = useMenu();
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [activeId, setActiveId] = useState<number | null>(linkedConvId);
  const [replyConvId, setReplyConvId] = useState<number | null>(linkedConvId);
  const [mobileView, setMobileView] = useState<'list' | 'thread'>(linkedConvId ? 'thread' : 'list');
  const [infoOpen, setInfoOpen] = useState(false);

  const [thread, setThread] = useState<ThreadDetailRes['hoiThoai'] | null>(null);
  const [msgs, setMsgs] = useState<MessageItem[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [pins, setPins] = useState<PinRef[]>([]);
  const [log, setLog] = useState<ActivityItem[] | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [unseen, setUnseen] = useState(0);
  const [dialog, setDialog] = useState<'snooze' | 'keys' | null>(null);
  const [tagSignal, setTagSignal] = useState(0);
  const [taskVersion, setTaskVersion] = useState(0);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [viSaoMap, setViSaoMap] = useState<Record<string, ViSaoRes | 'loi' | 'dang-tai'>>({});

  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get(activeId));
  const { files, mode: composerMode } = draft;
  const [sending, setSending] = useState(false);
  const [resending, setResending] = useState<string | null>(null);
  const assignMenu = useMenu();
  const [cannedAt, setCannedAt] = useState(0);
  /** Chữ trong ô lúc bấm Esc: danh sách mẫu đóng cho tới khi gõ tiếp. */
  const [cannedClosedFor, setCannedClosedFor] = useState<string | null>(null);
  const [canned, setCanned] = useState<CannedItem[]>([]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busyAct, setBusyAct] = useState(false);
  const [setup, setSetup] = useState<SetupState | null>(null);

  const stt = useVoiceToText(
    (spoken) => {
      const cid = activeIdRef.current;
      if (!cid || !spoken) return;
      const cur = drafts.get(cid).text;
      const next = cur && !/\s$/.test(cur) ? `${cur} ${spoken}` : `${cur}${spoken}`;
      drafts.edit(cid, { text: next });
      setCannedClosedFor(null);
    },
    (msg) => onToast('bad', msg),
  );
  const recorder = useVoiceRecorder((msg) => onToast('bad', msg));

  const searchRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  /** Mã nháp đã báo «đồng nghiệp đang soạn»: bấm gửi lần nữa thì gửi luôn. */
  const warnedFor = useRef('');
  const listSeq = useRef(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const lastMsgRef = useRef<{ conv: number | null; id: string | undefined }>({ conv: null, id: undefined });
  const msgsBoxRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nearBottomRef = useRef(true);
  /** Chiều cao và vị trí cuộn ngay trước khi chèn tin cũ. */
  const anchorRef = useRef<{ height: number; top: number } | null>(null);
  const msgsRef = useRef(msgs);
  msgsRef.current = msgs;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const onLinkedTenantRef = useRef(onLinkedTenant);
  onLinkedTenantRef.current = onLinkedTenant;

  const loadList = useCallback(
    async (silent = false, cursor?: string) => {
      if (!silent) {
        setLoading(true);
        setListError(null);
      }
      const seq = cursor ? listSeq.current : ++listSeq.current;
      const shown = itemsRef.current.length;
      try {
        const res = await listHopThu({
          tenant: tenantId,
          ...filterParams(filter),
          q: q.trim() || undefined,
          cursor,
          limit: silent && !cursor ? Math.min(PAGE_MAX, Math.max(PAGE, shown)) : PAGE,
        });
        if (seq !== listSeq.current) return;
        if (res.dem) setDem(res.dem);
        const fresh = new Set(res.items.map((c) => c.id));
        // Làm mới nền khi đã tải quá một trang lớn: thay phần đầu, giữ phần đuôi để danh sách không co lại.
        const keepTail = silent && !cursor && shown > PAGE_MAX;
        setItems((prev) => {
          if (cursor) return [...prev.filter((c) => !fresh.has(c.id)), ...res.items];
          return keepTail ? [...res.items, ...prev.slice(res.items.length).filter((c) => !fresh.has(c.id))] : res.items;
        });
        if (!keepTail) setNextCursor(res.nextCursor);
        if (!cursor && !silent) setListError(null);
      } catch (e) {
        if (!silent && seq === listSeq.current) setListError(e instanceof Error ? e.message : 'Chưa tải được hộp thư');
      } finally {
        if (!silent && seq === listSeq.current) setLoading(false);
      }
    },
    [tenantId, filter, q],
  );

  const loadThread = useCallback(
    async (convId: number, silent = false) => {
      if (!silent) {
        setThreadLoading(true);
        setThreadError(null);
      }
      try {
        const res = await getThread(convId);
        if (activeIdRef.current !== convId) return;
        if (res.hoiThoai.tenantId !== tenantId) onLinkedTenantRef.current(res.hoiThoai.tenantId);
        setThread(res.hoiThoai);
        setPins(res.ghim ?? []);
        if (silent) {
          const { items: merged, keptOlder } = mergeLatest(msgsRef.current, res.items);
          setMsgs(merged);
          if (!keptOlder) setHasOlder(res.coThem);
        } else {
          nearBottomRef.current = true;
          setMsgs(res.items);
          setHasOlder(res.coThem);
        }
        if (res.hoiThoai.unreadCount > 0) {
          void markRead(convId).then(() => {
            setItems((prev) => prev.map((it) => (it.id === convId ? { ...it, unreadCount: 0 } : it)));
          }).catch(() => {});
        }
      } catch (e) {
        if (silent || activeIdRef.current !== convId) return;
        const denied = e instanceof LoiApi && (e.status === 403 || e.status === 404);
        setThreadError(
          denied
            ? 'Hội thoại này không còn, hoặc bạn không có quyền xem.'
            : e instanceof Error ? e.message : 'Chưa tải được hội thoại',
        );
      } finally {
        if (!silent && activeIdRef.current === convId) setThreadLoading(false);
      }
    },
    [tenantId],
  );

  const loadOlder = async () => {
    const first = msgs[0];
    if (!activeId || !first || olderLoading) return;
    const convId = activeId;
    setOlderLoading(true);
    try {
      const res = await getThread(convId, first.id);
      if (activeIdRef.current !== convId) return;
      const box = msgsBoxRef.current;
      anchorRef.current = box ? { height: box.scrollHeight, top: box.scrollTop } : null;
      setMsgs((prev) => prependOlder(prev, res.items));
      setHasOlder(res.coThem);
    } catch (e) {
      onToast('bad', e instanceof Error ? e.message : 'Chưa tải được tin cũ hơn');
    } finally {
      setOlderLoading(false);
    }
  };

  /** Tới đúng một tin, tự tải tin cũ khi tin đó chưa hiện. */
  const jumpTo = async (id: string) => {
    if (!activeId) return;
    const convId = activeId;
    let list = msgsRef.current;
    let more = hasOlder;
    try {
      for (let i = 0; i < JUMP_PAGES && more && !list.some((m) => m.id === id); i++) {
        const [first] = list;
        if (!first) break;
        const res = await getThread(convId, first.id);
        if (activeIdRef.current !== convId) return;
        list = prependOlder(list, res.items);
        more = res.coThem;
      }
    } catch (e) {
      onToast('bad', e instanceof Error ? e.message : 'Chưa tải được tin cũ hơn');
      return;
    }
    nearBottomRef.current = false;
    if (list !== msgsRef.current) {
      setMsgs(list);
      setHasOlder(more);
    }
    if (list.some((m) => m.id === id)) setFlashId(id);
    else onToast('wait', more ? 'Tin này ở xa hơn nữa, bấm «Tải tin cũ hơn» để tìm tiếp' : 'Tin này đã bị xoá khỏi hội thoại');
  };

  useEffect(() => {
    if (!flashId) return;
    msgsBoxRef.current?.querySelector(`[data-tin="${CSS.escape(flashId)}"]`)?.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => setFlashId(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashId]);

  useEffect(() => {
    setActiveId(linkedConvId);
    setReplyConvId(linkedConvId);
    if (linkedConvId) setMobileView('thread');
    setThread(null);
    setMsgs([]);
    assignMenu.close();
    setSetup(null);
    setFilter(NO_FILTER);
    setBulk(null);
    setSaved([]);
    void getSavedFilters(tenantId).then(setSaved).catch(() => {});
    void getHopThuMeta(tenantId).then(setMeta).catch(() => setMeta(null));
    void listCanned(tenantId).then((r) => setCanned(r.items ?? r.canned ?? [])).catch(() => setCanned([]));
    // Chỉ chạy lại khi đổi workspace; linkedConvId đổi riêng thì hiệu ứng ngay dưới lo.
  }, [tenantId]);

  useEffect(() => {
    if (!linkedConvId) {
      setMobileView('list');
      return;
    }
    setActiveId(linkedConvId);
    setReplyConvId(linkedConvId);
    setMobileView('thread');
  }, [linkedConvId]);

  // Nút Quay lại của Android: bảng thông tin khách đang mở thì đóng nó trước.
  useEffect(() => {
    if (!infoOpen) return;
    const close = (e: Event) => {
      if (document.querySelector('dialog[open], .ht-menu')) return;
      e.preventDefault();
      setInfoOpen(false);
    };
    document.addEventListener('agent:back', close, { capture: true });
    return () => document.removeEventListener('agent:back', close, { capture: true });
  }, [infoOpen]);

  // Mốc «hộp thư dùng được» để đo thời gian mở app.
  useEffect(() => {
    if (loading || listError || performance.getEntriesByName('agent:inbox').length) return;
    requestAnimationFrame(() => performance.mark('agent:inbox'));
  }, [loading, listError]);

  // Hộp thư còn trống: xem đã đủ sản phẩm, kênh và công tắc Agent chưa để chỉ bước tiếp theo.
  const inboxEmpty = !loading && !listError && dem.all === 0;
  const canSetUp = Boolean(meta?.me?.quanLy);
  useEffect(() => {
    if (!inboxEmpty || !canSetUp) return;
    let stale = false;
    void Promise.all([getKetNoi(tenantId), listSanPham({ tenant: tenantId }), listTriThuc(tenantId)])
      .then(([kn, sp, tt]) => {
        if (stale) return;
        const running = kn.channels.filter((c) => c.status === 'ACTIVE');
        setSetup({
          hasData: sp.tong > 0 || (tt.items?.length ?? 0) > 0,
          hasChannel: running.length > 0,
          agentOn: running.some((c) => effectiveAiMode(c.aiTraLoi, kn.aiTraLoiChung) !== 'TAT'),
        });
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [inboxEmpty, canSetUp, tenantId, refreshKey]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadList(false);
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [loadList, q]);

  useEffect(() => {
    if (refreshKey > 0) {
      void loadList(true);
      if (activeId) void loadThread(activeId, true);
    }
  }, [refreshKey, loadList, loadThread, activeId]);

  useEffect(() => {
    if (activeId) {
      void loadThread(activeId, false);
    }
  }, [activeId, loadThread]);

  const scrollToEnd = () => {
    const box = msgsBoxRef.current;
    if (box && nearBottomRef.current) box.scrollTop = box.scrollHeight;
  };

  // Chèn tin cũ: giữ nguyên tin đang đọc. Có tin mới: chỉ kéo xuống khi người dùng đang ở cuối.
  useLayoutEffect(() => {
    const box = msgsBoxRef.current;
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (box && anchor) box.scrollTop = anchor.top + box.scrollHeight - anchor.height;
    else scrollToEnd();
    const was = lastMsgRef.current;
    lastMsgRef.current = { conv: activeId, id: msgs.at(-1)?.id };
    const from = was.conv === activeId && was.id ? msgs.findIndex((m) => m.id === was.id) : -1;
    if (nearBottomRef.current) setUnseen(0);
    else if (from >= 0) setUnseen((n) => n + msgs.length - 1 - from);
  }, [msgs, threadLoading]);

  // Nhật ký đổi khi hội thoại đổi người giữ, trạng thái, chế độ trợ lý hoặc thẻ.
  const logKey = thread && thread.id === activeId
    ? [thread.id, thread.status, thread.snoozedUntil, thread.assignedAgentId, thread.agentMode, ...thread.tags.map((x) => x.id)].join('|')
    : null;
  useEffect(() => {
    setLog(null);
  }, [activeId]);
  useEffect(() => {
    if (!activeId || !logKey) return;
    let stale = false;
    void getActivity(activeId)
      .then((r) => {
        if (!stale) setLog(r.items);
      })
      .catch(() => {
        if (!stale) setLog((prev) => prev ?? []);
      });
    return () => {
      stale = true;
    };
  }, [activeId, logKey]);

  const selectConv = (id: number) => {
    onOpenConv(id);
    setActiveId(id);
    setReplyConvId(id);
    setMobileView('thread');
    assignMenu.close();
    setCannedAt(0);
    setCannedClosedFor(null);
    setEmojiOpen(false);
    setDragging(false);
    stt.abort();
    recorder.cancel();
  };

  const zaloNicks = thread?.zaloNicks && thread.zaloNicks.length >= 2 ? thread.zaloNicks : null;
  // Tin trích thuộc đúng hội thoại đang mở, nên trả lời trích dẫn không đổi được nick.
  const sendConvId =
    !draft.quote && zaloNicks && replyConvId && zaloNicks.some((n) => n.convId === replyConvId)
      ? replyConvId
      : activeId;

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeId || sending || !isSendable(draft)) return;
    const [writer] = presence.typing;
    if (draft.mode === 'reply' && writer && warnedFor.current !== draft.clientId) {
      warnedFor.current = draft.clientId;
      onToast('wait', `${writer.ten} đang soạn trả lời khách này. Bấm gửi lần nữa nếu vẫn muốn gửi.`);
      return;
    }
    const text = draft.text.trim();
    const isNote = draft.mode === 'note';
    const sendFiles = isNote ? [] : draft.files;
    const quote = isNote ? undefined : draft.quote;
    const targetConvId = isNote ? activeId : (sendConvId ?? activeId);
    const chosenNick = !isNote && zaloNicks ? zaloNicks.find((n) => n.convId === targetConvId) : null;
    setSending(true);
    try {
      if (isNote) {
        await noteConv(activeId, text, draft.clientId);
        onToast('ok', 'Đã thêm ghi chú nội bộ');
      } else {
        const waiting = sendFiles.filter((f) => !f.uploaded);
        let ready = sendFiles;
        if (waiting.length) {
          const uploadedMap = new Map<string, PendingFile['uploaded']>();
          for (const batch of chunkFiles(waiting, UPLOAD_BATCH_SIZE)) {
            const { tep } = await uploadConvFiles(targetConvId, batch.map((f) => f.file));
            batch.forEach((f, idx) => {
              if (tep[idx]) uploadedMap.set(f.id, tep[idx]);
            });
          }
          ready = sendFiles.map((f) => (f.uploaded ? f : { ...f, uploaded: uploadedMap.get(f.id) }));
          const now = drafts.get(activeId);
          drafts.edit(activeId, {
            files: now.files.map((f) => ready.find((r) => r.id === f.id) ?? f),
            clientId: now.clientId,
          });
        }
        await replyConv(targetConvId, text, draft.clientId, ready.flatMap((f) => (f.uploaded ? [f.uploaded] : [])), quote?.id);
        if (chosenNick && targetConvId !== activeId) {
          onToast('ok', `Đã gửi qua nick ${chosenNick.displayName || `#${chosenNick.channelId}`}`);
        }
      }
      drafts.sent(activeId, { ...draft, files: sendFiles });
      if (activeIdRef.current === activeId) nearBottomRef.current = true;
      if (!isNote && targetConvId !== activeId) {
        selectConv(targetConvId);
      } else {
        await loadThread(activeId, true);
      }
      void loadList(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gửi tin chưa thành công';
      onToast('bad', msg);
    } finally {
      setSending(false);
    }
  };

  const handleResend = async (m: MessageItem) => {
    if (!activeId || resending) return;
    setResending(m.id);
    try {
      await replyConv(activeId, m.text, makeClientId(), m.attachments ?? []);
      onToast('ok', 'Đã gửi lại');
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Gửi lại chưa thành công');
    } finally {
      await loadThread(activeId, true);
      setResending(null);
    }
  };

  const pickCanned = (c: CannedItem) => {
    if (!activeId) return;
    drafts.edit(activeId, { text: c.content });
    setCannedAt(0);
    setCannedClosedFor(c.content);
    composerRef.current?.focus();
  };

  const handleComposerKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const { key, shiftKey, keyCode, nativeEvent } = e;
    const act = composerKey({ key, shiftKey, keyCode, isComposing: nativeEvent.isComposing }, cannedShown.length > 0);
    if (!act) return;
    e.preventDefault();
    const n = cannedShown.length;
    const picked = cannedShown[cannedIdx];
    if (act === 'send') void handleSend();
    else if (act === 'close') setCannedClosedFor(draft.text);
    else if (act === 'pick') {
      if (picked) pickCanned(picked);
    } else setCannedAt((cannedIdx + (act === 'down' ? 1 : n - 1)) % n);
  };

  const handleAddFiles = (list: FileList | File[] | null) => {
    if (!activeId || !thread || !list) return;
    const arr = Array.from(list);
    if (!arr.length) return;
    const ok: PendingFile[] = [];
    for (const file of arr) {
      const err = uploadError(file, thread.channel.type);
      if (err) onToast('bad', `${file.name || 'Tệp'}: ${err}`);
      else ok.push({ id: makeClientId(), file });
    }
    if (!ok.length) return;
    const curFiles = drafts.get(activeId).files;
    const room = MAX_UPLOAD_FILES - curFiles.length;
    if (ok.length > room) onToast('wait', `Mỗi tin gửi tối đa ${MAX_UPLOAD_FILES} tệp`);
    if (room > 0) drafts.edit(activeId, { files: [...curFiles, ...ok.slice(0, room)] });
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (composerMode !== 'reply' || !thread || !supportsImagePaste(thread.channel.type)) return;
    const pasted = extractClipboardFiles(e.clipboardData);
    if (!pasted.length) return;
    e.preventDefault();
    handleAddFiles(pasted);
  };

  const handleDrop = (e: React.DragEvent<HTMLFormElement>) => {
    setDragging(false);
    if (composerMode !== 'reply' || !thread || !supportsImagePaste(thread.channel.type)) return;
    const dropped = e.dataTransfer?.files;
    if (!dropped?.length) return;
    e.preventDefault();
    handleAddFiles(dropped);
  };

  const insertEmoji = (emoji: string) => {
    if (!activeId) return;
    const el = composerRef.current;
    const res = insertAtCursor(draft.text, emoji, el?.selectionStart, el?.selectionEnd);
    drafts.edit(activeId, { text: res.text });
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      if (composerRef.current) {
        composerRef.current.focus();
        composerRef.current.setSelectionRange(res.cursor, res.cursor);
      }
    });
  };

  const openCannedPicker = () => {
    if (!activeId || composerMode !== 'reply') return;
    setEmojiOpen(false);
    setCannedAt(0);
    setCannedClosedFor(null);
    if (!draft.text.startsWith('/')) drafts.edit(activeId, { text: '/' });
    composerRef.current?.focus();
  };

  const attachRecordedVoice = () => {
    if (!activeId) return;
    const audioFile = recorder.consume();
    if (audioFile) handleAddFiles([audioFile]);
  };

  const handleAssign = async (body: { unassign?: boolean; agentId?: string; nhomId?: number }, label: string) => {
    if (!activeId || busyAct) return;
    setBusyAct(true);
    assignMenu.close();
    try {
      await assignConv(activeId, body);
      onToast('ok', label);
      await loadThread(activeId, true);
      void loadList(true);
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Chưa giao được hội thoại');
    } finally {
      setBusyAct(false);
    }
  };

  const handleTakeover = async () => {
    if (!activeId || !meta?.me || busyAct) return;
    setBusyAct(true);
    try {
      await assignConv(activeId, { agentId: meta.me.id });
      await setAgentMode(activeId, 'HUMAN');
      onToast('ok', 'Đã tiếp quản hội thoại');
      await loadThread(activeId, true);
      void loadList(true);
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Chưa tiếp quản được hội thoại');
    } finally {
      setBusyAct(false);
    }
  };

  const handleAgentMode = async (mode: 'AUTO' | 'PAUSED' | 'HUMAN', label: string) => {
    if (!activeId || busyAct) return;
    setBusyAct(true);
    try {
      if (mode === 'AUTO') {
        await assignConv(activeId, { unassign: true }).catch(() => {});
      }
      await setAgentMode(activeId, mode);
      onToast('ok', label);
      await loadThread(activeId, true);
      void loadList(true);
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không đổi được chế độ trợ lý');
    } finally {
      setBusyAct(false);
    }
  };

  const handleStatus = async (next: ConvStatus, label: string) => {
    if (!activeId || busyAct) return;
    setBusyAct(true);
    try {
      await setConvStatus(activeId, next);
      onToast('ok', label);
      await loadThread(activeId, true);
      void loadList(true);
    } catch (err) {
      onToast('bad', err instanceof Error ? err.message : 'Không đổi được trạng thái');
    } finally {
      setBusyAct(false);
    }
  };
  const handleToggleStatus = () => {
    if (!thread) return;
    const reopen = thread.status === 'CLOSED' || thread.status === 'SNOOZED';
    void handleStatus(reopen ? 'OPEN' : 'CLOSED', reopen ? 'Đã mở lại hội thoại' : 'Đã đóng hội thoại');
  };

  const changeFilter = (next: InboxFilter) => {
    setFilter(next);
    if (bulk) setBulk(new Set());
  };

  const togglePicked = (id: number) =>
    setBulk((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const handleBulk = async (job: (id: number) => Promise<unknown>, label: string) => {
    if (!bulk?.size || bulkDone !== null) return;
    setBulkDone(0);
    const { ok, failed } = await runBulk([...bulk], async (id) => {
      try {
        await job(id);
      } finally {
        setBulkDone((n) => (n ?? 0) + 1);
      }
    });
    setBulkDone(null);
    setBulk(failed.length ? new Set(failed.map((f) => f.id)) : null);
    if (ok.length) onToast('ok', `${label} ${ok.length} hội thoại`);
    if (failed.length) onToast('bad', `${failed.length} hội thoại chưa xong: ${failed[0]?.message}`);
    void loadList(true);
    if (activeId && ok.includes(activeId)) void loadThread(activeId, true);
  };

  const copyCode = () => {
    if (!activeId) return;
    void navigator.clipboard.writeText(`#${activeId}`).then(
      () => onToast('ok', `Đã chép #${activeId}`),
      () => onToast('bad', 'Trình duyệt không cho chép'),
    );
  };

  const openTags = () => {
    setInfoOpen(true);
    setTagSignal((n) => n + 1);
  };

  const writeAs = (mode: 'reply' | 'note') => {
    if (!activeId) return;
    if (draft.mode !== mode) drafts.edit(activeId, { mode });
    composerRef.current?.focus();
  };

  const handleViSao = (msgId: string) => {
    if (viSaoMap[msgId]) return;
    setViSaoMap((p) => ({ ...p, [msgId]: 'dang-tai' }));
    void getViSao(msgId)
      .then((res) => setViSaoMap((p) => ({ ...p, [msgId]: res })))
      .catch(() => setViSaoMap((p) => ({ ...p, [msgId]: 'loi' })));
  };

  const cannedShown = composerMode === 'reply' && cannedClosedFor !== draft.text ? matchCanned(draft.text, canned) : [];
  const cannedIdx = Math.min(cannedAt, Math.max(0, cannedShown.length - 1));

  const meId = meta?.me?.id;
  const coGhi = meta?.me?.coGhi !== false;
  const presence = usePresence(thread && thread.id === activeId ? activeId : null, coGhi);
  const customer = thread?.contactName || 'Khách';
  const nameOf = (m: MessageItem) => (m.direction === 'IN' ? m.senderName || customer : m.agentName || (m.isBot ? 'Trợ lý' : 'Bên mình'));
  const quoteMsg = (m: MessageItem) => {
    if (!activeId) return;
    drafts.edit(activeId, { mode: 'reply', quote: { id: m.id, name: nameOf(m), text: m.text } });
    composerRef.current?.focus();
  };
  const acts = useMessageActions({
    thread,
    msgs,
    meId,
    canWrite: coGhi,
    nameOf,
    onQuote: quoteMsg,
    onPatch: (ids, patch) => setMsgs((prev) => (patch ? prev.map((m) => (ids.includes(m.id) ? { ...m, ...patch } : m)) : prev.filter((m) => !ids.includes(m.id)))),
    reload: (id) => loadThread(id, true),
    onTaskSaved: () => setTaskVersion((n) => n + 1),
    onToast,
  });

  const step = (by: 1 | -1) => {
    const at = items.findIndex((c) => c.id === activeId);
    const next = items[at < 0 ? 0 : at + by];
    if (next) selectConv(next.id);
  };
  const hotkeys: Record<HotkeyAction, () => void> = {
    search: () => searchRef.current?.focus(),
    next: () => step(1),
    prev: () => step(-1),
    reply: () => writeAs('reply'),
    note: () => writeAs('note'),
    take: () => {
      if (thread && meId && thread.assignedAgentId !== meId) void handleAssign({ agentId: meId }, 'Đã nhận hội thoại');
    },
    close: handleToggleStatus,
    snooze: () => setDialog('snooze'),
    tag: openTags,
    remind: acts.remind,
    filter: () => filterMenu.trigger.current?.click(),
    select: () => activeId && togglePicked(activeId),
    help: () => setDialog('keys'),
  };
  const NEEDS_CONV: readonly HotkeyAction[] = ['reply', 'note', 'take', 'close', 'snooze', 'tag', 'remind', 'select'];
  const onKey = (e: KeyboardEvent) => {
    const blocked = document.querySelector('dialog[open], [role="menu"], .ht-loc') !== null;
    if (e.key === 'Escape' && !blocked && !e.defaultPrevented && !e.isComposing) {
      if (acts.picked) acts.cancelPick();
      else if (bulk && bulkDone === null) setBulk(null);
      else if (activeId && draft.quote) drafts.edit(activeId, { quote: undefined });
      return;
    }
    const action = hotkeyAction(e, { typing: isTyping(document.activeElement), blocked, enabled: hotkeysOn() });
    if (!action) return;
    if (NEEDS_CONV.includes(action) && (!thread || !coGhi)) return;
    e.preventDefault();
    hotkeys[action]();
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    const press = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);

  const filtered = countFilters(filter) > 0;
  const accept = thread ? uploadAccept(thread.channel.type) : null;
  const canPaste = thread ? supportsImagePaste(thread.channel.type) : false;
  const canVoiceMsg = thread ? supportsVoiceMessage(thread.channel.type) : false;
  const showSetup = dem.all === 0 && !listError && !activeId && !q && tab === 'all' && !filtered && setup !== null && !isSetupDone(setup);
  const TAB_DEFS = [
    ['all', 'Tất cả', dem.all],
    ['cho', 'Khách đang chờ', dem.khachCho ?? dem.unassigned],
    ['me', 'Của tôi', dem.me],
    ['unread', 'Chưa đọc', dem.unread],
  ] as const;

  return (
    <>
      <h1 className="ag-an">Hộp thư</h1>

      {showSetup && <InboxSetup state={setup} onNavigate={onNavigate} />}

      {!showSetup && <div className="cv" data-v={mobileView} data-info={infoOpen ? 'open' : 'closed'}>
        <section className="cv-cl" aria-label="Danh sách hội thoại">
          <div className="cv-cl__h">
            <div className="cv-tim">
              <input
                ref={searchRef}
                className="ms-input"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Tìm tên khách, SĐT, nội dung"
                aria-label="Tìm hội thoại"
              />
              <FilterButton
                tabs={TAB_DEFS}
                filter={filter}
                q={q}
                meta={meta}
                saved={saved}
                menu={filterMenu}
                onChange={changeFilter}
                onSave={async (list) => setSaved(await putSavedFilters(tenantId, list))}
              />
              {coGhi && (
                <button
                  type="button"
                  className="ms-btn ms-btn--ghost ag-vuong"
                  aria-label="Chọn nhiều hội thoại"
                  title="Chọn nhiều"
                  aria-pressed={bulk !== null}
                  disabled={bulkDone !== null}
                  onClick={() => setBulk(bulk ? null : new Set())}
                >
                  <Icon name="select" />
                </button>
              )}
              <button
                type="button"
                className="ms-btn ms-btn--ghost ag-vuong"
                aria-label="Làm mới"
                onClick={() => void loadList(false)}
              >
                <Icon name="refresh" />
              </button>
            </div>
            <div className="cv-tabs" role="group" aria-label="Lọc hội thoại">
              {TAB_DEFS.map(([k, label, n]) => (
                <button
                  key={k}
                  type="button"
                  className="dx-stat"
                  aria-pressed={tab === k}
                  onClick={() => changeFilter({ ...filter, tab: k })}
                >
                  {label} <b>{fmtSo(n)}</b>
                </button>
              ))}
            </div>
            <FilterChips
              filter={filter}
              q={q}
              meta={meta}
              saved={saved}
              onChange={changeFilter}
              onApply={({ ten: _ten, q: text, ...next }) => {
                setQ(text ?? '');
                changeFilter(next);
              }}
            />
          </div>

          <div className="cv-list">
            {loading && (
              <div aria-busy="true">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="ag-skel-row">
                    <span className="ms-skel ag-skel-w40" />
                    <span className="ms-skel ag-skel-w90" />
                  </div>
                ))}
              </div>
            )}

            {!loading && listError && (
              <div className="ms-state ms-state--bad p3-trong" role="alert">
                <Icon name="warn" md />
                <p className="ms-state__title">Chưa tải được hộp thư</p>
                <p className="ms-state__body">{listError}</p>
                <button type="button" className="ms-btn ms-btn--sm" onClick={() => void loadList(false)}>
                  Thử lại
                </button>
              </div>
            )}

            {!loading && !listError && items.length === 0 && (
              <div className="ms-state p3-trong">
                <Icon name="inbox" md />
                <p className="ms-state__title">Chưa có hội thoại</p>
                <p className="ms-state__body">
                  {q || filtered || tab !== 'all'
                    ? 'Không có hội thoại nào khớp điều kiện đang chọn.'
                    : 'Tin nhắn từ các kênh đã nối sẽ hiện tại đây.'}
                </p>
                {(q || filtered) && (
                  <button
                    type="button"
                    className="ms-btn ms-btn--sm"
                    onClick={() => {
                      setQ('');
                      changeFilter(NO_FILTER);
                    }}
                  >
                    Bỏ bộ lọc
                  </button>
                )}
              </div>
            )}

            {!loading &&
              !listError &&
              items.map((c) => {
                const st = statusPill(c, meId);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`cv-ci${activeId === c.id ? ' is-on' : ''}${c.unreadCount > 0 ? ' is-unread' : ''}`}
                    aria-pressed={bulk ? bulk.has(c.id) : undefined}
                    disabled={bulkDone !== null}
                    onClick={() => (bulk ? togglePicked(c.id) : selectConv(c.id))}
                  >
                    {bulk ? (
                      <span className="ht-tick">
                        <Icon name="check" />
                      </span>
                    ) : (
                      <Avatar name={c.contactName} src={c.contactAvatar} />
                    )}
                    <span className="cv-ci__g">
                      <b>{c.contactName || `Hội thoại #${c.id}`}</b>
                      <small>{c.khop || c.lastMessage?.moTa || 'Chưa có tin nhắn'}</small>
                      <span className="cv-ci__m">
                        <span className="cv-ch">
                          <ChannelIcon type={c.channel.type} />
                          <span>{channelLabel(c.channel.type)}</span>
                        </span>
                        {c.zaloNicks && c.zaloNicks.length >= 2 && (
                          <span className="cv-nicks-badge">{c.zaloNicks.length} nick</span>
                        )}
                        <span className={`cv-st ${st.cls}`}>
                          {tab === 'cho' && c.choTuLuc ? fmtWait(c.choTuLuc) : st.text}
                        </span>
                        {c.tags.slice(0, ROW_TAGS).map((x) => (
                          <span key={x.id} className={`cv-tag cv-tag--${tagTone(x.color)}`}>
                            {x.name}
                          </span>
                        ))}
                        {c.tags.length > ROW_TAGS && <span className="cv-tag">+{c.tags.length - ROW_TAGS}</span>}
                      </span>
                    </span>
                    <span className="cv-ci__r">
                      <time>{fmtTime(c.lastMessageAt)}</time>
                      {c.unreadCount > 0 && <span className="dx-un">{fmtSo(c.unreadCount)}</span>}
                    </span>
                  </button>
                );
              })}

            {!loading && nextCursor && (
              <div className="cv-more">
                <button type="button" className="ms-btn ms-btn--sm" onClick={() => void loadList(true, nextCursor)}>
                  Tải thêm
                </button>
              </div>
            )}
          </div>
          {bulk && (
            <BulkBar
              count={bulk.size}
              allPicked={items.length > 0 && items.every((c) => bulk.has(c.id))}
              meta={meta}
              progress={bulkDone}
              onPickAll={() => setBulk(items.every((c) => bulk.has(c.id)) ? new Set() : new Set(items.map((c) => c.id)))}
              onAssign={(to: AssignTo, label) => void handleBulk((id) => assignConv(id, to), label)}
              onClose={() => void handleBulk((id) => setConvStatus(id, 'CLOSED'), 'Đã đóng')}
              onCancel={() => setBulk(null)}
            />
          )}
        </section>

        <section className="cv-th" aria-label="Cuộc trò chuyện">
          {!activeId && (
            <div className="cv-empty-th">
              <div className="ms-state">
                <Icon name="inbox" md />
                <p className="ms-state__title">Chọn một hội thoại để bắt đầu</p>
                <p className="ms-state__body">
                  Trợ lý trả lời trước. Bạn có thể tiếp quản hoặc ghi chú nội bộ ngay tại đây.
                </p>
              </div>
            </div>
          )}

          {activeId && threadLoading && (
            <>
              <header className="cv-th__h">
                <button type="button" className="ms-btn ms-btn--ghost ag-vuong cv-back" aria-label="Quay lại danh sách" onClick={onCloseConv}>
                  <Icon name="back" />
                </button>
                <span className="ms-skel ag-skel-w40 ag-skel-h24" />
              </header>
              <div className="cv-msgs" aria-busy="true">
                <span className="ms-skel ag-skel-w70 ag-skel-h24" />
                <span className="ms-skel ag-skel-w90 ag-skel-h24" />
                <span className="ms-skel ag-skel-w40 ag-skel-h24" />
              </div>
            </>
          )}

          {activeId && !threadLoading && threadError && (
            <div className="cv-empty-th">
              <div className="ms-state ms-state--bad" role="alert">
                <Icon name="warn" md />
                <p className="ms-state__title">Chưa mở được hội thoại</p>
                <p className="ms-state__body">{threadError}</p>
                <button type="button" className="ms-btn ms-btn--sm" onClick={() => void loadThread(activeId, false)}>
                  Tải lại
                </button>
                <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost cv-back" onClick={onCloseConv}>
                  Về danh sách
                </button>
              </div>
            </div>
          )}

          {activeId && !threadLoading && !threadError && thread && (
            <>
              <ThreadHeader
                thread={thread}
                meta={meta}
                busy={busyAct}
                menu={assignMenu}
                onBack={onCloseConv}
                onToggleInfo={() => setInfoOpen((v) => !v)}
                onAssign={(body, label) => void handleAssign(body, label)}
                onTakeover={() => void handleTakeover()}
                onAgentMode={(mode, label) => void handleAgentMode(mode, label)}
                onToggleStatus={handleToggleStatus}
                onStatus={(status, label) => void handleStatus(status, label)}
                onSnooze={() => setDialog('snooze')}
                onRemind={acts.remind}
                onTag={openTags}
                onCopyCode={copyCode}
              />
              <PinnedBar key={activeId} pins={pins} canWrite={coGhi} onJump={(id) => void jumpTo(id)} onUnpin={acts.unpin} />

              <div
                className="cv-msgs"
                ref={msgsBoxRef}
                onScroll={(e) => {
                  const b = e.currentTarget;
                  nearBottomRef.current = b.scrollHeight - b.scrollTop - b.clientHeight < NEAR_BOTTOM_PX;
                  if (nearBottomRef.current && unseen) setUnseen(0);
                }}
              >
                {hasOlder && (
                  <div className="cv-more">
                    <button
                      type="button"
                      className="ms-btn ms-btn--sm"
                      disabled={olderLoading}
                      aria-busy={olderLoading ? 'true' : undefined}
                      onClick={() => void loadOlder()}
                    >
                      {olderLoading ? 'Đang tải…' : 'Tải tin cũ hơn'}
                    </button>
                  </div>
                )}
                {threadRows(msgs, log ?? [], hasOlder).map((row) => {
                  if (row.kind === 'sys') {
                    return (
                      <div key={`s${row.a.id}`} className="cv-sys">
                        <span>{describeActivity(row.a, { meId, staff: meta?.nhanVien, tags: meta?.the })}</span>
                        <time dateTime={row.a.luc}>{fmtTime(row.a.luc)}</time>
                      </div>
                    );
                  }
                  const { m } = row;
                  return (
                    <MessageRow
                      key={m.id}
                      m={m}
                      customer={customer}
                      group={thread.nhom}
                      name={nameOf(m)}
                      picked={acts.picked ? acts.picked.has(m.id) : null}
                      flash={flashId === m.id}
                      deleting={acts.deleting.has(m.id)}
                      trace={viSaoMap[m.id]}
                      onTrace={() => handleViSao(m.id)}
                      onPick={() => acts.togglePick(m.id)}
                      onQuote={coGhi && quotable(m) ? () => quoteMsg(m) : undefined}
                      onMenu={(anchor) => acts.openMenu(m, anchor)}
                      onJump={(id) => void jumpTo(id)}
                      onLoad={scrollToEnd}
                      failed={
                        m.deliveryStatus === 'FAILED' && (
                          <div className="cv-fail">
                            <span>{wasResent(msgs, m.id) ? 'Đã gửi lại ở tin sau' : 'Gửi chưa thành công'}</span>
                            {coGhi && (m.text || m.attachments?.length > 0) && !wasResent(msgs, m.id) && (
                              <button
                                type="button"
                                className="ms-btn ms-btn--sm"
                                disabled={resending !== null}
                                aria-busy={resending === m.id ? 'true' : undefined}
                                onClick={() => void handleResend(m)}
                              >
                                Gửi lại
                              </button>
                            )}
                          </div>
                        )
                      }
                    />
                  );
                })}
              </div>

              <div className="ht-duoi">
                {unseen > 0 && (
                  <button
                    type="button"
                    className="ms-btn ms-btn--sm ht-moi"
                    onClick={() => {
                      nearBottomRef.current = true;
                      scrollToEnd();
                      setUnseen(0);
                    }}
                  >
                    <Icon name="down" />
                    {unseen} tin mới
                  </button>
                )}
              </div>
              {(presence.typing[0] || presence.viewing[0]) && (
                <p className="ht-cung" role="status">
                  <Icon name="users" />
                  {presence.typing[0]
                    ? `${presence.typing[0].ten} đang soạn trả lời`
                    : `${presence.viewing.map((p) => p.ten).join(', ')} cũng đang xem`}
                </p>
              )}

              {acts.picked && (
                <div className="ht-nhieu" role="toolbar" aria-label="Thao tác với tin đã chọn">
                  <b aria-live="polite">Đã chọn {acts.pickedMsgs.length} tin</b>
                  <button type="button" className="ms-btn ms-btn--sm" disabled={!acts.pickedMsgs.length} onClick={acts.copyPicked}>
                    Chép
                  </button>
                  {coGhi && (
                    <>
                      <button type="button" className="ms-btn ms-btn--sm" disabled={!acts.pickedMsgs.length} onClick={acts.forwardPicked}>
                        Chuyển tiếp
                      </button>
                      <button type="button" className="ms-btn ms-btn--sm ms-btn--danger" disabled={!acts.pickedMsgs.length} onClick={acts.deletePicked}>
                        Xoá
                      </button>
                    </>
                  )}
                  <button type="button" className="ms-btn ms-btn--ghost ag-vuong ht-day" aria-label="Thôi chọn tin" onClick={acts.cancelPick}>
                    <Icon name="x" />
                  </button>
                </div>
              )}

              {coGhi && !acts.picked && (
                <form
                  className={`cv-comp${dragging ? ' is-drag' : ''}`}
                  data-mode={composerMode}
                  onSubmit={(e) => void handleSend(e)}
                  onDragOver={(e) => {
                    if (!canPaste || composerMode !== 'reply') return;
                    e.preventDefault();
                    if (!dragging) setDragging(true);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
                  }}
                  onDrop={handleDrop}
                >
                  {cannedShown.length > 0 && (
                    <div className="cv-canned" id="cv-canned" role="listbox" aria-label="Mẫu trả lời nhanh">
                      <h5>Mẫu trả lời nhanh</h5>
                      {cannedShown.map((cn, i) => (
                        <button
                          key={cn.id}
                          ref={i === cannedIdx ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                          id={`cv-cn-${cn.id}`}
                          type="button"
                          role="option"
                          aria-selected={i === cannedIdx}
                          tabIndex={-1}
                          className="cv-cn"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => pickCanned(cn)}
                        >
                          <code>/{cn.shortcut}</code>
                          <b>{cn.title}</b>
                          <small>{cn.content}</small>
                        </button>
                      ))}
                    </div>
                  )}
                  <EmojiPicker open={emojiOpen} onPick={insertEmoji} onClose={() => setEmojiOpen(false)} />
                  {composerMode === 'reply' && draft.quote && (
                    <div className="ht-trich ht-trich--soan">
                      <span>
                        <b>Trả lời {draft.quote.name}</b>
                        <span>{draft.quote.text || 'Tệp đính kèm'}</span>
                      </span>
                      <button
                        type="button"
                        className="ms-btn ms-btn--ghost ag-vuong"
                        aria-label="Bỏ trích dẫn"
                        disabled={sending}
                        onClick={() => drafts.edit(activeId, { quote: undefined })}
                      >
                        <Icon name="x" />
                      </button>
                    </div>
                  )}
                  {stt.listening && (
                    <div className="cp-bar" role="status" aria-live="polite">
                      <span className="cp-dot" aria-hidden="true" />
                      <span className="cp-bar__txt">{stt.interim || 'Đang nghe giọng nói… chữ sẽ chèn vào ô soạn'}</span>
                      <button type="button" className="ms-btn ms-btn--sm" onClick={stt.stop}>
                        <Icon name="stop" />
                        Dừng
                      </button>
                    </div>
                  )}
                  {composerMode === 'reply' && recorder.state === 'recording' && (
                    <div className="cp-bar cp-bar--rec" role="status" aria-live="polite">
                      <span className="cp-dot" aria-hidden="true" />
                      <span className="cp-bar__txt">
                        Đang ghi tin thoại <b>{formatDuration(recorder.seconds)}</b>
                      </span>
                      <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm" onClick={recorder.cancel}>
                        Huỷ
                      </button>
                      <button type="button" className="ms-btn ms-btn--sm ms-btn--primary" onClick={recorder.stop}>
                        <Icon name="stop" />
                        Xong
                      </button>
                    </div>
                  )}
                  {composerMode === 'reply' && recorder.state === 'preview' && recorder.previewUrl && (
                    <div className="cp-bar" role="region" aria-label="Xem lại tin thoại">
                      <audio className="cp-audio" src={recorder.previewUrl} controls preload="metadata" aria-label="Tin thoại vừa ghi" />
                      <span className="cp-bar__txt"><b>{formatDuration(recorder.seconds)}</b></span>
                      <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm" onClick={recorder.cancel}>
                        Bỏ
                      </button>
                      <button type="button" className="ms-btn ms-btn--sm ms-btn--primary" onClick={attachRecordedVoice}>
                        Đính vào tin
                      </button>
                    </div>
                  )}
                  {composerMode === 'reply' && (
                    <ComposerTray
                      files={files}
                      disabled={sending}
                      onRemove={(id) => drafts.edit(activeId, { files: files.filter((x) => x.id !== id) })}
                    />
                  )}
                  {zaloNicks && composerMode === 'reply' && (
                    <div className="cv-nick-pick">
                      <label htmlFor="cv-nick-select">Trả lời bằng nick</label>
                      <select
                        id="cv-nick-select"
                        className="ms-select"
                        value={sendConvId ?? ''}
                        onChange={(e) => setReplyConvId(Number(e.target.value))}
                        disabled={sending || Boolean(draft.quote)}
                      >
                        {zaloNicks.map((n) => (
                          <option key={n.convId} value={n.convId}>
                            {n.displayName || `Nick #${n.channelId}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="cv-comp__b">
                    <textarea
                      ref={composerRef}
                      className="ms-textarea"
                      rows={1}
                      value={draft.text}
                      onChange={(e) => {
                        drafts.edit(activeId, { text: e.target.value });
                        if (composerMode === 'reply') presence.reportTyping();
                        setCannedAt(0);
                        setCannedClosedFor(null);
                      }}
                      onPaste={handlePaste}
                      onKeyDown={handleComposerKey}
                      aria-controls={cannedShown.length > 0 ? 'cv-canned' : undefined}
                      aria-activedescendant={cannedShown[cannedIdx] ? `cv-cn-${cannedShown[cannedIdx].id}` : undefined}
                      placeholder={
                        composerMode === 'note'
                          ? 'Ghi chú nội bộ, gõ @Tên để nhắc đồng nghiệp'
                          : canPaste
                            ? 'Nhập tin, dán ảnh, gõ / để mở mẫu'
                            : 'Nhập tin, gõ / để mở mẫu'
                      }
                      aria-label="Nội dung tin nhắn"
                    />
                    <button
                      type="submit"
                      className="ms-btn ms-btn--primary"
                      aria-label={composerMode === 'note' ? 'Lưu ghi chú' : 'Gửi'}
                      disabled={sending || !isSendable(draft)}
                      aria-busy={sending ? 'true' : undefined}
                    >
                      <Icon name={composerMode === 'note' ? 'check' : 'send'} />
                      <span className="cv-act__lbl">{composerMode === 'note' ? 'Lưu ghi chú' : 'Gửi'}</span>
                    </button>
                  </div>
                  <div className="cp-tools" role="toolbar" aria-label="Công cụ soạn tin">
                    {accept && composerMode === 'reply' && (
                      <>
                        <input
                          ref={fileInputRef}
                          type="file"
                          hidden
                          multiple
                          accept={accept}
                          onChange={(e) => {
                            handleAddFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          className="ms-btn ms-btn--ghost ag-vuong"
                          aria-label="Đính kèm"
                          title="Đính kèm nhiều tệp hoặc dán ảnh (Ctrl+V)"
                          disabled={sending}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <Icon name="clip" />
                        </button>
                      </>
                    )}
                    {composerMode === 'reply' && (
                      <button
                        type="button"
                        className="ms-btn ms-btn--ghost ag-vuong"
                        aria-label="Mẫu trả lời"
                        title="Mẫu trả lời nhanh (gõ /)"
                        disabled={sending}
                        onClick={openCannedPicker}
                      >
                        <Icon name="zap" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="ms-btn ms-btn--ghost ag-vuong"
                      aria-label="Chèn biểu tượng cảm xúc"
                      title="Biểu tượng cảm xúc"
                      aria-pressed={emojiOpen}
                      disabled={sending}
                      onClick={() => setEmojiOpen((v) => !v)}
                    >
                      <Icon name="smile" />
                    </button>
                    {stt.supported && (
                      <button
                        type="button"
                        className="ms-btn ms-btn--ghost ag-vuong"
                        aria-label={stt.listening ? 'Dừng nói thành chữ' : 'Nói thành chữ'}
                        title={stt.listening ? 'Dừng nhận giọng nói' : 'Nói thành chữ tiếng Việt'}
                        aria-pressed={stt.listening}
                        disabled={sending || recorder.state === 'recording'}
                        onClick={() => (stt.listening ? stt.stop() : stt.start())}
                      >
                        <Icon name="mic" />
                      </button>
                    )}
                    {composerMode === 'reply' && canVoiceMsg && recorder.supported && (
                      <button
                        type="button"
                        className="ms-btn ms-btn--ghost ag-vuong"
                        aria-label={recorder.state === 'recording' ? 'Dừng ghi tin thoại' : 'Ghi tin thoại'}
                        title={recorder.state === 'recording' ? 'Dừng ghi âm' : 'Gửi tin nhắn thoại'}
                        aria-pressed={recorder.state === 'recording'}
                        disabled={sending || stt.listening}
                        onClick={() => (recorder.state === 'recording' ? recorder.stop() : void recorder.start())}
                      >
                        <Icon name="audio" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="ms-btn ms-btn--ghost ag-vuong cv-nut-ghi"
                      aria-label="Ghi chú nội bộ"
                      title="Ghi chú nội bộ"
                      aria-pressed={composerMode === 'note'}
                      onClick={() => {
                        const nextMode = composerMode === 'note' ? 'reply' : 'note';
                        if (nextMode === 'note') {
                          recorder.cancel();
                          setEmojiOpen(false);
                        }
                        drafts.edit(activeId, { mode: nextMode });
                        composerRef.current?.focus();
                      }}
                    >
                      <Icon name="note" />
                    </button>
                    <span className="cp-hint">
                      {composerMode === 'note' ? 'Chỉ đồng nghiệp thấy' : 'Enter gửi · Shift+Enter xuống dòng'}
                    </span>
                  </div>
                </form>
              )}
            </>
          )}
        </section>

        <InfoPanel
          thread={thread}
          meta={meta}
          log={log}
          canWrite={coGhi}
          tagSignal={tagSignal}
          taskVersion={taskVersion}
          onClose={() => setInfoOpen(false)}
          onCopyCode={copyCode}
          onAddTask={acts.remind}
          onTagsChanged={async () => {
            if (activeId) await loadThread(activeId, true);
            void loadList(true);
            void getHopThuMeta(tenantId).then(setMeta).catch(() => {});
          }}
          onCatalog={(the) => setMeta((m) => (m && the.map((x) => x.id).join() !== m.the.map((x) => x.id).join() ? { ...m, the } : m))}
          onError={(message) => onToast('bad', message)}
        />
      </div>}

      {acts.layer}
      {dialog === 'keys' && <ShortcutsDialog onClose={() => setDialog(null)} />}
      {dialog === 'snooze' && activeId && (
        <SnoozeDialog
          convId={activeId}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            onToast('ok', 'Đã tạm ẩn hội thoại');
            void loadThread(activeId, true);
            void loadList(true);
          }}
        />
      )}
    </>
  );
}
