import { useId, useState, type ReactNode } from 'react';
import { Icon } from '../Icons';

export type MauTinhTrang = 'ok' | 'bad' | 'wait' | 'skip';

export type Toast = (loai: 'ok' | 'bad' | 'wait', chu: string) => void;

export function The({ ten, phu, lop = '', nut, children }: { ten: string; phu?: string; lop?: string; nut?: ReactNode; children: ReactNode }) {
  return (
    <section className={`kn-the ${lop}`.trim()} aria-label={ten}>
      <header>
        <div>
          <h2>{ten}</h2>
          {phu && <p>{phu}</p>}
        </div>
        {nut}
      </header>
      {children}
    </section>
  );
}

/** Một dòng trên lưới cột chung: dấu, tên, tình trạng, công tắc Agent, nút mở chi tiết. */
export function Dong({
  dau,
  ten,
  phu,
  mau,
  chu,
  agent,
  can = false,
  nut,
  mo,
  onMo,
  children,
}: {
  dau: ReactNode;
  ten: string;
  phu: string;
  mau: MauTinhTrang;
  chu: string;
  agent?: ReactNode;
  can?: boolean;
  nut?: ReactNode;
  mo: boolean;
  onMo: () => void;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <li data-mo={mo || undefined}>
      <div className="kn-dong" data-can={can || undefined}>
        <span className="kn-dau">{dau}</span>
        <div className="kn-ten">
          <b>{ten}</b>
          <small>{phu}</small>
        </div>
        <span className={`kn-tt kn-tt--${mau}`}>{chu}</span>
        <div className="kn-agent">{agent}</div>
        {nut ?? (
          <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost" aria-expanded={mo} aria-controls={id} aria-label={`Chi tiết ${ten}`} onClick={onMo}>
            <span>Chi tiết</span>
            <Icon name="chevronDown" />
          </button>
        )}
      </div>
      {mo && (
        <div className="kn-mo" id={id}>
          {children}
        </div>
      )}
    </li>
  );
}

export function GatAgent({ ten, bat, khoa, onDoi }: { ten: string; bat: boolean; khoa: boolean; onDoi: () => void }) {
  return (
    <>
      <span aria-hidden="true">Agent</span>
      <button type="button" className="p3-gat" role="switch" aria-checked={bat} aria-label={`Agent trả lời ${ten}`} disabled={khoa} onClick={onDoi}>
        <i />
      </button>
    </>
  );
}

export function HoiLai({ cau, dongY, busy, onDongY, onThoi }: { cau: string; dongY: string; busy: boolean; onDongY: () => void; onThoi: () => void }) {
  return (
    <div className="cn-hoi" role="group" aria-label={dongY}>
      <p>{cau}</p>
      <div className="kn-nut">
        <button type="button" className="ms-btn ms-btn--sm ms-btn--danger" disabled={busy} onClick={onDongY}>
          {dongY}
        </button>
        <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost" onClick={onThoi}>
          Giữ lại
        </button>
      </div>
    </div>
  );
}

/** Chạy một thao tác ghi: chặn bấm hai lần, báo kết quả, tải lại danh sách. */
export function useLuu(onToast: Toast, onXong: () => void) {
  const [busy, setBusy] = useState(false);
  const luu = async (viec: () => Promise<unknown>, ok: string, hong: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      await viec();
      if (ok) onToast('ok', ok);
      onXong();
      return true;
    } catch (e) {
      onToast('bad', e instanceof Error ? e.message : hong);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, luu };
}
