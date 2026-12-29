// Giao thức Connector v1: hằng số, chuỗi ký, kiểm dữ liệu vào. Chỉ dùng thư viện chuẩn của Node.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';

export const GOC = '/api/connector/v1';
export const LECH_GIO_MS = 300_000;
/** Lời gọi ký trước 300 giây còn hợp lệ tới 600 giây sau ⇒ nonce phải sống lâu hơn 600 giây. */
export const NONCE_SONG_MS = 610_000;
export const MA_GHEP_SONG_MS = 600_000;
export const CHO_XAC_NHAN_MS = 600_000;
export const QUYEN_SONG_MS = 90_000;
export const GIA_HAN_GIAY = 30;
export const TOI_DA_SU_KIEN = 100;
export const TOI_DA_THAN = 1024 * 1024;
export const TOI_DA_TEP = 8 * 1024 * 1024;
export const TOI_DA_CHO_GIAY = 25;
export const TOI_DA_ACK = 100;
export const TOI_DA_LLM_THAN = 256 * 1024;
export const TOI_DA_LLM_KET_QUA = 2 * 1024 * 1024;
export const LLM_HAN_CHO_MAC_DINH_MS = 45_000;
export const LLM_HAN_CHO_TOI_DA_MS = 120_000;
export const LLM_SONG_SONG_MAC_DINH = 1;
export const LLM_SONG_SONG_TOI_DA = 8;
export const MAY_LLM_SONG_MS = 90_000;
/** Việc đã giao mà không có ack sau mốc này ⇒ giao lại cho đúng máy, đúng quyền chạy (Connector khử trùng theo command_id). */
export const GIAO_LAI_MS = 60_000;
/** Việc llm.chat đã giao mà sau mốc này chưa có kết quả ⇒ giao lại: lượt long-poll của tiến trình vừa tắt có thể đã nuốt mất. Tiến trình đang chạy việc đó bỏ qua theo command_id. */
export const LLM_GIAO_LAI_MS = 5_000;
/** Việc đã giao mà quá hạn thêm mốc này vẫn không có ack ⇒ UNKNOWN. */
export const CHO_ACK_MS = 60_000;
/** Echo khớp theo nội dung chỉ xét việc giao trong khoảng này. */
export const CUA_SO_VONG_MS = 10 * 60_000;

export const LOAI_LEN = new Set(['message.received', 'message.echo', 'message.recalled', 'receipt', 'typing', 'account.status', 'login.qr', 'history.batch', 'db.schema', 'db.products.batch']);
export const LOAI_XUONG = new Set(['message.send', 'message.recall', 'login.start', 'login.cancel', 'account.logout', 'groups.sync', 'db.schema.list', 'db.sync.start', 'db.mapping.set', 'llm.chat']);
export const LOAI_MAY = new Set(['llm.chat']);
export const KET_QUA = new Set(['SENT', 'FAILED', 'UNKNOWN']);
export const KET_QUA_LLM = new Set(['DONE', 'FAILED']);
/** Khoá cấm trong việc llm.chat: máy chủ không được chọn địa chỉ, chuyển hướng hay chèn khoá cho máy khách. */
export const LLM_KHOA_CAM = new Set([
  'url', 'base_url', 'baseUrl', 'endpoint', 'endpoint_url', 'endpointUrl', 'host', 'hostname', 'port', 'origin',
  'proxy', 'api_key', 'apiKey', 'authorization', 'headers', 'redirect', 'target', 'server',
]);

const RE_NONCE = /^[A-Za-z0-9_-]{16,64}$/;
const RE_MA_SU_KIEN = /^[A-Za-z0-9_-]{8,64}$/;
const RE_PHIEN_BAN = /^\d{1,4}\.\d{1,4}\.\d{1,5}(?:-[0-9A-Za-z.-]{1,32})?$/;
const RE_MO_HINH = /^[\w.\-/@:]{2,120}$/;
const RE_MA_LOI_LLM = /^[A-Z0-9_]{2,60}$/;
const RE_VAI_LLM = new Set(['system', 'user', 'assistant', 'tool']);
const TIEN_TO_SPKI = Buffer.from('302a300506032b6570032100', 'hex');

export const bam = (duLieu) => createHash('sha256').update(duLieu).digest('hex');
export const maNgoai = (loai, id) => `${loai}_${id}`;
export function docMa(loai, v) {
  const m = typeof v === 'string' && v.startsWith(`${loai}_`) ? /^[1-9]\d{0,14}$/.exec(v.slice(loai.length + 1)) : null;
  return m ? Number(m[0]) : null;
}

export const chuoiKy = ({ method, path, ts, nonce, body }) => ['v1', method.toUpperCase(), path, String(ts), nonce, bam(body ?? '')].join('\n');

export function taoKhoaMay() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    khoaCongKhai: publicKey.export({ format: 'der', type: 'spki' }).subarray(TIEN_TO_SPKI.length).toString('base64'),
    khoaRieng: privateKey.export({ format: 'pem', type: 'pkcs8' }),
  };
}
/** Khoá công khai Ed25519 dạng 32 byte base64 chuẩn; sai dạng ⇒ null. */
export function docKhoaCongKhai(v) {
  if (typeof v !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(v)) return null;
  const tho = Buffer.from(v, 'base64');
  if (tho.length !== 32 || tho.toString('base64') !== v) return null;
  try { return createPublicKey({ key: Buffer.concat([TIEN_TO_SPKI, tho]), format: 'der', type: 'spki' }); } catch { return null; }
}
export const vanTay = (khoaCongKhai) => bam(Buffer.from(khoaCongKhai, 'base64')).slice(0, 32).match(/.{4}/g).join(' ');
export const ky = (khoaRieng, phan) => sign(null, Buffer.from(chuoiKy(phan), 'utf8'), createPrivateKey(khoaRieng)).toString('base64');
export function kiemKy(khoaCongKhai, phan, chuKy) {
  const khoa = docKhoaCongKhai(khoaCongKhai);
  if (!khoa || typeof chuKy !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(chuKy)) return false;
  try { return verify(null, Buffer.from(chuoiKy(phan), 'utf8'), khoa, Buffer.from(chuKy, 'base64')); } catch { return false; }
}

export const docNonce = (v) => (typeof v === 'string' && RE_NONCE.test(v) ? v : null);
/** `x-nc-ts` là ISO 8601 UTC có đuôi Z. */
export function docGio(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}
export const docPhienBan = (v) => (typeof v === 'string' && RE_PHIEN_BAN.test(v) ? v : null);
/** So phần số; bản thử (1.2.0-beta) thấp hơn bản chính cùng số. */
export function soPhienBan(a, b) {
  const tach = (v) => { const [so, duoi] = [v.split('-')[0], v.includes('-')]; return [...so.split('.').map(Number), duoi ? 0 : 1]; };
  const x = tach(a); const y = tach(b);
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

const laDoiTuong = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const chu = (v, max) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
const soNguyen = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
export const chuanChu = (v) => String(v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

function loiTin(d) {
  if (!laDoiTuong(d.thread) || !chu(d.thread.id, 120) || !['direct', 'group'].includes(d.thread.kind)) return 'BAD_THREAD';
  if (!laDoiTuong(d.message) || !chu(d.message.id, 120)) return 'BAD_MESSAGE';
  const { text, attachments } = d.message;
  if (text != null && (typeof text !== 'string' || text.length > 10_000)) return 'BAD_TEXT';
  if (attachments != null && (!Array.isArray(attachments) || attachments.length > 10 || !attachments.every(laDoiTuong))) return 'BAD_ATTACHMENTS';
  if (!text?.trim() && !attachments?.length) return 'EMPTY_MESSAGE';
  return null;
}

const RE_MA_DONG_BO = /^[A-Za-z0-9_-]{4,80}$/;
const RE_KHOA_BI_MAT = /^(?:password|passwd|pass|secret|token|dsn|connection_?string|mat_?khau|sql|query|statement)$/i;

function coKhoaBiMat(v, sau = 0) {
  if (sau > 4 || !v || typeof v !== 'object') return false;
  if (Array.isArray(v)) return v.some((x) => coKhoaBiMat(x, sau + 1));
  return Object.entries(v).some(([k, val]) => RE_KHOA_BI_MAT.test(k) || coKhoaBiMat(val, sau + 1));
}

function loiDbSchema(d) {
  if (coKhoaBiMat(d)) return 'SECRET_FORBIDDEN';
  if (!['mysql', 'postgres'].includes(d.engine)) return 'BAD_DB_SCHEMA';
  if (!Array.isArray(d.tables) || d.tables.length > 200) return 'BAD_DB_SCHEMA';
  for (const t of d.tables) {
    if (!laDoiTuong(t) || !chu(t.name, 64) || !Array.isArray(t.columns) || t.columns.length > 200) return 'BAD_DB_SCHEMA';
    if (!t.columns.every((c) => laDoiTuong(c) && chu(c.name, 64) && typeof c.type === 'string' && c.type.length <= 64)) return 'BAD_DB_SCHEMA';
  }
  return null;
}

function loiDbBatch(d) {
  if (coKhoaBiMat(d)) return 'SECRET_FORBIDDEN';
  if (typeof d.sync_id !== 'string' || !RE_MA_DONG_BO.test(d.sync_id)) return 'BAD_DB_BATCH';
  if (typeof d.batch_id !== 'string' || !RE_MA_DONG_BO.test(d.batch_id)) return 'BAD_DB_BATCH';
  const idx = soNguyen(d.batch_index); const tong = soNguyen(d.batch_total);
  if (idx == null || tong == null || tong < 1 || idx >= tong) return 'BAD_DB_BATCH';
  if (d.full != null && typeof d.full !== 'boolean') return 'BAD_DB_BATCH';
  const up = d.upserts ?? []; const rm = d.removed ?? [];
  if (!Array.isArray(up) || up.length > 250 || !up.every((x) => laDoiTuong(x) && chu(x.ten, 200))) return 'BAD_DB_BATCH';
  if (!Array.isArray(rm) || rm.length > 250 || !rm.every((x) => laDoiTuong(x) && (chu(x.ten, 200) || chu(x.ma, 64)))) return 'BAD_DB_BATCH';
  return null;
}

/** Trả { sk } hoặc { loi, eventId }. `sk.accountId` là số trong, `sk.luc` là mili giây. */
export function docSuKien(v) {
  if (!laDoiTuong(v)) return { loi: 'BAD_EVENT', eventId: null };
  const eventId = typeof v.event_id === 'string' && RE_MA_SU_KIEN.test(v.event_id) ? v.event_id : null;
  if (!eventId) return { loi: 'BAD_EVENT_ID', eventId: chu(v.event_id, 64) };
  const accountId = docMa('ca', v.account_id);
  if (!accountId) return { loi: 'BAD_ACCOUNT_ID', eventId };
  const epoch = soNguyen(v.lease_epoch); const seq = soNguyen(v.seq); const luc = docGio(v.occurred_at);
  if (epoch == null || seq == null || luc == null) return { loi: 'BAD_EVENT', eventId };
  if (!LOAI_LEN.has(v.type)) return { loi: 'UNKNOWN_TYPE', eventId };
  if (v.late != null && typeof v.late !== 'boolean') return { loi: 'BAD_EVENT', eventId };
  if (!laDoiTuong(v.data)) return { loi: 'BAD_DATA', eventId };
  if (v.type === 'message.received' || v.type === 'message.echo') { const l = loiTin(v.data); if (l) return { loi: l, eventId }; }
  if (v.type === 'db.schema') { const l = loiDbSchema(v.data); if (l) return { loi: l, eventId }; }
  if (v.type === 'db.products.batch') { const l = loiDbBatch(v.data); if (l) return { loi: l, eventId }; }
  return { sk: { eventId, accountId, epoch, seq, luc, type: v.type, late: v.late === true, data: v.data } };
}

export function docAck(v) {
  if (!laDoiTuong(v)) return null;
  const commandId = docMa('cc', v.command_id); const accountId = docMa('ca', v.account_id); const epoch = soNguyen(v.lease_epoch);
  if (!commandId || !accountId || epoch == null || !KET_QUA.has(v.status)) return null;
  const maTin = v.platform_message_id == null ? null : chu(v.platform_message_id, 120);
  if (v.platform_message_id != null && !maTin) return null;
  return { commandId, accountId, epoch, status: v.status, maTin, loi: typeof v.error === 'string' ? Array.from(v.error).slice(0, 500).join('') : null };
}

/** Ack `moi` áp lên việc đang ở `cu`: trạng thái mới, hoặc null khi giữ nguyên. SENT là cuối; UNKNOWN chỉ gỡ được thành SENT. */
export function trangThaiSauAck(cu, moi) {
  if (cu === 'DELIVERED') return moi;
  if (cu === 'UNKNOWN' && moi === 'SENT') return 'SENT';
  return null;
}

const soTrongKhoang = (v, min, max) => (Number.isSafeInteger(v) && v >= min && v <= max ? v : null);
const chuGon = (v, max) => (typeof v === 'string' && v.trim() ? Array.from(v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).slice(0, max).join('') : null);

/** Trạng thái mô hình tự chạy do Connector gửi trong /hello. Bỏ mọi khoá ngoài khuôn (không nhận địa chỉ hay khoá bí mật). */
export function docTrangThaiLlm(v) {
  if (!laDoiTuong(v) || typeof v.ready !== 'boolean') return null;
  const models = Array.isArray(v.models)
    ? [...new Set(v.models.filter((x) => typeof x === 'string' && RE_MO_HINH.test(x)))].slice(0, 50)
    : [];
  const maxConcurrency = soTrongKhoang(v.max_concurrency, 1, LLM_SONG_SONG_TOI_DA) ?? LLM_SONG_SONG_MAC_DINH;
  const active = soTrongKhoang(v.active, 0, 64) ?? 0;
  const timeoutMs = soTrongKhoang(v.timeout_ms, 1000, LLM_HAN_CHO_TOI_DA_MS) ?? LLM_HAN_CHO_MAC_DINH_MS;
  const checkedAt = docGio(v.checked_at);
  const error = typeof v.error === 'string' && RE_MA_LOI_LLM.test(v.error) ? v.error : null;
  return { ready: v.ready, models, max_concurrency: maxConcurrency, active, timeout_ms: timeoutMs, checked_at: checkedAt, error };
}

/** Kiểm thân việc llm.chat. Cấm mọi khoá chọn địa chỉ, chuyển hướng hay khoá bí mật. */
export function docLlmPayload(v) {
  if (!laDoiTuong(v)) return { ok: false, loi: 'BAD_PAYLOAD' };
  for (const k of Object.keys(v)) if (LLM_KHOA_CAM.has(k)) return { ok: false, loi: 'FORBIDDEN_TARGET' };
  if (!Array.isArray(v.messages) || v.messages.length === 0 || v.messages.length > 100) return { ok: false, loi: 'BAD_MESSAGES' };
  const messages = [];
  for (const m of v.messages) {
    if (!laDoiTuong(m) || !RE_VAI_LLM.has(m.role)) return { ok: false, loi: 'BAD_MESSAGES' };
    if (m.content != null && typeof m.content !== 'string' && !Array.isArray(m.content)) return { ok: false, loi: 'BAD_MESSAGES' };
    const sach = { role: m.role, content: m.content ?? null };
    if (typeof m.tool_call_id === 'string' && m.tool_call_id.length <= 120) sach.tool_call_id = m.tool_call_id;
    if (Array.isArray(m.tool_calls) && m.tool_calls.length <= 32) sach.tool_calls = m.tool_calls;
    if (typeof m.name === 'string' && m.name.length <= 120) sach.name = m.name;
    messages.push(sach);
  }
  const payload = { messages };
  if (v.model != null) {
    if (typeof v.model !== 'string' || !RE_MO_HINH.test(v.model)) return { ok: false, loi: 'BAD_MODEL' };
    payload.model = v.model;
  }
  if (v.tools != null) {
    if (!Array.isArray(v.tools) || v.tools.length > 32) return { ok: false, loi: 'BAD_TOOLS' };
    payload.tools = v.tools;
  }
  if (v.tool_choice != null) {
    const hopChu = typeof v.tool_choice === 'string' && ['auto', 'none', 'required'].includes(v.tool_choice);
    const hopHam = laDoiTuong(v.tool_choice) && v.tool_choice.type === 'function' && laDoiTuong(v.tool_choice.function) && typeof v.tool_choice.function.name === 'string';
    if (!hopChu && !hopHam) return { ok: false, loi: 'BAD_TOOL_CHOICE' };
    payload.tool_choice = v.tool_choice;
  }
  if (v.temperature != null) {
    if (typeof v.temperature !== 'number' || !Number.isFinite(v.temperature) || v.temperature < 0 || v.temperature > 2) return { ok: false, loi: 'BAD_TEMPERATURE' };
    payload.temperature = v.temperature;
  }
  if (v.max_tokens != null) {
    const n = soTrongKhoang(v.max_tokens, 1, 16384);
    if (n == null) return { ok: false, loi: 'BAD_MAX_TOKENS' };
    payload.max_tokens = n;
  }
  if (v.timeout_ms != null) {
    const n = soTrongKhoang(v.timeout_ms, 1000, LLM_HAN_CHO_TOI_DA_MS);
    if (n == null) return { ok: false, loi: 'BAD_TIMEOUT' };
    payload.timeout_ms = n;
  }
  if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > TOI_DA_LLM_THAN) return { ok: false, loi: 'PAYLOAD_TOO_LARGE' };
  return { ok: true, payload };
}

/** Kết quả Connector gửi lên POST /api/connector/v1/llm/result. */
export function docLlmKetQua(v) {
  if (!laDoiTuong(v)) return null;
  const jobId = docMa('cl', v.job_id);
  if (!jobId || !KET_QUA_LLM.has(v.status)) return null;
  const latencyMs = v.latency_ms == null ? null : soTrongKhoang(v.latency_ms, 0, LLM_HAN_CHO_TOI_DA_MS + 60_000);
  if (v.status === 'DONE') {
    if (!laDoiTuong(v.response) || !Array.isArray(v.response.choices) || !laDoiTuong(v.response.choices[0]?.message)) return null;
    const response = {
      model: typeof v.response.model === 'string' && RE_MO_HINH.test(v.response.model) ? v.response.model : null,
      choices: [v.response.choices[0]],
      ...(laDoiTuong(v.response.usage) ? { usage: v.response.usage } : {}),
    };
    return { jobId, status: 'DONE', response, errorCode: null, error: null, latencyMs };
  }
  const errorCode = typeof v.error_code === 'string' && RE_MA_LOI_LLM.test(v.error_code) ? v.error_code : 'MODEL_ERROR';
  const error = chuGon(v.error, 300);
  return { jobId, status: 'FAILED', response: null, errorCode, error, latencyMs };
}
