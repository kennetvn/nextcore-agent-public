// Máy chủ Connector thật (may-chu.mjs) trên kho trong bộ nhớ, kèm nền tảng giả, ở cổng trống của 127.0.0.1. Đếm được mất và đôi.
import { createServer } from 'node:http';
import { setTimeout as cho } from 'node:timers/promises';
import { taoMayChu } from '../../api/lib/connector/may-chu.mjs';
import { taoKhoBoNho } from '../../api/lib/connector/kho-bo-nho.mjs';
import { docMa, maNgoai } from '../../api/lib/connector/giao-thuc.mjs';
import { taoNenTang } from './nen-tang-gia.mjs';

const nghe = (sv) => new Promise((ok) => { sv.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${sv.address().port}`)); });

export async function moMayChuGia() {
  const kho = taoKhoBoNho({ giaoLaiMs: 400 }); const nhan = []; const nt = taoNenTang(); const urlNt = await nghe(nt.may); const tinh = new Map(); let ca = null; let nick = null;
  // giao lại việc sau 0,4 giây thay vì 60 giây để mỗi vòng ngắn đều chạm vào đường khử trùng command_id
  const s = taoMayChu({ kho, biMatMa: 'x'.repeat(40), toiDaMoiPhut: 1e6, nhipHoiMs: 50, nhanSuKien: async (_t, sk) => { if (sk.type === 'message.received') nhan.push(sk.data.message.id); } });
  const sv = createServer(async (q, r) => {
    const ch = []; for await (const c of q) ch.push(c);
    if (q.url.startsWith('/connector/')) { const v = tinh.get(q.url); r.writeHead(v ? 200 : 404); return r.end(v ?? ''); }
    const ac = new AbortController(); r.on('close', () => ac.abort());
    const k = await s.xuLy({ method: q.method, path: q.url, headers: q.headers, body: Buffer.concat(ch), ip: '1', signal: ac.signal });
    if (!r.destroyed) { r.writeHead(k.status, { 'content-type': 'application/json', ...k.headers }); r.end(JSON.stringify(k.body)); }
  });
  const url = await nghe(sv); const maViec = new Map(); let bom = null; let dangBom = false; let soViec = 0;
  return {
    url, urlNt, nt, kho, tinh, nhan,
    taoMa: async () => (await s.taoMaGhep({ tenantId: 1, userId: `u${Math.random()}` })).ma,
    /** Người dùng bấm xác nhận trên web với vân tay máy khách in ra. */
    async xacNhan(chu) {
      const id = docMa('cd', /cd_\d+/.exec(chu)[0]); const vt = /Vân tay khoá: (.+)/.exec(chu)[1].trim();
      if (!(await kho.xacNhanMay({ tenantId: 1, deviceId: id, vanTay: vt, now: Date.now(), userId: 'u' }))) throw new Error('vân tay lệch');
    },
    async batNick() {
      nick = await kho.taoTaiKhoan({ tenantId: 1, channelId: 1, nenTang: 'ZALO_PERSONAL' }); await kho.datBat({ tenantId: 1, accountId: nick, bat: true, now: Date.now() }); ca = maNgoai('ca', nick);
      return ca;
    },
    /** Tin vào và việc gửi đi đổ liên tục cho tới khi ngungBom(). */
    batBom({ tranViec = Infinity, nhip = 25, matTraLoi = 0.1 } = {}) {
      dangBom = true; nt.cheDo(matTraLoi);
      bom = (async () => {
        while (dangBom) {
          for (let i = 0; i < 3; i++) nt.phat(ca);
          if (soViec < tranViec) { soViec += 1; maViec.set(`viec-${soViec}`, await kho.xepViec({ tenantId: 1, accountId: nick, type: 'message.send', payload: { thread_id: 'k', text: `viec-${soViec}` }, hetHan: Date.now() + 600_000, khoa: `k${soViec}` })); }
          await cho(nhip);
        }
      })();
    },
    async ngungBom() { dangBom = false; await bom; },
    /** Chờ chảy hết rồi đếm. Bỏ cuộc khi hàng đợi đứng yên `giay` giây; đĩa chậm mà vẫn đang vơi thì chờ tiếp. */
    async demHet(giay = 20) {
      const ketThuc = async () => Promise.all([...maViec].map(async ([text, id]) => [text, (await kho.docViec(id)).trangThai])); let het = Date.now() + giay * 1000; let it = Infinity;
      const xong = async () => {
        const d = nt.dem()[ca]; const da = new Set(nhan); const con = d.cho + d.daNhan.filter((x) => !da.has(x)).length + (await ketThuc()).filter(([, t]) => !['SENT', 'UNKNOWN', 'FAILED'].includes(t)).length;
        if (con < it) { it = con; het = Date.now() + giay * 1000; } return !con;
      };
      while (Date.now() < het && !(await xong())) await cho(100);
      const cuoi = await ketThuc(); const d = nt.dem()[ca]; const co = new Set(nhan); const theo = new Map(); for (const x of d.daGui) theo.set(x.text, (theo.get(x.text) ?? 0) + 1);
      return { daNhan: d.daNhan.length, conCho: d.cho, matTin: d.daNhan.filter((x) => !co.has(x)).length, doiTin: nhan.length - co.size, viec: soViec, viecDaGui: theo.size, baoKhongRo: cuoi.filter(([, t]) => t === 'UNKNOWN').length, baoSai: cuoi.filter(([x, t]) => !['SENT', 'UNKNOWN'].includes(t) || (t === 'SENT' && !theo.has(x))).length, guiDoi: [...theo.values()].filter((n) => n > 1).length };
    },
    async dong() { dangBom = false; await bom; for (const x of [sv, nt.may]) { x.closeAllConnections(); await new Promise((ok) => { x.close(ok); }); } },
  };
}
