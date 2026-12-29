// Đồng hồ giả: thời gian chỉ đi khi gọi troi(). Mọi bộ hẹn chạy đúng thứ tự, giữa hai bộ hẹn cho các lời hứa chạy xong.
export function taoDongHoGia(batDau = Date.UTC(2026, 11, 24)) {
  let gio = batDau; let don = 0; let so = 0; const hen = new Map();
  const lang = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => { setImmediate(r); }); };
  return {
    now: () => Math.round(gio), mono: () => don, lang,
    cho: (ms, signal) => new Promise((ok) => {
      if (signal?.aborted) return ok();
      const id = (so += 1); const xong = () => { hen.delete(id); signal?.removeEventListener('abort', xong); ok(); };
      hen.set(id, { luc: don + Math.max(0, ms), id, xong }); signal?.addEventListener('abort', xong, { once: true });
    }),
    async troi(ms) {
      const den = don + ms;
      await lang();
      for (;;) {
        let ke = null;
        for (const h of hen.values()) if (h.luc <= den && (!ke || h.luc < ke.luc || (h.luc === ke.luc && h.id < ke.id))) ke = h;
        if (!ke) break;
        gio += ke.luc - don; don = Math.max(don, ke.luc); ke.xong(); await lang();
      }
      gio += den - don; don = den;
    },
    /** Máy ngủ: đồng hồ tường nhảy, đồng hồ đơn điệu và bộ hẹn đứng yên. */
    ngu(ms) { gio += ms; },
  };
}
