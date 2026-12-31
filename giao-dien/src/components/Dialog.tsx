import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';

interface Props {
  title: string;
  submitText?: string;
  danger?: boolean;
  disabled?: boolean;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit?: () => void;
  children: ReactNode;
}

/** Hộp thoại dùng `<dialog>` gốc: giữ focus trong hộp, Esc và nút Quay lại của Android đều đóng. */
export function Dialog({ title, submitText, danger = false, disabled = false, busy = false, error, onClose, onSubmit, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    ref.current?.showModal();
    const back = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      close.current();
    };
    document.addEventListener('agent:back', back, { capture: true });
    return () => document.removeEventListener('agent:back', back, { capture: true });
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!disabled && !busy) onSubmit?.();
  };

  return (
    <dialog
      ref={ref}
      className="ms-scrim ch-nen"
      aria-label={title}
      onClose={onClose}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="ms-dialog ht-hop" onSubmit={submit}>
        <h2 className="ms-dialog__title">{title}</h2>
        {children}
        {error && (
          <p className="ms-field__error" role="alert">
            {error}
          </p>
        )}
        <div className="ms-dialog__actions">
          <button type="button" className="ms-btn ms-btn--ghost" onClick={onClose}>
            {onSubmit ? 'Huỷ' : 'Đóng'}
          </button>
          {onSubmit && (
            <button
              type="submit"
              className={`ms-btn ${danger ? 'ms-btn--danger' : 'ms-btn--primary'}`}
              disabled={disabled || busy}
              aria-busy={busy ? 'true' : undefined}
            >
              {submitText}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
