import { useState } from 'react';
import type { PinRef } from '../lib/types';
import { Icon } from './Icons';

export function PinnedBar({ pins, canWrite, onJump, onUnpin }: { pins: PinRef[]; canWrite: boolean; onJump: (id: string) => void; onUnpin: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [first] = pins;
  if (!first) return null;
  const row = (p: PinRef) => (
    <div key={p.id} className="ht-ghim__i">
      <button type="button" className="ht-ghim__t" onClick={() => onJump(p.id)}>
        <Icon name="pin" />
        <span>
          {p.ten && <b>{p.ten}: </b>}
          {p.tomTat || 'Tệp đính kèm'}
        </span>
      </button>
      {canWrite && (
        <button type="button" className="ms-btn ms-btn--ghost ag-vuong" aria-label={`Bỏ ghim: ${p.tomTat || 'tệp đính kèm'}`} title="Bỏ ghim" onClick={() => onUnpin(p.id)}>
          <Icon name="x" />
        </button>
      )}
      {p === first && pins.length > 1 && (
        <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Thu gọn' : `Xem ${pins.length} tin`}
        </button>
      )}
    </div>
  );
  return (
    <section className="ht-ghim" aria-label="Tin đã ghim">
      {(open ? pins : [first]).map(row)}
    </section>
  );
}
