import type { TabAgent } from '../lib/types';
import { Icon } from './Icons';

export interface SetupState {
  hasData: boolean;
  hasChannel: boolean;
  agentOn: boolean;
}

export const isSetupDone = (s: SetupState) => s.hasData && s.hasChannel && s.agentOn;

export function InboxSetup({ state, onNavigate }: { state: SetupState; onNavigate: (tab: TabAgent, subTab?: 'san-pham') => void }) {
  const steps = [
    { done: state.hasData, title: 'Thêm sản phẩm', body: 'Agent tra tên và giá ở đây để trả lời khách.', action: 'Thêm sản phẩm', go: () => onNavigate('du-lieu', 'san-pham') },
    { done: state.hasChannel, title: 'Mở kênh nhắn tin', body: 'Web chat có sẵn, nhắn thử ở trang /thu.', action: 'Xem kênh', go: () => onNavigate('ket-noi') },
    { done: state.agentOn, title: 'Bật Agent', body: 'Bật kênh để Agent trả lời khách.', action: 'Bật Agent', go: () => onNavigate('ket-noi') },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <section className="op-the" aria-label="Bắt đầu">
      <header>
        <span className="p3-kn__t">
          <Icon name="bot" />
          <h3>Ba bước để Agent trả lời khách</h3>
        </span>
        <span className="p3-kn__p">
          <span className="ms-pill ms-pill--skip">{steps.filter((s) => s.done).length}/3 bước xong</span>
        </span>
      </header>
      <div className="p3-kn__b">
        <ol className="st-list">
          {steps.map((s, i) => (
            <li key={s.title} aria-current={i === current ? 'step' : undefined}>
              <span className={`st-num${s.done ? ' is-done' : ''}`} aria-hidden="true">
                {s.done ? <Icon name="check" /> : i + 1}
              </span>
              <span className="st-text">
                <b>{s.title}</b>
                <small>{s.body}</small>
              </span>
              {s.done ? (
                <span className="ms-pill ms-pill--ok">Đã xong</span>
              ) : (
                <button type="button" className={`ms-btn ms-btn--sm${i === current ? ' ms-btn--primary' : ''}`} onClick={s.go}>
                  {s.action}
                </button>
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
