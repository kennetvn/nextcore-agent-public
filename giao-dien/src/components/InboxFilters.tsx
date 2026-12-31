import { BAN } from '../lib/ban';
import { useState } from 'react';
import {
  addSaved,
  countFilters,
  KIND_LABEL,
  sameFilter,
  STATUS_LABEL,
  type InboxFilter,
  type InboxTab,
  type SavedFilter,
  type StatusFilter,
} from '../lib/inbox-filter';
import { fmtSo } from '../lib/nhan';
import type { HopThuMeta } from '../lib/types';
import type { useMenu } from '../lib/use-menu';
import { Icon } from './Icons';

export type TabDef = readonly [InboxTab, string, number];

interface Props {
  tabs: readonly TabDef[];
  filter: InboxFilter;
  q: string;
  meta: HopThuMeta | null;
  saved: SavedFilter[];
  menu: ReturnType<typeof useMenu>;
  onChange: (next: InboxFilter) => void;
  /** Bấm một bộ đã lưu: đổi cả bộ lọc lẫn ô tìm. */
  onApply: (saved: SavedFilter) => void;
  onSave: (list: SavedFilter[]) => Promise<void>;
}

/** Nút phễu và bảng lọc. Điện thoại không có hàng ô ở ngoài nên bảng này kèm luôn các ô đó. */
export function FilterButton({ tabs, filter, q, meta, saved, menu, onChange, onSave }: Omit<Props, 'onApply'>) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const on = countFilters(filter);

  const persist = async (list: SavedFilter[]) => {
    setBusy(true);
    setError(null);
    try {
      await onSave(list);
      setName('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa lưu được bộ lọc');
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    const next = addSaved(saved, { ...filter, ten: name, ...(q.trim() ? { q: q.trim() } : {}) });
    if (typeof next === 'string') setError(next);
    else void persist(next);
  };

  return (
    <div className="cv-act ht-phieu">
      <button
        type="button"
        ref={menu.trigger}
        className={`ms-btn ms-btn--ghost ag-vuong cv-loc${on || filter.tab !== 'all' ? ' is-on' : ''}`}
        aria-label={on ? `Bộ lọc, đang bật ${on}` : 'Bộ lọc'}
        title="Bộ lọc"
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        onClick={menu.toggle}
      >
        <Icon name="filter" />
      </button>
      {menu.open && (
        <div ref={menu.popup} className="ms-menu cv-pop ht-loc" role="dialog" aria-label="Bộ lọc hội thoại">
          <div className="ag-mobile-only ht-loc__o" role="group" aria-label="Lọc nhanh">
            {tabs.map(([k, label, n]) => (
              <button key={k} type="button" className="dx-stat" aria-pressed={filter.tab === k} onClick={() => onChange({ ...filter, tab: k })}>
                {label} <b>{fmtSo(n)}</b>
              </button>
            ))}
          </div>
          <label className="ms-field">
            <span className="ms-field__label">Trạng thái</span>
            <select
              className="ms-select"
              value={filter.tab === 'cho' ? '' : (filter.status ?? '')}
              disabled={filter.tab === 'cho'}
              onChange={(e) => onChange({ ...filter, status: (e.target.value || undefined) as StatusFilter | undefined })}
            >
              <option value="">Mọi trạng thái</option>
              {(Object.keys(STATUS_LABEL) as StatusFilter[]).map((k) => (
                <option key={k} value={k}>
                  {STATUS_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="ms-field">
            <span className="ms-field__label">Loại</span>
            <select
              className="ms-select"
              value={filter.loai ?? ''}
              onChange={(e) => onChange({ ...filter, loai: (e.target.value || undefined) as InboxFilter['loai'] })}
            >
              <option value="">Chat riêng và nhóm</option>
              <option value="motmot">{KIND_LABEL.motmot}</option>
              <option value="nhom">{KIND_LABEL.nhom}</option>
            </select>
          </label>
          <label className="ms-field">
            <span className="ms-field__label">Kênh</span>
            <select
              className="ms-select"
              value={filter.channelId ?? ''}
              onChange={(e) => onChange({ ...filter, channelId: Number(e.target.value) || undefined })}
            >
              <option value="">Mọi kênh</option>
              {(meta?.kenh ?? []).map((k) => (
                <option key={k.id} value={k.id}>
                  {k.displayName}
                </option>
              ))}
            </select>
          </label>
          <label className="ms-field">
            <span className="ms-field__label">Thẻ</span>
            <select className="ms-select" value={filter.tagId ?? ''} onChange={(e) => onChange({ ...filter, tagId: Number(e.target.value) || undefined })}>
              <option value="">Mọi thẻ</option>
              {(meta?.the ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          {BAN.nhieuNguoi && (
            <label className="cn-tick">
              <input type="checkbox" checked={filter.tab === 'nhac'} onChange={(e) => onChange({ ...filter, tab: e.target.checked ? 'nhac' : 'all' })} />
              <span>Đồng nghiệp nhắc tôi trong 30 ngày</span>
            </label>
          )}
          <div className="ms-menu__sep" role="separator" />
          <div className="ht-luu-moi">
            <input
              className="ms-input"
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) save();
              }}
              placeholder="Tên bộ lọc"
              aria-label="Tên bộ lọc để lưu"
            />
            <button type="button" className="ms-btn ms-btn--sm" disabled={busy || !name.trim()} onClick={save}>
              Lưu
            </button>
          </div>
          {error && (
            <p className="ms-field__error" role="alert">
              {error}
            </p>
          )}
          {saved.length > 0 && (
            <ul className="ht-luu-ds" aria-label="Bộ lọc đã lưu">
              {saved.map((s) => (
                <li key={s.ten}>
                  <span>{s.ten}</span>
                  <button
                    type="button"
                    className="ms-btn ms-btn--ghost ag-vuong"
                    aria-label={`Xoá bộ lọc ${s.ten}`}
                    disabled={busy}
                    onClick={() => void persist(saved.filter((x) => x.ten !== s.ten))}
                  >
                    <Icon name="trash" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {(on > 0 || filter.tab !== 'all') && (
            <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm" onClick={() => onChange({ tab: 'all' })}>
              Bỏ mọi bộ lọc
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Bộ đã lưu và điều kiện đang bật, nằm ngay trên danh sách để bật tắt bằng một lần bấm. */
export function FilterChips({ filter, q, meta, saved, onChange, onApply }: Pick<Props, 'filter' | 'q' | 'meta' | 'saved' | 'onChange' | 'onApply'>) {
  const active: [string, Partial<InboxFilter>][] = [];
  if (filter.tab === 'nhac') active.push(['Nhắc tôi', { tab: 'all' }]);
  if (filter.status && filter.tab !== 'cho') active.push([STATUS_LABEL[filter.status], { status: undefined }]);
  if (filter.loai) active.push([KIND_LABEL[filter.loai], { loai: undefined }]);
  if (filter.channelId) active.push([meta?.kenh.find((k) => k.id === filter.channelId)?.displayName ?? 'Kênh đã xoá', { channelId: undefined }]);
  if (filter.tagId) active.push([meta?.the.find((t) => t.id === filter.tagId)?.name ?? 'Thẻ đã xoá', { tagId: undefined }]);
  if (!saved.length && !active.length) return null;
  return (
    <div className="ht-chips" role="group" aria-label="Bộ lọc lưu sẵn">
      {saved.map((s) => {
        const on = sameFilter(s, filter, q);
        return (
          <button key={s.ten} type="button" className="dx-stat" aria-pressed={on} onClick={() => onApply(on ? { ten: '', tab: 'all' } : s)}>
            <Icon name="star" />
            {s.ten}
          </button>
        );
      })}
      {!saved.some((s) => sameFilter(s, filter, q)) &&
        active.map(([label, off]) => (
          <button key={label} type="button" className="dx-stat" aria-pressed="true" aria-label={`Bỏ lọc ${label}`} onClick={() => onChange({ ...filter, ...off })}>
            {label} ×
          </button>
        ))}
    </div>
  );
}
