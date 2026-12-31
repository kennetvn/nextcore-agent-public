import type { HopThuMeta } from '../lib/types';
import { useMenu } from '../lib/use-menu';
import { Icon } from './Icons';

export interface AssignTo {
  agentId?: string;
  nhomId?: number;
  unassign?: boolean;
}

interface Props {
  count: number;
  allPicked: boolean;
  meta: HopThuMeta | null;
  /** Số đã làm xong khi đang chạy, null khi rảnh. */
  progress: number | null;
  onPickAll: () => void;
  onAssign: (to: AssignTo, label: string) => void;
  onClose: () => void;
  onCancel: () => void;
}

/** Thanh thao tác khi chọn nhiều hội thoại. */
export function BulkBar({ count, allPicked, meta, progress, onPickAll, onAssign, onClose, onCancel }: Props) {
  const menu = useMenu();
  const busy = progress !== null;
  const me = meta?.me;
  const item = (key: string, label: string, to: AssignTo, done: string) => (
    <button
      key={key}
      type="button"
      className="ms-menu__item"
      role="menuitem"
      onClick={() => {
        menu.close();
        onAssign(to, done);
      }}
    >
      {label}
    </button>
  );
  return (
    <div className="ht-nhieu" role="toolbar" aria-label="Thao tác với hội thoại đã chọn">
      <b aria-live="polite">{busy ? `Đang làm ${progress}/${count}` : `Đã chọn ${count}`}</b>
      <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm" disabled={busy} onClick={onPickAll}>
        {allPicked ? 'Bỏ chọn hết' : 'Chọn hết'}
      </button>
      <div className="cv-act">
        <button
          type="button"
          ref={menu.trigger}
          className="ms-btn ms-btn--sm"
          disabled={busy || !count}
          aria-haspopup="menu"
          aria-expanded={menu.open}
          onClick={menu.toggle}
        >
          Giao cho
          <Icon name="chevronDown" />
        </button>
        {menu.open && (
          <div ref={menu.popup} className="ms-menu cv-pop ht-len" role="menu">
            {me && item('me', 'Nhận về mình', { agentId: me.id }, 'Đã nhận')}
            {me?.quanLy && meta?.nhanVien.filter((n) => n.id !== me.id).map((n) => item(n.id, n.name, { agentId: n.id }, `Đã giao cho ${n.name}`))}
            {meta?.nhom.map((g) => item(`g${g.id}`, `Nhóm ${g.ten}`, { nhomId: g.id }, `Đã giao cho nhóm ${g.ten}`))}
            {item('none', 'Bỏ giao', { unassign: true }, 'Đã bỏ giao')}
          </div>
        )}
      </div>
      <button type="button" className="ms-btn ms-btn--sm" disabled={busy || !count} onClick={onClose}>
        Đóng
      </button>
      <button type="button" className="ms-btn ms-btn--ghost ag-vuong ht-day" aria-label="Thôi chọn nhiều" disabled={busy} onClick={onCancel}>
        <Icon name="x" />
      </button>
    </div>
  );
}
