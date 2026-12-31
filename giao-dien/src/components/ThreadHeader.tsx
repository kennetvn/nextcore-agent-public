import { fmtTime } from '../lib/inbox-time';
import type { ConvStatus, HopThuMeta, ThreadDetailRes } from '../lib/types';
import type { useMenu } from '../lib/use-menu';
import { Avatar } from './Avatar';
import { ChannelIcon, channelLabel, Icon } from './Icons';

type Thread = ThreadDetailRes['hoiThoai'];
type AgentMode = 'AUTO' | 'PAUSED' | 'HUMAN';

/** Ai đang trả lời hội thoại này, hiện ngay dưới tên khách. */
function holder(thread: Thread, meta: HopThuMeta | null): { cls: string; text: string } {
  if (thread.status === 'CLOSED') return { cls: 'cv-st--dung', text: 'Đã đóng' };
  if (thread.status === 'SNOOZED') return { cls: 'cv-st--dung', text: `Tạm ẩn tới ${fmtTime(thread.snoozedUntil) || 'khi mở lại'}` };
  if (thread.assignedAgentId) {
    if (thread.assignedAgentId === meta?.me?.id) return { cls: 'cv-st--ok', text: 'Bạn đang giữ' };
    const name = meta?.nhanVien.find((n) => n.id === thread.assignedAgentId)?.name ?? 'Nhân viên';
    return { cls: 'cv-st--ok', text: `${name} đang giữ` };
  }
  if (thread.agentMode === 'PAUSED') return { cls: 'cv-st--wait', text: 'Trợ lý tạm dừng' };
  if (thread.agentMode === 'HUMAN') return { cls: 'cv-st--wait', text: 'Chờ nhân viên' };
  return { cls: 'cv-st--ai', text: 'Trợ lý đang trả lời' };
}

export function ThreadHeader({
  thread,
  meta,
  busy,
  menu,
  onBack,
  onToggleInfo,
  onAssign,
  onTakeover,
  onAgentMode,
  onToggleStatus,
  onStatus,
  onSnooze,
  onRemind,
  onTag,
  onCopyCode,
}: {
  thread: Thread;
  meta: HopThuMeta | null;
  busy: boolean;
  menu: ReturnType<typeof useMenu>;
  onBack: () => void;
  onToggleInfo: () => void;
  onAssign: (body: { unassign?: boolean; agentId?: string; nhomId?: number }, label: string) => void;
  onTakeover: () => void;
  onAgentMode: (mode: AgentMode, label: string) => void;
  onToggleStatus: () => void;
  onStatus: (status: ConvStatus, label: string) => void;
  onSnooze: () => void;
  onRemind: () => void;
  onTag: () => void;
  onCopyCode: () => void;
}) {
  const canWrite = meta?.me?.coGhi !== false;
  const meId = meta?.me?.id;
  const mine = Boolean(meId && thread.assignedAgentId === meId);
  const agentOn = thread.agentMode === 'AUTO' && !thread.assignedAgentId;
  const closed = thread.status === 'CLOSED' || thread.status === 'SNOOZED';
  const st = holder(thread, meta);
  const giveBack = () => onAgentMode('AUTO', 'Đã trả lại cho trợ lý');
  const pick = (run: () => void) => () => {
    menu.close();
    run();
  };

  return (
    <header className="cv-th__h">
      <button type="button" className="ms-btn ms-btn--ghost ag-vuong cv-back" aria-label="Quay lại danh sách" onClick={onBack}>
        <Icon name="back" />
      </button>
      <Avatar name={thread.contactName} src={thread.contactAvatar} />
      <div className="cv-th__meta">
        <b>{thread.contactName || `Hội thoại #${thread.id}`}</b>
        <small>
          <span className={`cv-st ${st.cls}`}>{st.text}</span>
          <span className="cv-th__kenh">
            <ChannelIcon type={thread.channel.type} />
            <span>{thread.channel.displayName || channelLabel(thread.channel.type)}</span>
          </span>
          {thread.zaloNicks && thread.zaloNicks.length >= 2 && (
            <span className="cv-nicks-badge">{thread.zaloNicks.length} nick</span>
          )}
        </small>
      </div>
      <div className="cv-act">
        {canWrite &&
          (mine ? (
            <button type="button" className="ms-btn ms-btn--sm" disabled={busy} onClick={giveBack}>
              Trả lại trợ lý
            </button>
          ) : (
            <button type="button" className="ms-btn ms-btn--sm ms-btn--primary" disabled={busy} onClick={onTakeover}>
              Tiếp quản
            </button>
          ))}
        <button
          type="button"
          ref={menu.trigger}
          className="ms-btn ms-btn--sm cv-nut-them"
          disabled={busy}
          onClick={menu.toggle}
          aria-haspopup="menu"
          aria-expanded={menu.open}
          aria-label="Giao cho và thao tác khác"
        >
          <span className="cv-gon">
            <Icon name="more" md />
          </span>
          <span className="cv-rong">Thao tác</span>
          <span className="cv-rong">
            <Icon name="chevronDown" />
          </span>
        </button>
        {menu.open && (
          <div ref={menu.popup} className="ms-menu cv-pop" role="menu">
            {canWrite && (
              <>
                {!mine && (
                  <button type="button" className="ms-menu__item" role="menuitem" onClick={() => onAssign({ agentId: meId }, 'Đã nhận hội thoại')}>
                    Nhận cho tôi
                  </button>
                )}
                {(meta?.me?.quanLy ? meta.nhanVien : [])
                  .filter((n) => n.id !== meId)
                  .map((n) => (
                    <button key={n.id} type="button" className="ms-menu__item" role="menuitem" onClick={() => onAssign({ agentId: n.id }, `Đã giao cho ${n.name}`)}>
                      Giao cho {n.name}
                    </button>
                  ))}
                {(meta?.nhom ?? []).map((g) => (
                  <button key={g.id} type="button" className="ms-menu__item" role="menuitem" onClick={() => onAssign({ nhomId: g.id }, `Đã giao cho nhóm ${g.ten}`)}>
                    Giao cho nhóm {g.ten}
                  </button>
                ))}
                {thread.assignedAgentId && (
                  <button type="button" className="ms-menu__item" role="menuitem" onClick={() => onAssign({ unassign: true }, 'Đã bỏ nhận hội thoại')}>
                    Bỏ giao
                  </button>
                )}
                <div className="ms-menu__sep" role="separator" />
                {agentOn && (
                  <button type="button" className="ms-menu__item" role="menuitem" onClick={pick(() => onAgentMode('PAUSED', 'Đã tạm dừng trợ lý'))}>
                    Tạm dừng trợ lý
                  </button>
                )}
                {!agentOn && !mine && (
                  <button type="button" className="ms-menu__item" role="menuitem" onClick={pick(giveBack)}>
                    Trả lại trợ lý
                  </button>
                )}
                <button type="button" className="ms-menu__item cv-gon" role="menuitem" onClick={pick(onToggleStatus)}>
                  {closed ? 'Mở lại hội thoại' : 'Đóng hội thoại'}
                </button>
                {thread.status !== 'PENDING' && (
                  <button type="button" className="ms-menu__item" role="menuitem" onClick={pick(() => onStatus('PENDING', 'Đã chuyển sang chờ khách trả lời'))}>
                    Chờ khách trả lời
                  </button>
                )}
                {thread.status === 'PENDING' && (
                  <button type="button" className="ms-menu__item" role="menuitem" onClick={pick(() => onStatus('OPEN', 'Đã chuyển sang đang mở'))}>
                    Thôi chờ khách
                  </button>
                )}
                <button type="button" className="ms-menu__item" role="menuitem" onClick={pick(onSnooze)}>
                  {thread.status === 'SNOOZED' ? 'Đổi giờ tạm ẩn' : 'Tạm ẩn'}
                </button>
                <div className="ms-menu__sep" role="separator" />
                <button type="button" className="ms-menu__item" role="menuitem" onClick={pick(onRemind)}>
                  Tạo nhắc hẹn
                </button>
                <button type="button" className="ms-menu__item" role="menuitem" onClick={pick(onTag)}>
                  Gắn thẻ
                </button>
              </>
            )}
            <button type="button" className="ms-menu__item" role="menuitem" onClick={pick(onCopyCode)}>
              Chép mã #{thread.id}
            </button>
            <button type="button" className="ms-menu__item cv-gon" role="menuitem" onClick={pick(onToggleInfo)}>
              Thông tin khách
            </button>
          </div>
        )}
        {canWrite && (
          <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost cv-rong" disabled={busy} onClick={onToggleStatus}>
            <Icon name={closed ? 'refresh' : 'check'} />
            <span>{closed ? 'Mở lại' : 'Đóng'}</span>
          </button>
        )}
        <button type="button" className="ms-btn ms-btn--ghost ag-vuong cv-rong cv-info-btn" aria-label="Thông tin khách" onClick={onToggleInfo}>
          <Icon name="info" />
        </button>
      </div>
    </header>
  );
}
