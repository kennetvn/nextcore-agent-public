import { useEffect, useId, useState } from 'react';
import { makeClientId } from '../lib/composer';
import { listHopThu, replyConv } from '../lib/crm-api';
import { HOTKEYS, hotkeysOn, setHotkeysOn } from '../lib/hotkeys';
import { deleteChoices, forwardText, REMINDER_MAX, reminderText, runBulk, type DeleteWay } from '../lib/inbox-actions';
import { createTask, listAssignees, snoozeConv, teachWrongAnswer } from '../lib/inbox-api';
import { fromInputVN, reminderPresets, snoozePresets, toInputVN, type TimePreset } from '../lib/inbox-time';
import type { ConvItem, MessageItem } from '../lib/types';
import { Avatar } from './Avatar';
import { Dialog } from './Dialog';

const say = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function Quoted({ name, text, onPick }: { name: string; text: string; onPick?: () => void }) {
  return (
    <blockquote className="ht-trich ht-trich--hop" onPointerUp={onPick}>
      <b>{name}</b>
      <span>{text || 'Tệp đính kèm'}</span>
    </blockquote>
  );
}

/** Gửi và tự báo lỗi ngay trong hộp, vì thông báo nổi nằm dưới hộp. */
function useSubmit(run: () => Promise<void>, fallback: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    setBusy(true);
    setError(null);
    void run().catch((e) => {
      setError(say(e, fallback));
      setBusy(false);
    });
  };
  return { busy, error, submit };
}

// ── Xoá, thu hồi ──

export function DeleteDialog({ msgs, channelType, nameOf, onClose, onConfirm }: {
  msgs: MessageItem[];
  channelType: string;
  nameOf: (m: MessageItem) => string;
  onClose: () => void;
  onConfirm: (way: DeleteWay) => void;
}) {
  const choices = deleteChoices(msgs, channelType);
  const [way, setWay] = useState<DeleteWay | undefined>(() => (choices.find((c) => !c.blocked) ?? choices[0])?.way);
  const [first] = msgs;
  return (
    <Dialog
      title={msgs.length > 1 ? `Xoá ${msgs.length} tin đã chọn?` : 'Xoá tin này?'}
      submitText={way === 'THU_HOI' ? 'Thu hồi' : 'Xoá'}
      danger
      disabled={!way || Boolean(choices.find((c) => c.way === way)?.blocked)}
      onClose={onClose}
      onSubmit={() => way && onConfirm(way)}
    >
      {msgs.length === 1 && first && <Quoted name={nameOf(first)} text={first.text} />}
      <div className="ht-lua" role="radiogroup" aria-label="Cách xoá">
        {choices.map((c) => (
          <label key={c.way} className="ht-lua__i">
            <input type="radio" name="cach-xoa" checked={way === c.way} disabled={Boolean(c.blocked)} onChange={() => setWay(c.way)} />
            <span>
              <b>{c.label}</b>
              <small>{c.blocked ?? c.hint}</small>
            </span>
          </label>
        ))}
      </div>
    </Dialog>
  );
}

// ── Chuyển tiếp ──

export function ForwardDialog({ msgs, tenantId, channelId, fromConvId, nameOf, onClose, onSent }: {
  msgs: MessageItem[];
  tenantId: number;
  channelId: number;
  fromConvId: number;
  nameOf: (m: MessageItem) => string;
  onClose: () => void;
  onSent: (count: number) => void;
}) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<ConvItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Map<number, string>>(new Map());
  const text = forwardText(msgs);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      void listHopThu({ tenant: tenantId, channelId, q: q.trim() || undefined, limit: 20 })
        .then((r) => {
          if (stale) return;
          setList(r.items.filter((c) => c.id !== fromConvId));
          setLoadError(null);
        })
        .catch((e) => {
          if (!stale) setLoadError(say(e, 'Chưa tải được danh sách'));
        });
    }, q ? 300 : 0);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q, tenantId, channelId, fromConvId]);

  const { busy, error, submit } = useSubmit(async () => {
    const res = await runBulk([...picked.keys()], (id) => replyConv(id, text, makeClientId()));
    if (!res.failed.length) return onSent(res.ok.length);
    setPicked(new Map(res.failed.map((f) => [f.id, picked.get(f.id) ?? `#${f.id}`])));
    throw new Error(`Đã gửi ${res.ok.length}, còn ${res.failed.length} nơi chưa gửi được: ${res.failed[0]?.message}`);
  }, 'Chưa chuyển tiếp được');

  const toggle = (c: ConvItem) => {
    const next = new Map(picked);
    if (!next.delete(c.id)) next.set(c.id, c.contactName || `Hội thoại #${c.id}`);
    setPicked(next);
  };

  const [first] = msgs;
  return (
    <Dialog
      title={msgs.length > 1 ? `Chuyển tiếp ${msgs.length} tin` : 'Chuyển tiếp tin'}
      submitText={picked.size > 1 ? `Gửi tới ${picked.size} nơi` : 'Gửi'}
      disabled={!picked.size || !text}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={submit}
    >
      {first && <Quoted name={msgs.length > 1 ? `${msgs.length} tin` : nameOf(first)} text={text} />}
      <input
        className="ms-input"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Tìm tên khách hoặc nhóm"
        aria-label="Tìm nơi nhận"
      />
      {picked.size > 0 && (
        <div className="cv-chips" aria-label="Nơi nhận đã chọn">
          {[...picked].map(([id, name]) => (
            <button
              key={id}
              type="button"
              className="dx-stat"
              aria-label={`Bỏ chọn ${name}`}
              onClick={() => setPicked(new Map([...picked].filter(([k]) => k !== id)))}
            >
              {name} ×
            </button>
          ))}
        </div>
      )}
      <div className="ht-ds" aria-busy={list === null && !loadError ? 'true' : undefined}>
        {loadError && <p className="ms-field__error">{loadError}</p>}
        {!loadError && list === null && [0, 1, 2].map((i) => <span key={i} className="ms-skel ag-skel-w90 ag-skel-h24" />)}
        {!loadError && list?.length === 0 && <p className="p3-ghi">Không có hội thoại nào khác khớp ở kênh này.</p>}
        {list?.map((c) => (
          <label key={c.id} className="ht-ds__i">
            <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c)} />
            <Avatar name={c.contactName} src={c.contactAvatar} />
            <span>{c.contactName || `Hội thoại #${c.id}`}</span>
          </label>
        ))}
      </div>
      <p className="ms-field__hint">Chỉ gửi được trong cùng kênh. Ảnh và tệp được gửi dưới dạng đường dẫn.</p>
    </Dialog>
  );
}

// ── Chọn giờ dùng chung cho nhắc hẹn và tạm ẩn ──

function TimeChoice({ name, presets, value, onChange, custom, onCustom }: {
  name: string;
  presets: TimePreset[];
  value: string;
  onChange: (key: string) => void;
  custom: string;
  onCustom: (v: string) => void;
}) {
  return (
    <>
      <div className="ht-gio" role="radiogroup" aria-label={name}>
        {[...presets, { key: 'khac', label: 'Chọn giờ khác' }].map((p) => (
          <button key={p.key} type="button" role="radio" aria-checked={value === p.key} className="dx-stat" onClick={() => onChange(p.key)}>
            {p.label}
          </button>
        ))}
      </div>
      {value === 'khac' && (
        <input
          className="ms-input"
          type="datetime-local"
          value={custom}
          min={toInputVN(Date.now())}
          onChange={(e) => onCustom(e.target.value)}
          aria-label={`${name}, giờ Việt Nam`}
        />
      )}
    </>
  );
}

function useTimeChoice(build: (now: number) => TimePreset[]) {
  const [presets] = useState(() => build(Date.now()));
  const [value, setValue] = useState(presets[0]?.key ?? 'khac');
  const [custom, setCustom] = useState(() => toInputVN(Date.now() + 2 * 3_600_000));
  return {
    props: { presets, value, onChange: setValue, custom, onCustom: setCustom },
    read(): string {
      const now = Date.now();
      const at = value === 'khac' ? fromInputVN(custom) : (presets.find((p) => p.key === value)?.at(now) ?? NaN);
      if (!Number.isFinite(at)) throw new Error('Chọn ngày và giờ');
      if (at <= now) throw new Error('Giờ này đã qua, hãy chọn giờ khác');
      return new Date(at).toISOString();
    },
  };
}

export function ReminderDialog({ convId, msg, name, meId, onClose, onSaved }: {
  convId: number;
  msg: MessageItem | null;
  name: string;
  meId: string | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(() => reminderText(name, msg));
  const [people, setPeople] = useState<{ userId: string; name: string }[]>([]);
  const [who, setWho] = useState(meId ?? '');
  const time = useTimeChoice(reminderPresets);

  useEffect(() => {
    void listAssignees(convId).then(setPeople).catch(() => {});
  }, [convId]);

  const { busy, error, submit } = useSubmit(async () => {
    await createTask({ noiDung: text.trim(), hanLuc: time.read(), conversationId: convId, ...(who ? { nguoiPhuTrachId: who } : {}) });
    onSaved();
  }, 'Chưa tạo được nhắc hẹn');

  return (
    <Dialog title="Tạo nhắc hẹn" submitText="Tạo nhắc" disabled={!text.trim()} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <div className="ms-field">
        <label className="ms-field__label" htmlFor={`${id}-t`}>
          Nội dung
        </label>
        <textarea id={`${id}-t`} className="ms-textarea" rows={3} maxLength={REMINDER_MAX} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <TimeChoice name="Nhắc lúc" {...time.props} />
      {people.length > 1 && (
        <div className="ms-field">
          <label className="ms-field__label" htmlFor={`${id}-n`}>
            Nhắc ai
          </label>
          <select id={`${id}-n`} className="ms-select" value={who} onChange={(e) => setWho(e.target.value)}>
            {people.map((p) => (
              <option key={p.userId} value={p.userId}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </Dialog>
  );
}

export function SnoozeDialog({ convId, onClose, onSaved }: { convId: number; onClose: () => void; onSaved: () => void }) {
  const time = useTimeChoice(snoozePresets);
  const { busy, error, submit } = useSubmit(async () => {
    await snoozeConv(convId, time.read());
    onSaved();
  }, 'Chưa tạm ẩn được');
  return (
    <Dialog title="Tạm ẩn hội thoại" submitText="Tạm ẩn" busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <p className="ms-dialog__body">Hội thoại tự mở lại khi tới giờ, hoặc ngay khi khách nhắn tiếp.</p>
      <TimeChoice name="Ẩn tới" {...time.props} />
    </Dialog>
  );
}

// ── Dạy trợ lý ──

export function WrongAnswerDialog({ msg, onClose, onSaved }: { msg: MessageItem; onClose: () => void; onSaved: () => void }) {
  const id = useId();
  const [right, setRight] = useState('');
  const [wrong, setWrong] = useState('');
  const { busy, error, submit } = useSubmit(async () => {
    if (!msg.text.toLowerCase().includes(wrong.trim().toLowerCase())) throw new Error('Chỗ sai phải là chữ có trong câu trả lời');
    await teachWrongAnswer(msg.id, right.trim(), wrong.trim());
    onSaved();
  }, 'Chưa lưu được câu đúng');
  return (
    <Dialog title="Trả lời này sai" submitText="Lưu câu đúng" disabled={right.trim().length < 3 || !wrong.trim()} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <Quoted
        name={msg.agentName || 'Trợ lý'}
        text={msg.text}
        onPick={() => {
          const picked = getSelection()?.toString().trim();
          if (picked && msg.text.includes(picked)) setWrong(picked);
        }}
      />
      <div className="ms-field">
        <label className="ms-field__label" htmlFor={`${id}-s`}>
          Chỗ sai, bôi đen ở câu trên hoặc gõ lại
        </label>
        <input id={`${id}-s`} className="ms-input" value={wrong} onChange={(e) => setWrong(e.target.value)} />
      </div>
      <div className="ms-field">
        <label className="ms-field__label" htmlFor={`${id}-d`}>
          Câu đúng
        </label>
        <textarea id={`${id}-d`} className="ms-textarea" rows={3} value={right} onChange={(e) => setRight(e.target.value)} />
      </div>
      <p className="ms-field__hint">Câu đúng được lưu thành bản nháp. Trợ lý chỉ dùng sau khi bạn duyệt.</p>
    </Dialog>
  );
}

// ── Phím tắt ──

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const [on, setOn] = useState(hotkeysOn);
  return (
    <Dialog title="Phím tắt" onClose={onClose}>
      <dl className="ht-phim">
        {HOTKEYS.map((h) => (
          <div key={h.key}>
            <dt>
              <kbd>{h.key.toUpperCase()}</kbd>
            </dt>
            <dd>{h.label}</dd>
          </div>
        ))}
        <div>
          <dt>
            <kbd>Ctrl K</kbd>
          </dt>
          <dd>Tìm từ bất kỳ đâu</dd>
        </div>
        <div>
          <dt>
            <kbd>Esc</kbd>
          </dt>
          <dd>Thoát chọn nhiều, bỏ trích dẫn</dd>
        </div>
      </dl>
      <label className="cn-tick">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked);
            setHotkeysOn(e.target.checked);
          }}
        />
        <span>Bật phím tắt một chữ trên máy này</span>
      </label>
    </Dialog>
  );
}
