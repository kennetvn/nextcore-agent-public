// Gọi mô hình tự chạy trên chính máy của người dùng (kiểu OpenAI chat.completions).
// Chỉ đọc địa chỉ từ cấu hình cục bộ trên máy này: máy chủ KHÔNG được truyền địa chỉ, chuyển hướng hay khoá.
import { docLlmPayload, LLM_HAN_CHO_MAC_DINH_MS, LLM_HAN_CHO_TOI_DA_MS, LLM_SONG_SONG_MAC_DINH, LLM_SONG_SONG_TOI_DA } from '../../api/lib/connector/giao-thuc.mjs';

const HAN_KIEM_MS = 3000;
const NHIP_KIEM_MS = 15_000;
const TRAN_PHAN_HOI_BYTE = 1024 * 1024;
const DIA_CHI_CUC_BO = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)$/i;

const kepSo = (v, min, max, mac) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min ? Math.min(max, Math.floor(n)) : mac;
};

/** Kiểm địa chỉ LLM người dùng khai trên chính máy này. http chỉ cho loopback / mạng riêng. */
export function kiemDiaChiLlmCucBo(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.trim().length > 300) throw new Error('LLM_DIA_CHI: thiếu hoặc quá dài');
  let u;
  try { u = new URL(raw.trim()); } catch { throw new Error('LLM_DIA_CHI: không đúng dạng URL'); }
  if (u.username || u.password) throw new Error('LLM_DIA_CHI: không nhúng tài khoản trong địa chỉ');
  if (u.search || u.hash) throw new Error('LLM_DIA_CHI: không chứa truy vấn hoặc dấu #');
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && DIA_CHI_CUC_BO.test(u.hostname))) {
    throw new Error('LLM_DIA_CHI: http chỉ cho địa chỉ nội bộ (127.0.0.1, localhost, mạng riêng); máy xa phải dùng https');
  }
  const goc = `${u.origin}${u.pathname}`.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
  return { goc, origin: u.origin, hostname: u.hostname };
}

/** Đọc cấu hình LLM cục bộ từ cấu hình máy hoặc biến môi trường. Không có địa chỉ ⇒ null. */
export function docCauHinhLlm({ cauHinh = null, env = process.env } = {}) {
  const diaChi = env.NC_LLM_URL || cauHinh?.diaChi || '';
  if (!diaChi) return null;
  const { goc } = kiemDiaChiLlmCucBo(diaChi);
  const moHinhRaw = typeof (env.NC_LLM_MODEL || cauHinh?.moHinh) === 'string' ? (env.NC_LLM_MODEL || cauHinh?.moHinh).trim() : '';
  const moHinh = moHinhRaw && /^[\w.\-/@:]{2,120}$/.test(moHinhRaw) ? moHinhRaw : null;
  const khoa = typeof (env.NC_LLM_KEY || cauHinh?.khoa) === 'string' && (env.NC_LLM_KEY || cauHinh?.khoa).trim() ? (env.NC_LLM_KEY || cauHinh?.khoa).trim() : null;
  const songSong = kepSo(env.NC_LLM_CONCURRENCY ?? cauHinh?.songSong, 1, LLM_SONG_SONG_TOI_DA, LLM_SONG_SONG_MAC_DINH);
  const hanMs = kepSo(env.NC_LLM_TIMEOUT_MS ?? cauHinh?.hanMs, 1000, LLM_HAN_CHO_TOI_DA_MS, LLM_HAN_CHO_MAC_DINH_MS);
  return { goc, moHinh, khoa, songSong, hanMs };
}

async function docThanCoTran(res, maxByte) {
  if (!res.body) return Buffer.from(await res.arrayBuffer());
  const cuc = []; let tong = 0;
  for await (const c of res.body) {
    const b = Buffer.from(c);
    tong += b.length;
    if (tong > maxByte) throw Object.assign(new Error('PHAN_HOI_QUA_LON'), { code: 'RESPONSE_TOO_LARGE' });
    cuc.push(b);
  }
  return Buffer.concat(cuc);
}

/**
 * Bộ chạy LLM cục bộ cho Connector:
 *   kiemSanSang(ep?) → trạng thái báo lên /hello (không có địa chỉ, không có khoá)
 *   xuLy(cmd)        → { job_id, status, response | error_code, error, latency_ms }
 *   huyHet()         → dừng mọi lượt đang chạy khi thu hồi máy hoặc tắt tiến trình
 */
export function taoChayLlmCucBo({ cauHinh, fetchFn = fetch, now = Date.now, log = () => {} }) {
  const cfg = cauHinh?.goc ? cauHinh : docCauHinhLlm({ cauHinh });
  if (!cfg) return null;

  let dangChay = 0;
  const cho = [];
  const acTap = new Set();
  let sanSangCu = null;
  let kiemLuc = 0;
  let moHinhSan = cfg.moHinh ? [cfg.moHinh] : [];

  const layHeader = (coJson) => ({
    ...(coJson ? { 'content-type': 'application/json' } : {}),
    accept: 'application/json',
    ...(cfg.khoa ? { authorization: `Bearer ${cfg.khoa}` } : {}),
  });

  const tomTat = (ready, loiMa = null) => ({
    ready,
    models: moHinhSan,
    max_concurrency: cfg.songSong,
    active: dangChay,
    timeout_ms: cfg.hanMs,
    checked_at: new Date(kiemLuc || now()).toISOString(),
    ...(loiMa ? { error: loiMa } : {}),
  });

  async function kiemSanSang(ep = false) {
    if (!ep && sanSangCu && now() - kiemLuc < NHIP_KIEM_MS) return { ...sanSangCu, active: dangChay };
    kiemLuc = now();
    try {
      const r = await fetchFn(`${cfg.goc}/models`, {
        method: 'GET',
        headers: layHeader(false),
        redirect: 'error',
        signal: AbortSignal.timeout(HAN_KIEM_MS),
      });
      if (!r.ok) { sanSangCu = tomTat(false, `HTTP_${r.status}`); return sanSangCu; }
      const d = await r.json().catch(() => null);
      const ds = Array.isArray(d?.data) ? d.data.map((m) => m?.id).filter((x) => typeof x === 'string' && /^[\w.\-/@:]{2,120}$/.test(x)).slice(0, 50) : [];
      if (cfg.moHinh) {
        const co = !ds.length || ds.includes(cfg.moHinh);
        moHinhSan = co ? [cfg.moHinh] : ds;
        sanSangCu = tomTat(co, co ? null : 'MODEL_NOT_FOUND');
      } else {
        moHinhSan = ds;
        sanSangCu = tomTat(ds.length > 0, ds.length > 0 ? null : 'NO_MODEL');
      }
    } catch (e) {
      sanSangCu = tomTat(false, e?.name === 'TimeoutError' ? 'TIMEOUT' : 'OFFLINE');
    }
    return { ...sanSangCu, active: dangChay };
  }

  function xinSuat(hanLuc, signal) {
    if (dangChay < cfg.songSong) { dangChay += 1; return Promise.resolve(true); }
    return new Promise((ok) => {
      const con = hanLuc - now();
      if (con <= 0 || signal?.aborted) return ok(false);
      const muc = {
        xong: false,
        nhan() { if (muc.xong) return false; muc.xong = true; clearTimeout(hen); signal?.removeEventListener('abort', huy); dangChay += 1; ok(true); return true; },
      };
      const huy = () => { if (muc.xong) return; muc.xong = true; clearTimeout(hen); const i = cho.indexOf(muc); if (i >= 0) cho.splice(i, 1); ok(false); };
      const hen = setTimeout(huy, con);
      signal?.addEventListener('abort', huy, { once: true });
      cho.push(muc);
    });
  }
  function traSuat() {
    dangChay = Math.max(0, dangChay - 1);
    while (dangChay < cfg.songSong && cho.length) {
      const muc = cho.shift();
      if (muc.nhan()) break;
    }
  }

  async function xuLy(cmd) {
    const jobId = cmd?.command_id;
    const t0 = now();
    const loi = (error_code, error) => ({ job_id: jobId, status: 'FAILED', error_code, error, latency_ms: Math.max(0, now() - t0) });
    const hetHan = Date.parse(cmd?.expires_at ?? '');
    if (Number.isFinite(hetHan) && hetHan <= now()) return loi('EXPIRED', 'Quá hạn chờ trước khi chạy');

    // Chặn tuyệt đối máy chủ truyền địa chỉ, chuyển hướng hay khoá
    const k = docLlmPayload(cmd?.payload);
    if (!k.ok) {
      log('canh-bao', 'llm-tu-choi', { viec: jobId, ma: k.loi });
      return loi(k.loi === 'FORBIDDEN_TARGET' ? 'FORBIDDEN_TARGET' : 'BAD_PAYLOAD', k.loi === 'FORBIDDEN_TARGET' ? 'Máy chủ không được chỉ định địa chỉ gọi mô hình' : 'Dữ liệu yêu cầu mô hình không hợp lệ');
    }
    const p = k.payload;
    const model = cfg.moHinh || p.model || moHinhSan[0];
    if (!model) return loi('NO_MODEL', 'Chưa khai báo mô hình trên máy này');
    if (!cfg.moHinh && moHinhSan.length && p.model && !moHinhSan.includes(p.model)) {
      return loi('MODEL_NOT_ALLOWED', 'Mô hình yêu cầu không có trên máy này');
    }

    const conHan = Number.isFinite(hetHan) ? Math.max(1, hetHan - now()) : cfg.hanMs;
    const hanMs = Math.min(cfg.hanMs, p.timeout_ms ?? cfg.hanMs, conHan);
    const hanLuc = now() + hanMs;
    const ac = new AbortController();
    acTap.add(ac);

    let giu = false;
    try {
      giu = await xinSuat(hanLuc, ac.signal);
      if (!giu) return loi(ac.signal.aborted ? 'ABORTED' : 'BUSY', ac.signal.aborted ? 'Đã huỷ yêu cầu' : 'Máy đang bận xử lý lượt khác');
      const conLai = Math.max(1, hanLuc - now());
      const than = {
        model,
        messages: p.messages,
        ...(p.tools ? { tools: p.tools } : {}),
        ...(p.tool_choice != null ? { tool_choice: p.tool_choice } : {}),
        ...(p.temperature != null ? { temperature: p.temperature } : {}),
        ...(p.max_tokens != null ? { max_tokens: p.max_tokens } : {}),
        stream: false,
      };
      const sig = AbortSignal.any([ac.signal, AbortSignal.timeout(conLai)]);
      // Địa chỉ đích LUÔN dựng từ cfg.goc người dùng khai trên chính máy này; redirect: 'error' chặn mọi 3xx.
      const r = await fetchFn(`${cfg.goc}/chat/completions`, {
        method: 'POST',
        headers: layHeader(true),
        body: JSON.stringify(than),
        redirect: 'error',
        signal: sig,
      });
      if (r.status >= 300 && r.status < 400) return loi('REDIRECT_BLOCKED', 'Máy chủ mô hình trả chuyển hướng, đã chặn');
      if (!r.ok) return loi(r.status === 404 ? 'MODEL_NOT_FOUND' : r.status >= 500 ? 'MODEL_ERROR' : 'BAD_REQUEST', `Mô hình trả mã HTTP ${r.status}`);
      const buf = await docThanCoTran(r, TRAN_PHAN_HOI_BYTE);
      let d;
      try { d = JSON.parse(buf.toString('utf8')); } catch { return loi('BAD_RESPONSE', 'Mô hình trả dữ liệu không phải JSON'); }
      if (!d?.choices?.[0]?.message) return loi('BAD_RESPONSE', 'Phản hồi mô hình thiếu lựa chọn trả lời');
      return {
        job_id: jobId,
        status: 'DONE',
        response: { model: typeof d.model === 'string' ? d.model : model, choices: [d.choices[0]], ...(d.usage ? { usage: d.usage } : {}) },
        latency_ms: Math.max(0, now() - t0),
      };
    } catch (e) {
      if (e?.code === 'RESPONSE_TOO_LARGE') return loi('RESPONSE_TOO_LARGE', 'Phản hồi mô hình vượt trần');
      if (ac.signal.aborted) return loi('ABORTED', 'Đã huỷ yêu cầu');
      if (e?.name === 'TimeoutError') return loi('TIMEOUT', 'Mô hình phản hồi quá hạn chờ');
      if (/redirect/i.test(`${e?.message ?? ''} ${e?.cause?.message ?? ''}`)) return loi('REDIRECT_BLOCKED', 'Máy chủ mô hình trả chuyển hướng, đã chặn');
      return loi('OFFLINE', 'Không kết nối được tới mô hình trên máy này');
    } finally {
      acTap.delete(ac);
      if (giu) traSuat();
    }
  }

  return {
    kiemSanSang,
    xuLy,
    huyHet() { for (const ac of acTap) ac.abort(); acTap.clear(); },
    trangThai: () => ({ ...(sanSangCu ?? tomTat(false, 'UNKNOWN')), active: dangChay }),
  };
}
