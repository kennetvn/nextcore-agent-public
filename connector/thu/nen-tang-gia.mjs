// Nền tảng chat giả qua HTTP, để thử Connector mà không chạm nền tảng thật. Tự đếm nên đối chiếu được mất và đôi.
//   GET  /<nick>/nhan?cho=5     tin chưa được báo đã nhận        POST /<nick>/da-nhan { so }
//   POST /<nick>/gui            { thread, text } → { id }
//   POST /quan-tri/phat         { nick, so, dau } tạo `so` tin mới   GET /quan-tri/dem
//   POST /quan-tri/che-do       { matTraLoi: 0..1 } tỉ lệ nhận lệnh gửi rồi cắt kết nối trước khi trả lời
import { existsSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';

export function taoNenTang({ ngauNhien = Math.random } = {}) {
  const nick = new Map(); let soTin = 0; let soGui = 0; let matTraLoi = 0;
  const cua = (id) => { let n = nick.get(id); if (!n) { n = { cho: [], daNhan: [], daGui: [], thuc: new Set() }; nick.set(id, n); } return n; };
  function phat(id, { text, thread = 'khach-1', tuMinh = false } = {}) {
    const n = cua(id); const t = { so: (soTin += 1), id: `g${soTin}`, thread, text: text ?? `tin ${soTin}`, luc: Date.now(), tuMinh };
    n.cho.push(t); for (const f of n.thuc) f();
    return t.id;
  }
  const dem = () => Object.fromEntries([...nick].map(([id, n]) => [id, { cho: n.cho.length, daNhan: n.daNhan, daGui: n.daGui }]));
  async function xuLy(req, res) {
    const u = new URL(req.url, 'http://x'); const [, a, viec] = u.pathname.split('/');
    let chu = ''; for await (const c of req) chu += c;
    const b = chu ? JSON.parse(chu) : {};
    const tra = (o, ma = 200) => { res.writeHead(ma, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (a === 'quan-tri') {
      if (viec === 'phat') return tra({ id: Array.from({ length: b.so ?? 1 }, () => phat(b.nick, b.dau ? { text: `${b.dau} ${soTin + 1}` } : {})) });
      if (viec === 'che-do') { matTraLoi = b.matTraLoi ?? 0; return tra({ ok: true }); }
      return tra(dem());
    }
    const n = cua(a);
    if (viec === 'nhan') {
      if (!n.cho.length) await new Promise((ok) => { const x = () => { n.thuc.delete(x); clearTimeout(t); ok(); }; const t = setTimeout(x, Number(u.searchParams.get('cho') ?? 5) * 1000); n.thuc.add(x); res.on('close', x); });
      return tra({ tin: n.cho.slice(0, 20) });
    }
    if (viec === 'da-nhan') { const i = n.cho.findIndex((t) => t.so === b.so); if (i >= 0) n.daNhan.push(n.cho.splice(i, 1)[0].id); return tra({ ok: true }); }
    if (viec === 'gui') {
      const id = `o${(soGui += 1)}`; n.daGui.push({ id, text: b.text });
      if (ngauNhien() < matTraLoi) return req.socket.destroy();
      return tra({ id });
    }
    return tra({ error: 'NOT_FOUND' }, 404);
  }
  return { phat, dem, cua, cheDo: (v) => { matTraLoi = v; }, may: createServer((q, s) => { xuLy(q, s).catch(() => s.destroy()); }) };
}

if (existsSync(process.argv[1] ?? '') && import.meta.filename === realpathSync(process.argv[1])) taoNenTang().may.listen(Number(process.env.CONG ?? 8090), '0.0.0.0');
