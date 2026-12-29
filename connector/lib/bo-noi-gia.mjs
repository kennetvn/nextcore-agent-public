// Bộ nối giả để thử lõi: nói chuyện với connector/thu/nen-tang-gia.mjs, không gọi nền tảng thật nào.
// Hợp đồng bộ nối: tao({ accountId, nhan, log }) → { mo(), dong(), lam(loai, payload, { signal }) → { id } }.
//   nhan(tin) trả về khi tin đã nằm trên đĩa; chỉ sau đó mới được báo nền tảng là đã nhận.
//   lam() ném LoiChuaGui khi CHẮC CHẮN chưa gửi; mọi lỗi khác lõi coi là không rõ.
import { setTimeout as cho } from 'node:timers/promises';

export class LoiChuaGui extends Error { chuaGui = true; }

export function boNoiGia(goc) {
  return function tao({ accountId, nhan, log }) {
    let ac = null; let chay = null;
    const goi = async (duong, than, signal) => {
      const r = await fetch(`${goc}/${accountId}/${duong}`, { method: than ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: than ? JSON.stringify(than) : undefined, signal });
      const j = await r.json();
      if (r.status === 422) throw new LoiChuaGui(j.error);
      if (!r.ok) throw new Error(`HTTP_${r.status}`);
      return j;
    };
    async function vong(signal) {
      while (!signal.aborted) {
        try {
          const { tin } = await goi('nhan?cho=5', null, signal);
          for (const t of tin) {
            await nhan({
              type: t.tuMinh ? 'message.echo' : 'message.received', luc: t.luc,
              data: { thread: { id: t.thread, kind: 'direct' }, sender: { id: t.tuMinh ? accountId : t.thread, name: t.ten ?? null }, message: { id: t.id, text: t.text } },
            });
            await goi('da-nhan', { so: t.so }, signal);
          }
        } catch (e) {
          if (signal.aborted) return;
          log('canh-bao', 'nen-tang-gia', { loi: e.cause?.code ?? e.name });
          await cho(500, null, { signal }).catch(() => {});
        }
      }
    }
    return {
      async mo() { ac = new AbortController(); chay = vong(ac.signal); },
      async dong() { ac?.abort(); await chay; },
      async lam(loai, payload, { signal }) {
        if (loai !== 'message.send') throw new LoiChuaGui('UNSUPPORTED');
        return goi('gui', { thread: payload.thread_id, text: payload.text }, signal);
      },
    };
  };
}
