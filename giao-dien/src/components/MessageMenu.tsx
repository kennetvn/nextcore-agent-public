import { Fragment, useEffect, useLayoutEffect, useRef, type ComponentProps, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icons';

export interface MenuAction {
  key: string;
  icon: ComponentProps<typeof Icon>['name'];
  label: string;
  hint?: string;
  danger?: boolean;
  /** Kẻ một vạch ngăn phía trên mục này. */
  sep?: boolean;
  run: () => void;
}

const GAP = 4;
const EDGE = 8;

/** Menu thao tác với một tin. Máy tính: bật cạnh nút. Điện thoại: tờ trượt ở đáy màn hình. */
export function MessageMenu({ anchor, title, actions, onClose }: { anchor: HTMLElement; title: string; actions: MenuAction[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!matchMedia('(max-width: 720px)').matches) {
      const a = anchor.getBoundingClientRect();
      const below = a.bottom + GAP;
      const top = below + el.offsetHeight + EDGE > innerHeight ? a.top - GAP - el.offsetHeight : below;
      el.style.top = `${Math.max(EDGE, Math.min(top, innerHeight - el.offsetHeight - EDGE))}px`;
      el.style.left = `${Math.max(EDGE, Math.min(a.left, innerWidth - el.offsetWidth - EDGE))}px`;
    }
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [anchor]);

  useEffect(() => {
    const stop = new AbortController();
    const opts = { capture: true, signal: stop.signal };
    const shut = () => close.current();
    document.addEventListener('pointerdown', (e) => {
      if (!ref.current?.contains(e.target as Node)) shut();
    }, opts);
    document.addEventListener('agent:back', (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      shut();
    }, opts);
    window.addEventListener('resize', shut, { signal: stop.signal });
    return () => stop.abort();
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      anchor.focus();
      return;
    }
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    items[(to + items.length) % items.length]?.focus();
  };

  return createPortal(
    <>
      <div className="ht-man" aria-hidden="true" />
      <div ref={ref} className="ms-menu ht-menu" role="menu" aria-label="Thao tác với tin" onKeyDown={onKeyDown}>
        <div className="ht-menu__t" role="presentation">
          {title}
        </div>
        {actions.map((a) => (
          <Fragment key={a.key}>
            {a.sep && <div className="ms-menu__sep" role="separator" />}
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={`ms-menu__item${a.danger ? ' ms-menu__item--danger' : ''}`}
              onClick={() => {
                onClose();
                anchor.focus({ preventScroll: true });
                a.run();
              }}
            >
              <Icon name={a.icon} />
              <span>{a.label}</span>
              {a.hint && <small>{a.hint}</small>}
            </button>
          </Fragment>
        ))}
      </div>
    </>,
    document.body,
  );
}
