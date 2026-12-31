import { useCallback, useEffect, useRef, useState } from 'react';

let closeOpenMenu: (() => void) | null = null;

/** Menu bật xuống: đóng bằng Esc (trả focus về nút mở) hoặc bấm ra ngoài, mỗi lúc một menu trên cả trang. */
export function useMenu() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);

  const toggle = () => {
    if (!open) closeOpenMenu?.();
    setOpen(!open);
  };

  useEffect(() => {
    if (!open) return;
    closeOpenMenu = close;
    const stop = new AbortController();
    const opts = { capture: true, signal: stop.signal };
    document.addEventListener('pointerdown', (e) => {
      const at = e.target as Node;
      if (!trigger.current?.contains(at) && !popup.current?.contains(at)) close();
    }, opts);
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      close();
      trigger.current?.focus();
    }, opts);
    return () => {
      stop.abort();
      if (closeOpenMenu === close) closeOpenMenu = null;
    };
  }, [open, close]);

  return { open, toggle, close, trigger, popup };
}
