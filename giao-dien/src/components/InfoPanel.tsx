import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { describeActivity } from '../lib/activity';
import { BAN } from '../lib/ban';
import {
  addCustomerTag,
  changeConvTag,
  createConvTag,
  getCustomerTags,
  listTasks,
  removeCustomerTag,
  updateTask,
} from '../lib/inbox-api';
import { fmtTime } from '../lib/inbox-time';
import { nhanGiaiDoan, tachEmail } from '../lib/nhan';
import type { ActivityItem, CustomerTag, HopThuMeta, TagRef, TaskItem, ThreadDetailRes } from '../lib/types';
import { channelLabel, Icon } from './Icons';
import { TagEditor } from './TagEditor';

type Thread = ThreadDetailRes['hoiThoai'];

const TASK_LABEL: Record<TaskItem['trangThai'], string> = { MOI: 'Chưa làm', DANG_LAM: 'Đang làm', XONG: 'Đã xong' };
const LOG_SHOWN = 8;

function Tasks({ convId, version, canWrite, onAdd, onError }: {
  convId: number;
  version: number;
  canWrite: boolean;
  onAdd: () => void;
  onError: (message: string) => void;
}) {
  const [items, setItems] = useState<TaskItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    let stale = false;
    void listTasks(convId)
      .then((r) => {
        if (stale) return;
        setItems(r.items);
        setFailed(false);
      })
      .catch(() => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [convId]);
  useEffect(() => load(), [load, version]);

  const change = async (t: TaskItem, trangThai: TaskItem['trangThai']) => {
    try {
      const { item } = await updateTask(t.id, { trangThai });
      setItems((list) => list?.map((x) => (x.id === t.id ? { ...x, ...item } : x)) ?? null);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Chưa đổi được trạng thái việc');
    }
  };

  const open = items?.filter((t) => t.trangThai !== 'XONG') ?? [];
  const done = items?.filter((t) => t.trangThai === 'XONG') ?? [];
  const row = (t: TaskItem) => (
    <li key={t.id} className="cv-nt">
      <span>{t.noiDung}</span>
      <small className={t.quaHan ? 'ht-tre' : undefined}>
        {t.hanLuc ? `${t.quaHan ? 'Quá hạn từ' : 'Hạn'} ${fmtTime(t.hanLuc)}` : 'Không có hạn'}
        {t.nguoiPhuTrach ? ` · ${t.nguoiPhuTrach.ten}` : ''}
      </small>
      <select
        className="ms-select"
        aria-label={`Trạng thái việc: ${t.noiDung}`}
        value={t.trangThai}
        disabled={!canWrite}
        onChange={(e) => void change(t, e.target.value as TaskItem['trangThai'])}
      >
        {(Object.keys(TASK_LABEL) as TaskItem['trangThai'][]).map((k) => (
          <option key={k} value={k}>
            {TASK_LABEL[k]}
          </option>
        ))}
      </select>
    </li>
  );

  return (
    <div>
      <h4>
        <span>Việc và nhắc hẹn</span>
        {canWrite && (
          <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm ht-day" onClick={onAdd}>
            Thêm
          </button>
        )}
      </h4>
      {failed && (
        <p className="p3-ghi">
          Chưa tải được việc.{' '}
          <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm" onClick={load}>
            Thử lại
          </button>
        </p>
      )}
      {!failed && items === null && <span className="ms-skel ag-skel-w90 ag-skel-h24" />}
      {!failed && items !== null && open.length === 0 && <p className="p3-ghi">Không có việc nào đang chờ.</p>}
      {open.length > 0 && <ul className="cv-nts ht-ul">{open.map(row)}</ul>}
      {done.length > 0 && (
        <details className="ht-gap">
          <summary>
            <Icon name="chevronRight" />
            Đã xong ({done.length})
          </summary>
          <ul className="cv-nts ht-ul">{done.map(row)}</ul>
        </details>
      )}
    </div>
  );
}

function Log({ items, meta }: { items: ActivityItem[] | null; meta: HopThuMeta | null }) {
  const [all, setAll] = useState(false);
  const ctx = { meId: meta?.me?.id, staff: meta?.nhanVien, tags: meta?.the };
  return (
    <div>
      <h4>Nhật ký</h4>
      {items === null && <span className="ms-skel ag-skel-w90 ag-skel-h24" />}
      {items?.length === 0 && <p className="p3-ghi">Chưa có thao tác nào.</p>}
      {items && items.length > 0 && (
        <ol className="ht-nk">
          {(all ? items : items.slice(0, LOG_SHOWN)).map((a) => (
            <li key={a.id}>
              <span>{describeActivity(a, ctx)}</span>
              <time dateTime={a.luc}>{fmtTime(a.luc)}</time>
            </li>
          ))}
        </ol>
      )}
      {items && items.length > LOG_SHOWN && (
        <button type="button" className="ms-btn ms-btn--ghost ms-btn--sm" onClick={() => setAll(!all)}>
          {all ? 'Thu gọn' : `Xem cả ${items.length} mục`}
        </button>
      )}
    </div>
  );
}

function CustomerTags({ contactId, canWrite, onCatalog, onError }: {
  contactId: number;
  canWrite: boolean;
  onCatalog: (all: TagRef[]) => void;
  onError: (message: string) => void;
}) {
  const [data, setData] = useState<{ items: CustomerTag[]; tatCa: TagRef[] } | null>(null);
  const catalog = useRef(onCatalog);
  catalog.current = onCatalog;
  const load = useCallback(
    () =>
      getCustomerTags(contactId).then((r) => {
        setData(r);
        catalog.current(r.tatCa);
      }),
    [contactId],
  );
  useEffect(() => {
    setData(null);
    void load().catch(() => {});
  }, [load]);
  if (!data) return null;
  return (
    <TagEditor
      title="Thẻ của khách"
      tags={data.items}
      all={data.tatCa}
      canWrite={canWrite}
      onAdd={(tagId) => addCustomerTag(contactId, { tagId }).then(load)}
      onCreate={(ten) => addCustomerTag(contactId, { ten }).then(load)}
      onRemove={(tagId) => removeCustomerTag(contactId, tagId).then(load)}
      onError={onError}
    />
  );
}

interface Props {
  thread: Thread | null;
  meta: HopThuMeta | null;
  log: ActivityItem[] | null;
  canWrite: boolean;
  tagSignal: number;
  taskVersion: number;
  onClose: () => void;
  onCopyCode: () => void;
  onAddTask: () => void;
  /** Thẻ đổi: tải lại hội thoại, danh sách và danh mục thẻ. */
  onTagsChanged: () => Promise<void>;
  /** Danh mục thẻ mới nhất; máy chủ gieo bộ thẻ mặc định khi mở hồ sơ khách lần đầu. */
  onCatalog: (all: TagRef[]) => void;
  onError: (message: string) => void;
}

export function InfoPanel({ thread, meta, log, canWrite, tagSignal, taskVersion, onClose, onCopyCode, onAddTask, onTagsChanged, onCatalog, onError }: Props) {
  return (
    <aside className="cv-info" aria-label="Thông tin khách hàng">
      <div>
        <h4>
          <span>Thông tin khách</span>
          <button type="button" className="ms-btn ms-btn--ghost ag-vuong cv-info__x" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </h4>
        {thread ? (
          <dl className="op-kv">
            <dt>Tên</dt>
            <dd>{thread.contactName || '—'}</dd>
            <dt>SĐT</dt>
            <dd className="ms-mono">{thread.hoSo?.phone || '—'}</dd>
            <dt>Email</dt>
            <dd className="ag-email">
              {thread.hoSo?.email
                ? tachEmail(thread.hoSo.email).map((part, i) => (
                    <Fragment key={i}>
                      {i > 0 && <wbr />}
                      {part}
                    </Fragment>
                  ))
                : '—'}
            </dd>
            <dt>Kênh</dt>
            <dd>{channelLabel(thread.channel.type)}</dd>
            {BAN.hoSoKhach && (
              <>
                <dt>Giai đoạn</dt>
                <dd>{nhanGiaiDoan(thread.hoSo?.giaiDoan)}</dd>
              </>
            )}
            <dt>Mã</dt>
            <dd className="ht-ma">
              <code>#{thread.id}</code>
              <button type="button" className="ht-go" aria-label="Chép mã hội thoại" onClick={onCopyCode}>
                <Icon name="copy" />
              </button>
            </dd>
          </dl>
        ) : (
          <p className="p3-ghi">Chọn một hội thoại để xem hồ sơ khách.</p>
        )}
      </div>
      {thread && (
        <Fragment key={thread.id}>
          <TagEditor
            title="Thẻ hội thoại"
            tags={thread.tags}
            all={meta?.the ?? []}
            canWrite={canWrite}
            openSignal={tagSignal}
            onAdd={(tagId) => changeConvTag(thread.id, 'add', tagId).then(onTagsChanged)}
            onCreate={(name) => createConvTag(thread.id, name).then(onTagsChanged)}
            onRemove={(tagId) => changeConvTag(thread.id, 'remove', tagId).then(onTagsChanged)}
            onError={onError}
          />
          {BAN.hoSoKhach && thread.hoSo && <CustomerTags contactId={thread.hoSo.contactId} canWrite={canWrite} onCatalog={onCatalog} onError={onError} />}
          {thread.hoSo?.note && (
            <div>
              <h4>Ghi chú khách</h4>
              <div className="cv-nt">{thread.hoSo.note}</div>
            </div>
          )}
          <Tasks convId={thread.id} version={taskVersion} canWrite={canWrite} onAdd={onAddTask} onError={onError} />
          <Log items={log} meta={meta} />
        </Fragment>
      )}
    </aside>
  );
}
