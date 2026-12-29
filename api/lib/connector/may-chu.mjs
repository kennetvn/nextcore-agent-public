// Máy chủ giao thức Connector v1. Không biết CSDL, web framework hay CRM: nhận kho, đồng hồ và các móc từ nơi gọi.
//   xuLy({ method, path, headers, body, ip, signal }) → { status, headers, body }
//   móc: nhanSuKien(taiKhoan, sk, { late, commandId }) ném ⇒ sự kiện được xử lý lại sau; luuTep({ bytes, contentType, tenantId, deviceId }) → { url } | null
import { createHmac, randomBytes, randomInt } from 'node:crypto';
import {
  CHO_XAC_NHAN_MS, GIA_HAN_GIAY, GOC, LECH_GIO_MS, MA_GHEP_SONG_MS, NONCE_SONG_MS, QUYEN_SONG_MS, TOI_DA_ACK, TOI_DA_CHO_GIAY, TOI_DA_LLM_KET_QUA, TOI_DA_SU_KIEN,
  TOI_DA_TEP, TOI_DA_THAN, docAck, docGio, docKhoaCongKhai, docLlmKetQua, docMa, docNonce, docPhienBan, docSuKien, docTrangThaiLlm, kiemKy, maNgoai, soPhienBan, vanTay,
} from './giao-thuc.mjs';

const TOI_DA_THAN_NHO = 64 * 1024;
const TEP_SONG_MS = 24 * 3600_000;
const SAI_MA_MOI_IP = 5;
const SAI_MA_TOAN_HE = 100;
const CUA_SO_GHEP_MS = 10 * 60_000;

/** Bộ đếm cửa sổ cố định, tách «đã vượt chưa» khỏi «ghi thêm một lần» để chỉ đếm lần sai. */
export function boDem(max, cuaSoMs, now) {
  const o = new Map();
  const lay = (k) => { const h = o.get(k); return h && now() - h.tu < cuaSoMs ? h : null; };
  return {
    con: (k) => { const h = lay(k); return h && h.n >= max ? Math.max(1, Math.ceil((h.tu + cuaSoMs - now()) / 1000)) : 0; },
    ghi: (k) => {
      if (o.size > 5000) for (const [x, h] of o) if (now() - h.tu >= cuaSoMs) o.delete(x);
      const h = lay(k); if (h) h.n += 1; else o.set(k, { tu: now(), n: 1 });
    },
  };
}

const iso = (ms) => new Date(ms).toISOString();
const tra = (status, body, headers = {}) => ({ status, body, headers });
const loi = (status, error, them = {}, headers = {}) => tra(status, { error, ...them }, headers);
const cat = (v, max) => (typeof v === 'string' ? Array.from(v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).slice(0, max).join('') : '');

/** Trần thân theo đường, dùng trước khi đọc thân. */
export function tranThan(path) {
  const p = path.split('?')[0];
  if (p === `${GOC}/media`) return TOI_DA_TEP;
  if (p === `${GOC}/llm/result`) return TOI_DA_LLM_KET_QUA;
  return p === `${GOC}/events` ? TOI_DA_THAN : TOI_DA_THAN_NHO;
}

export function taoMayChu({
  kho, biMatMa, now = Date.now, phienBanThapNhat = '0.0.0', nhanSuKien = async () => {}, onKetQuaLlm = null, luuTep = null, log = () => {},
  cho = (ms, signal) => new Promise((ok) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); }),
  nhipHoiMs = 1000, toiDaMoiPhut = 600,
}) {
  if (typeof biMatMa !== 'string' || biMatMa.length < 32) throw new Error('biMatMa cần ít nhất 32 ký tự');
  const bamMa = (ma) => createHmac('sha256', biMatMa).update(ma).digest('hex');
  const demIp = boDem(toiDaMoiPhut, 60_000, now); const demMay = boDem(toiDaMoiPhut, 60_000, now);
  const saiIp = boDem(SAI_MA_MOI_IP, CUA_SO_GHEP_MS, now); const saiHe = boDem(SAI_MA_TOAN_HE, CUA_SO_GHEP_MS, now);
  const dangCho = new Map();
  const thucCho = new Map();

  const quaNhieu = (giay) => loi(429, 'RATE_LIMITED', {}, { 'retry-after': String(giay) });
  const docThan = (b) => { try { const j = JSON.parse(Buffer.from(b ?? '').toString('utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : null; } catch { return null; } };

  async function xacThuc({ method, path, headers, body }) {
    const sai = (reason) => ({ loi: loi(401, 'BAD_SIGNATURE', { reason, server_time: iso(now()) }) });
    const id = docMa('cd', headers['x-nc-device']); const nonce = docNonce(headers['x-nc-nonce']); const tsTho = headers['x-nc-ts']; const ts = docGio(tsTho);
    if (!id || !nonce || ts == null) return sai('BAD_HEADERS');
    const may = await kho.docMay(id);
    if (!may || !kiemKy(may.khoaCongKhai, { method, path, ts: tsTho, nonce, body }, headers['x-nc-signature'])) return sai('BAD_SIGNATURE');
    if (Math.abs(now() - ts) > LECH_GIO_MS) return sai('CLOCK_SKEW');
    if (!(await kho.dungNonce({ deviceId: id, nonce, now: now(), hetHan: now() + NONCE_SONG_MS }))) return sai('NONCE_REUSED');
    if (may.trangThai === 'REVOKED') return { loi: loi(403, 'DEVICE_REVOKED') };
    if (!may.tenantHoatDong) return { loi: loi(403, 'TENANT_INACTIVE') };
    if (may.trangThai !== 'ACTIVE') return { loi: loi(403, now() - may.taoLuc > CHO_XAC_NHAN_MS ? 'PAIRING_EXPIRED' : 'DEVICE_PENDING') };
    const cham = demMay.con(id); if (cham) return { loi: quaNhieu(cham) };
    demMay.ghi(id);
    return { may };
  }

  async function ghep({ body, ip }) {
    const cham = Math.max(saiIp.con(ip), saiHe.con('*')); if (cham) return quaNhieu(cham);
    const b = docThan(body);
    const phienBan = docPhienBan(b?.version); const ten = cat(b?.device_name, 80); const os = cat(b?.os, 40);
    if (!b || !/^\d{6}$/.test(String(b.code ?? '')) || !docKhoaCongKhai(b.public_key) || !ten || !os || !phienBan) return loi(400, 'BAD_REQUEST');
    if (soPhienBan(phienBan, phienBanThapNhat) < 0) return loi(426, 'UPGRADE_REQUIRED', { min_version: phienBanThapNhat });
    const r = await kho.ghepMay({ bamMa: bamMa(String(b.code)), now: now(), may: { khoaCongKhai: b.public_key, ten, os, phienBan } });
    if (r.loi) { saiIp.ghi(ip); saiHe.ghi('*'); return r.loi === 'DEVICE_EXISTS' ? loi(409, 'DEVICE_EXISTS') : loi(403, 'BAD_CODE'); }
    return tra(201, { device_id: maNgoai('cd', r.deviceId), status: 'PENDING', fingerprint: vanTay(b.public_key), confirm_before: iso(now() + CHO_XAC_NHAN_MS) });
  }

  async function chao(may, b) {
    const phienBan = docPhienBan(b?.version);
    const khaNang = Array.isArray(b?.capabilities) ? b.capabilities.filter((x) => typeof x === 'string' && /^[a-z0-9._-]{1,40}$/.test(x)).slice(0, 40) : [];
    if (!phienBan) return loi(400, 'BAD_REQUEST');
    const llm = b?.llm === undefined ? undefined : docTrangThaiLlm(b.llm);
    await kho.ghiNhip({ deviceId: may.id, phienBan, khaNang, ...(llm !== undefined ? { llm } : {}), now: now() });
    if (soPhienBan(phienBan, phienBanThapNhat) < 0) return loi(426, 'UPGRADE_REQUIRED', { min_version: phienBanThapNhat });
    const ds = await kho.dsTaiKhoan(may.tenantId);
    return tra(200, {
      server_time: iso(now()), min_version: phienBanThapNhat,
      lease: { ttl_seconds: QUYEN_SONG_MS / 1000, renew_seconds: GIA_HAN_GIAY },
      limits: { events_per_batch: TOI_DA_SU_KIEN, body_bytes: TOI_DA_THAN, media_bytes: TOI_DA_TEP, wait_seconds: TOI_DA_CHO_GIAY },
      accounts: ds.filter((t) => t.bat).map((t) => ({ account_id: maNgoai('ca', t.id), platform: t.nenTang, name: t.ten ?? null })),
    });
  }

  async function xinQuyen(may, ma) {
    const accountId = docMa('ca', ma);
    const r = accountId ? await kho.xinQuyen({ deviceId: may.id, tenantId: may.tenantId, accountId, now: now(), hetHan: now() + QUYEN_SONG_MS }) : { loi: 'NOT_FOUND' };
    if (r.loi === 'LEASE_HELD') return loi(409, 'LEASE_HELD', { retry_at: iso(r.hetHan) }, { 'retry-after': String(Math.max(1, Math.ceil((r.hetHan - now()) / 1000))) });
    if (r.loi === 'DEVICE_REVOKED') return loi(403, 'DEVICE_REVOKED');
    if (r.loi) return loi(403, r.loi === 'DISABLED' ? 'ACCOUNT_DISABLED' : 'ACCOUNT_FORBIDDEN');
    return tra(200, { account_id: ma, lease_epoch: r.epoch, expires_at: iso(now() + QUYEN_SONG_MS) });
  }

  /** Hàng đã lưu nhưng chưa xử lý xong. Nhận quyền xử lý từng hàng trong kho nên chạy song song không xử lý đôi. */
  async function xuLyHang(ids = null) {
    for (const h of await kho.nhanXuLy({ ids, now: now() })) {
      try {
        const { sk } = h;
        const commandId = sk.type === 'message.echo'
          ? await kho.khopVong({ accountId: sk.accountId, commandId: docMa('cc', sk.data.command_id), threadId: sk.data.thread.id, text: sk.data.message.text ?? null, maTin: sk.data.message.id, luc: sk.luc, now: now() })
          : null;
        await nhanSuKien(h.taiKhoan, sk, { late: sk.late, commandId });
        await kho.xongXuLy(h.id);
      } catch (e) {
        await kho.loiXuLy({ id: h.id, loi: cat(e?.code || e?.message || 'loi', 200), now: now() });
        log(`[connector] xử lý sự kiện ${h.id} lỗi: ${e?.code || e?.message}`);
      }
    }
  }

  async function nhanLo(may, b) {
    if (!Array.isArray(b?.events) || !b.events.length) return loi(400, 'BAD_REQUEST');
    if (b.events.length > TOI_DA_SU_KIEN) return loi(413, 'TOO_MANY_EVENTS');
    const rejected = []; const sk = [];
    for (const v of b.events) { const r = docSuKien(v); if (r.sk) sk.push(r.sk); else rejected.push({ event_id: r.eventId, code: r.loi }); }
    sk.sort((x, y) => x.luc - y.luc || x.seq - y.seq);
    const r = sk.length ? await kho.luuSuKien({ deviceId: may.id, tenantId: may.tenantId, ds: sk, now: now() }) : { luu: [], la: [] };
    if (r.mat) return loi(409, 'LEASE_LOST', { accounts: r.mat.map((x) => maNgoai('ca', x)) });
    const la = new Set(r.la);
    for (const e of sk) if (la.has(e.eventId)) rejected.push({ event_id: e.eventId, code: 'ACCOUNT_FORBIDDEN' });
    if (r.luu.length) await xuLyHang(r.luu.map((x) => x.id)).catch((e) => log(`[connector] xử lý lô lỗi, để lượt sau: ${e.message}`));
    return tra(200, { saved: r.luu.map((x) => x.eventId), rejected });
  }

  async function layViec(may, path, signal) {
    const w = Number(new URL(path, 'http://x').searchParams.get('wait') ?? 0);
    if (!Number.isInteger(w) || w < 0 || w > TOI_DA_CHO_GIAY) return loi(400, 'BAD_WAIT');
    const the = {}; dangCho.set(may.id, the);
    const han = now() + w * 1000;
    try {
      for (;;) {
        const r = await kho.layViec({ deviceId: may.id, tenantId: may.tenantId, now: now(), toiDa: 20 });
        if (r.thuHoi) return loi(403, 'DEVICE_REVOKED');
        const rl = kho.layViecLlm ? await kho.layViecLlm({ deviceId: may.id, tenantId: may.tenantId, now: now(), toiDa: 8 }) : { viec: [] };
        if (rl?.thuHoi) return loi(403, 'DEVICE_REVOKED');
        const commands = [
          ...r.viec.map((v) => ({ command_id: maNgoai('cc', v.id), account_id: maNgoai('ca', v.accountId), lease_epoch: v.epoch, type: v.type, payload: v.payload, expires_at: iso(v.hetHan) })),
          ...(rl?.viec ?? []).map((j) => ({ command_id: maNgoai('cl', j.id), account_id: null, lease_epoch: null, type: 'llm.chat', payload: j.payload, expires_at: iso(j.hetHan) })),
        ];
        if (commands.length) return tra(200, { commands });
        if (now() >= han || signal?.aborted || dangCho.get(may.id) !== the) return tra(200, { commands: [] });
        const thucAc = new AbortController();
        thucCho.set(may.id, thucAc);
        const combined = signal ? AbortSignal.any([signal, thucAc.signal]) : thucAc.signal;
        try { await cho(Math.min(nhipHoiMs, Math.max(1, han - now())), combined); } finally { if (thucCho.get(may.id) === thucAc) thucCho.delete(may.id); }
        if (signal?.aborted || dangCho.get(may.id) !== the) return tra(200, { commands: [] });
      }
    } finally { if (dangCho.get(may.id) === the) dangCho.delete(may.id); }
  }

  async function nhanKetQuaLlm(may, b) {
    if (!kho.nhanKetQuaLlm) return loi(501, 'LLM_DISABLED');
    const kq = docLlmKetQua(b);
    if (!kq) return loi(400, 'BAD_LLM_RESULT');
    const r = await kho.nhanKetQuaLlm({ deviceId: may.id, tenantId: may.tenantId, kq, now: now() });
    if (!r) return loi(404, 'NOT_FOUND');
    onKetQuaLlm?.(kq.jobId, r);
    return tra(200, { ok: true, job_id: maNgoai('cl', kq.jobId), status: r.status });
  }

  async function nhanAck(may, b) {
    if (!Array.isArray(b?.acks) || !b.acks.length || b.acks.length > TOI_DA_ACK) return loi(400, 'BAD_REQUEST');
    const ds = b.acks.map(docAck);
    if (ds.some((x) => !x)) return loi(400, 'BAD_ACK', { index: ds.findIndex((x) => !x) });
    const r = await kho.nhanKetQua({ deviceId: may.id, tenantId: may.tenantId, ds, now: now() });
    if (r.mat) return loi(409, 'LEASE_LOST', { accounts: r.mat.map((x) => maNgoai('ca', x)) });
    return tra(200, { results: r.ketQua.map((x) => ({ command_id: maNgoai('cc', x.commandId), status: x.status })) });
  }

  async function nhanTep(may, body, contentType) {
    if (!luuTep) return loi(501, 'MEDIA_DISABLED');
    if (!body?.length) return loi(400, 'BAD_REQUEST');
    const t = await luuTep({ bytes: Buffer.from(body), contentType: cat(contentType, 100), tenantId: may.tenantId, deviceId: may.id });
    if (!t?.url) return loi(415, 'UNSUPPORTED_MEDIA');
    const ma = `cm_${randomBytes(18).toString('base64url')}`; const hetHan = now() + TEP_SONG_MS;
    await kho.luuTep({ ma, tenantId: may.tenantId, deviceId: may.id, url: t.url, hetHan });
    return tra(201, { media_id: ma, expires_at: iso(hetHan) });
  }

  async function xuLy(req) {
    const duong = req.path.split('?')[0];
    if (!duong.startsWith(`${GOC}/`)) return loi(404, 'NOT_FOUND');
    const ip = req.ip || '?';
    const cham = demIp.con(ip); if (cham) return quaNhieu(cham);
    demIp.ghi(ip);
    if ((req.body?.length ?? 0) > tranThan(req.path)) return loi(413, 'PAYLOAD_TOO_LARGE');
    const d = duong.slice(GOC.length);
    const lease = /^\/accounts\/([A-Za-z0-9_]{1,40})\/lease$/.exec(d);
    const can = d === '/commands' ? 'GET' : ['/pair', '/hello', '/events', '/commands/ack', '/llm/result', '/media'].includes(d) || lease ? 'POST' : null;
    if (!can) return loi(404, 'NOT_FOUND');
    if (req.method !== can) return loi(405, 'METHOD_NOT_ALLOWED', {}, { allow: can });
    if (d === '/pair') return ghep({ body: req.body, ip });
    const { may, loi: sai } = await xacThuc(req);
    if (sai) return sai;
    if (d === '/hello') return chao(may, docThan(req.body));
    if (soPhienBan(may.phienBan, phienBanThapNhat) < 0) return loi(426, 'UPGRADE_REQUIRED', { min_version: phienBanThapNhat });
    if (lease) return xinQuyen(may, lease[1]);
    if (d === '/events') return nhanLo(may, docThan(req.body));
    if (d === '/commands') return layViec(may, req.path, req.signal);
    if (d === '/commands/ack') return nhanAck(may, docThan(req.body));
    if (d === '/llm/result') return nhanKetQuaLlm(may, docThan(req.body));
    return nhanTep(may, req.body, req.headers['content-type']);
  }

  return {
    async xuLy(req) {
      try { return await xuLy(req); } catch (e) { log(`[connector] ${req.method} ${req.path.split('?')[0]} lỗi: ${e?.code || e?.message}`); return loi(503, 'TEMPORARILY_UNAVAILABLE', {}, { 'retry-after': '5' }); }
    },
    /** Đánh thức máy đang long-poll ở tiến trình này khi có việc llm.chat mới. */
    thucViec(deviceId) { thucCho.get(deviceId)?.abort(); },
    /** Nơi gọi chạy mỗi 30 giây: đóng việc quá hạn, xoá nonce và mã cũ, xử lý lại sự kiện còn tồn. Không ném. */
    async baoTri() {
      try { await kho.don(now()); await xuLyHang(); } catch (e) { log(`[connector] bảo trì lỗi: ${e?.code || e?.message}`); }
    },
    /** Mã 6 số cho web. Chỉ trả ra một lần, kho giữ bản băm có khoá. */
    async taoMaGhep({ tenantId, userId }) {
      for (let i = 0; i < 5; i++) {
        const ma = String(randomInt(0, 1_000_000)).padStart(6, '0'); const hetHan = now() + MA_GHEP_SONG_MS;
        if (await kho.taoMaGhep({ tenantId, userId, bamMa: bamMa(ma), now: now(), hetHan })) return { ma, hetHan };
      }
      throw new Error('khong_tao_duoc_ma');
    },
  };
}
