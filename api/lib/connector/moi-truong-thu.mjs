// Môi trường cho bộ kiểm tuân thủ: máy chủ thật, kho đưa vào, đồng hồ chỉnh được, lời gọi đi qua JSON như HTTP.
import { randomBytes } from 'node:crypto';
import { taoMayChu } from './may-chu.mjs';
import { docMa, maNgoai } from './giao-thuc.mjs';

export async function taoMoiTruong({ kho, dn = [1, 2], kenh = [101, 102], dong = null, batDau = Date.now() }) {
  let lech = 0; let hong = 0; const nhan = [];
  const now = () => batDau + lech;
  const s = taoMayChu({
    kho, now, biMatMa: 'bi-mat-thu-cho-bo-kiem-tuan-thu-32', phienBanThapNhat: '0.9.0', nhipHoiMs: 20,
    cho: (ms) => new Promise((ok) => { setTimeout(ok, Math.min(ms, 20)); }),
    nhanSuKien: async (tk, sk, { late, commandId }) => {
      if (hong > 0) { hong -= 1; throw new Error('hong co y'); }
      nhan.push({ type: sk.type, eventId: sk.eventId, late, commandId: commandId ? maNgoai('cc', commandId) : null, text: sk.data?.message?.text ?? null, tenantId: tk.tenantId });
    },
  });
  const cua = (i) => dn[i - 1];
  return {
    may: s, now, troi: (ms) => { lech += ms; },
    async gui({ method, path, headers, body }) {
      const r = await s.xuLy({ method, path, headers, body: Buffer.from(body ?? ''), ip: '10.0.0.1' });
      return { status: r.status, headers: r.headers, json: JSON.parse(JSON.stringify(r.body)) };
    },
    taoMa: async (i) => (await s.taoMaGhep({ tenantId: cua(i), userId: `u-${randomBytes(6).toString('hex')}` })).ma,
    xacNhan: (i, d, vanTay) => kho.xacNhanMay({ tenantId: cua(i), deviceId: docMa('cd', d), vanTay, now: now(), userId: 'u' }),
    thuHoi: (i, d) => kho.thuHoiMay({ tenantId: cua(i), deviceId: docMa('cd', d), now: now() }),
    async taoTaiKhoan(i, bat = true) {
      const id = await kho.taoTaiKhoan({ tenantId: cua(i), channelId: kenh[i - 1] + 1000 * Math.floor(Math.random() * 2_000_000), nenTang: 'ZALO_PERSONAL', ten: 'Nick thử' });
      if (bat) await kho.datBat({ tenantId: cua(i), accountId: id, bat: true, now: now() });
      return maNgoai('ca', id);
    },
    datBat: (i, a, bat) => kho.datBat({ tenantId: cua(i), accountId: docMa('ca', a), bat, now: now() }),
    async xepViec(i, a, { type, payload, songMs = 600_000 }) {
      return maNgoai('cc', await kho.xepViec({ tenantId: cua(i), accountId: docMa('ca', a), type, payload, hetHan: now() + songMs, khoa: randomBytes(12).toString('hex') }));
    },
    async viec(c) { const v = await kho.docViec(docMa('cc', c)); return { trangThai: v.trangThai, maTin: v.maTin }; },
    daNhan: async () => nhan, lamHong: (n) => { hong = n; }, baoTri: () => s.baoTri(),
    dong: dong ?? undefined,
  };
}
