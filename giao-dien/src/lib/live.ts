const TABLES = 'crm_tin_moi,crm_hoi_thoai,crm_hien_dien';
const MERGE_MS = 300;

/** Máy chủ đặt tên sự kiện («dk», «lai»), nên `onmessage` không bao giờ được gọi. */
export function followInbox({ onInbox, onPresence }: { onInbox: () => void; onPresence: (convId: number) => void }): () => void {
  const es = new EventSource(`/api/dash/su-kien?bang=${TABLES}`, { withCredentials: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const inbox = () => {
    timer ??= setTimeout(() => {
      timer = undefined;
      onInbox();
    }, MERGE_MS);
  };
  es.addEventListener('dk', (e) => {
    let ev: { bang?: string; khoa?: string };
    try {
      ev = JSON.parse((e as MessageEvent<string>).data) as typeof ev;
    } catch {
      return;
    }
    if (ev.bang === 'crm_hien_dien') onPresence(Number(ev.khoa));
    else inbox();
  });
  es.addEventListener('lai', inbox);
  return () => {
    clearTimeout(timer);
    es.close();
  };
}

/** Báo cho khung chat đang mở biết đồng nghiệp vừa vào, vừa rời hoặc đang soạn. */
export const PRESENCE_EVENT = 'agent:presence';
