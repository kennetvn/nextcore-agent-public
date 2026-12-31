import { useEffect, useRef, useState } from 'react';
import { fmtSo, tagTone } from '../lib/nhan';
import type { CustomerTag, TagRef } from '../lib/types';
import { Icon } from './Icons';

const SHOWN = 12;
const fold = (s: string) => s.trim().toLocaleLowerCase('vi');

interface Props {
  title: string;
  tags: CustomerTag[];
  all: TagRef[];
  canWrite: boolean;
  /** Đổi số này để mở ô thêm thẻ và đặt con trỏ vào đó (phím tắt T). */
  openSignal?: number;
  onAdd: (tagId: number) => Promise<void>;
  onCreate: (name: string) => Promise<void>;
  onRemove: (tagId: number) => Promise<void>;
  onError: (message: string) => void;
}

export function TagEditor({ title, tags, all, canWrite, openSignal = 0, onAdd, onCreate, onRemove, onError }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const seen = useRef(openSignal);

  useEffect(() => {
    if (seen.current === openSignal) return;
    seen.current = openSignal;
    setOpen(true);
  }, [openSignal]);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open, openSignal]);

  const run = async (job: Promise<void>) => {
    setBusy(true);
    try {
      await job;
      setQ('');
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Chưa đổi được thẻ');
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  };

  const has = new Set(tags.map((t) => t.id));
  const free = all.filter((t) => !has.has(t.id) && fold(t.name).includes(fold(q)));
  const exact = all.find((t) => fold(t.name) === fold(q));
  const submit = () => {
    if (!q.trim() || busy) return;
    if (!exact) void run(onCreate(q.trim()));
    else if (!has.has(exact.id)) void run(onAdd(exact.id));
  };

  return (
    <div>
      <h4>
        <span>{title}</span>
        {canWrite && (
          <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm ht-day" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Xong' : 'Thêm thẻ'}
          </button>
        )}
      </h4>
      {tags.length > 0 ? (
        <div className="cv-chips">
          {tags.map((t) => (
            <span key={t.id} className={`cv-tag cv-tag--${tagTone(t.color)}`} title={t.nguon === 'TRO_LY' ? 'Trợ lý gắn' : undefined}>
              {t.name}
              {t.nguon === 'TRO_LY' && <Icon name="bot" />}
              {canWrite && (
                <button type="button" className="ht-go" aria-label={`Gỡ thẻ ${t.name}`} disabled={busy} onClick={() => void run(onRemove(t.id))}>
                  <Icon name="x" />
                </button>
              )}
            </span>
          ))}
        </div>
      ) : (
        <p className="p3-ghi">Chưa có thẻ nào.</p>
      )}
      {open && (
        <div className="ht-them">
          <input
            ref={input}
            className="ms-input"
            value={q}
            maxLength={40}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setOpen(false);
              }
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              submit();
            }}
            placeholder="Tìm hoặc tạo thẻ"
            aria-label={`Tìm hoặc tạo thẻ, ${title.toLowerCase()}`}
          />
          <div className="cv-chips">
            {free.slice(0, SHOWN).map((t) => (
              <button key={t.id} type="button" className="dx-stat" disabled={busy} onClick={() => void run(onAdd(t.id))}>
                <Icon name="plus" />
                {t.name}
              </button>
            ))}
            {q.trim() && !exact && (
              <button type="button" className="dx-stat" disabled={busy} onClick={submit}>
                Tạo thẻ «{q.trim()}»
              </button>
            )}
          </div>
          {free.length > SHOWN && <p className="ms-field__hint">Còn {fmtSo(free.length - SHOWN)} thẻ khác, gõ tên để tìm.</p>}
        </div>
      )}
    </div>
  );
}
