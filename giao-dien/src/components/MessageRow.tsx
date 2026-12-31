import type { ReactNode } from 'react';
import { fmtTime } from '../lib/inbox-time';
import type { MessageItem, ViSaoRes } from '../lib/types';
import { Attachments } from './Attachments';
import { Icon } from './Icons';

/** Tin không có chữ lẫn tệp hiện được vẫn phải có nội dung, để bong bóng không rỗng. */
function Body({ m, onLoad }: { m: MessageItem; onLoad: () => void }) {
  if (m.thuHoi) return <span>(Tin đã thu hồi)</span>;
  return (
    <>
      {(m.text || !m.attachments?.length) && <span>{m.text || 'Tệp đính kèm'}</span>}
      <Attachments list={m.attachments} text={m.text} thoai={m.thoai} onLoad={onLoad} />
    </>
  );
}

function Why({ trace, onOpen }: { trace: ViSaoRes | 'loi' | 'dang-tai' | undefined; onOpen: () => void }) {
  return (
    <details
      className="p3-vs"
      onToggle={(e) => {
        if (e.currentTarget.open) onOpen();
      }}
    >
      <summary>
        <Icon name="chevronRight" />
        <b>Vì sao trả lời vậy?</b>
      </summary>
      <div className="p3-vs__than">
        {trace === 'dang-tai' && <span>Đang tải dấu vết…</span>}
        {trace === 'loi' && <span>Chưa có dấu vết cho tin này.</span>}
        {trace && typeof trace === 'object' && (
          <dl className="op-kv">
            <dt>Lý do</dt>
            <dd>{trace.lyDo || trace.tomTat || 'Trả lời theo kiến thức của workspace.'}</dd>
            {trace.luat && (
              <>
                <dt>Luật</dt>
                <dd>{typeof trace.luat === 'string' ? trace.luat : trace.luat.ten || '—'}</dd>
              </>
            )}
          </dl>
        )}
      </div>
    </details>
  );
}

export interface MessageRowProps {
  m: MessageItem;
  customer: string;
  group: boolean;
  /** Tên người gửi, dùng cho trình đọc màn hình ở ô chọn. */
  name: string;
  picked: boolean | null;
  flash: boolean;
  deleting: boolean;
  trace: ViSaoRes | 'loi' | 'dang-tai' | undefined;
  onTrace: () => void;
  onPick: () => void;
  onQuote?: () => void;
  onMenu: (anchor: HTMLElement) => void;
  onJump: (msgId: string) => void;
  onLoad: () => void;
  /** Dòng «Gửi chưa thành công» kèm nút gửi lại. */
  failed?: ReactNode;
}

export function MessageRow({ m, customer, group, name, picked, flash, deleting, trace, onTrace, onPick, onQuote, onMenu, onJump, onLoad, failed }: MessageRowProps) {
  const own = m.isInternal || m.direction === 'OUT';
  const quoted = m.traLoi;
  const quote = quoted && (
    <button type="button" className="ht-trich" onClick={() => onJump(quoted.id)}>
      <b>{quoted.direction === 'IN' ? customer : 'Bên mình'}</b>
      <span>{quoted.tomTat || 'Tệp đính kèm'}</span>
    </button>
  );
  const foot = (
    <small className="ht-chan">
      <span>{fmtTime(m.sentAt)}</span>
      {m.ghim && (
        <span className="ht-dau">
          <Icon name="pin" />
          Đã ghim
        </span>
      )}
      {m.danhDau && (
        <span className="ht-dau">
          <Icon name="star" />
          Đánh dấu
        </span>
      )}
      {deleting && <span role="status">Đang xoá trên Zalo…</span>}
    </small>
  );

  let bubble: ReactNode;
  if (m.isInternal) {
    bubble = (
      <div className="cv-note">
        <span className="cv-who">
          <Icon name="note" />
          <span>Ghi chú nội bộ{m.agentName ? ` · ${m.agentName}` : ''}</span>
        </span>
        <span>{m.text}</span>
        <Attachments list={m.attachments} text={m.text} thoai={m.thoai} onLoad={onLoad} />
        {foot}
      </div>
    );
  } else if (m.direction === 'IN') {
    bubble = (
      <div className="cv-m">
        {group && m.senderName && (
          <span className="cv-who">
            <Icon name="user" />
            <span>{m.senderName}</span>
          </span>
        )}
        {quote}
        <Body m={m} onLoad={onLoad} />
        {foot}
      </div>
    );
  } else if (m.isBot) {
    bubble = (
      <div className="p3-ai">
        <div className="cv-m cv-m--ai">
          <span className="cv-who">
            <Icon name="bot" />
            <span>{m.agentName || 'Trợ lý tự động'}</span>
          </span>
          {quote}
          <Body m={m} onLoad={onLoad} />
          {foot}
        </div>
        <Why trace={trace} onOpen={onTrace} />
      </div>
    );
  } else {
    bubble = (
      <div className={`cv-m cv-m--me${m.deliveryStatus === 'FAILED' ? ' cv-m--fail' : ''}`}>
        {quote}
        <Body m={m} onLoad={onLoad} />
        {foot}
        {failed}
      </div>
    );
  }

  return (
    <div className={`ht-tin${own ? ' ht-tin--me' : ''}${flash ? ' is-flash' : ''}${picked ? ' is-chon' : ''}`} data-tin={m.id}>
      {picked !== null && (
        <label className="ht-o">
          <input type="checkbox" checked={picked} onChange={onPick} aria-label={`Chọn tin của ${name} lúc ${fmtTime(m.sentAt)}`} />
        </label>
      )}
      {bubble}
      {picked === null && (
        <div className="ht-cc">
          {onQuote && (
            <button type="button" className="ms-btn ms-btn--ghost ag-vuong" aria-label={`Trả lời tin của ${name}`} title="Trả lời" onClick={onQuote}>
              <Icon name="reply" />
            </button>
          )}
          <button
            type="button"
            className="ms-btn ms-btn--ghost ag-vuong"
            aria-label={`Thao tác với tin của ${name}`}
            aria-haspopup="menu"
            title="Thao tác khác"
            onClick={(e) => onMenu(e.currentTarget)}
          >
            <Icon name="more" />
          </button>
        </div>
      )}
    </div>
  );
}
