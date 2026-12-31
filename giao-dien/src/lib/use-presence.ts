import { useCallback, useEffect, useRef, useState } from 'react';
import { getPresence, reportTyping, reportViewing, type Colleague } from './inbox-api';
import { PRESENCE_EVENT } from './live';

const BEAT_MS = 12_000;
const TYPING_EVERY_MS = 3_000;
const TYPING_ENDS_MS = 4_500;
const MERGE_MS = 300;
const NOBODY: { viewing: Colleague[]; typing: Colleague[] } = { viewing: [], typing: [] };

/** Đồng nghiệp đang mở hoặc đang soạn ở hội thoại này. Tín hiệu hết hạn sau 40 giây nếu không báo lại. */
export function usePresence(convId: number | null, canWrite: boolean) {
  const [people, setPeople] = useState(NOBODY);
  const typedAt = useRef(0);

  useEffect(() => {
    typedAt.current = 0;
    if (!convId) return;
    let stale = false;
    let soon: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      clearTimeout(soon);
      soon = undefined;
      void getPresence(convId).then((r) => {
        if (stale) return;
        setPeople({ viewing: r.dangXem, typing: r.dangGo });
        if (r.dangGo.length) soon ??= setTimeout(read, TYPING_ENDS_MS);
      }).catch(() => {});
    };
    const say = (online: boolean) => {
      if (canWrite) void reportViewing(convId, online).catch(() => {});
    };
    const beat = () => {
      if (document.visibilityState !== 'visible') return;
      say(true);
      read();
    };
    const onSignal = (e: Event) => {
      if ((e as CustomEvent<number>).detail !== convId) return;
      clearTimeout(soon);
      soon = setTimeout(read, MERGE_MS);
    };
    const leave = () => say(false);
    beat();
    const timer = setInterval(beat, BEAT_MS);
    window.addEventListener(PRESENCE_EVENT, onSignal);
    window.addEventListener('pagehide', leave);
    return () => {
      stale = true;
      clearInterval(timer);
      clearTimeout(soon);
      window.removeEventListener(PRESENCE_EVENT, onSignal);
      window.removeEventListener('pagehide', leave);
      leave();
      setPeople(NOBODY);
    };
  }, [convId, canWrite]);

  const typing = useCallback(() => {
    if (!convId || !canWrite || Date.now() - typedAt.current < TYPING_EVERY_MS) return;
    typedAt.current = Date.now();
    void reportTyping(convId).catch(() => {});
  }, [convId, canWrite]);

  return { ...people, reportTyping: typing };
}
