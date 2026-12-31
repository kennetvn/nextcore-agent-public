// Mô hình đặt ở trang LLM. Khoá được mã hoá trong tệp dữ liệu và không bao giờ trả lại cho trình duyệt.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { taoMoHinh } from './mo-hinh.mjs';

const NHA_CUNG_CAP = {
  OPENAI: { ten: 'OpenAI', goc: 'https://api.openai.com/v1', them: (m) => (/^(o\d|gpt-[5-9])/i.test(m) ? { max_tokens: null, temperature: null, max_completion_tokens: 4000 } : {}) },
  GEMINI: { ten: 'Google Gemini', goc: 'https://generativelanguage.googleapis.com/v1beta/openai', them: () => ({ max_tokens: 2000 }) },
  ANTHROPIC: { ten: 'Anthropic Claude', goc: 'https://api.anthropic.com/v1' },
  DEEPSEEK: { ten: 'DeepSeek', goc: 'https://api.deepseek.com/v1' },
  OPENROUTER: { ten: 'OpenRouter', goc: 'https://openrouter.ai/api/v1' },
  GROQ: { ten: 'Groq', goc: 'https://api.groq.com/openai/v1' },
  TU_CHON: { ten: 'Địa chỉ kiểu OpenAI', goc: null },
};
const CHU_LOI = {
  KHOA_SAI: 'Nhà cung cấp từ chối khoá: sai, đã thu hồi hoặc thiếu quyền', HET_TIEN: 'Tài khoản ở nhà cung cấp đã hết số dư hoặc hạn mức', MO_HINH: 'Nhà cung cấp không có mô hình này, hoặc khoá không được dùng nó',
  QUA_NHANH: 'Nhà cung cấp báo gọi quá nhanh', MAY_CHU: 'Máy chủ mô hình không trả lời hoặc đang lỗi', CONG_CU: 'Mô hình không gọi được công cụ nên Agent không dùng được', YEU_CAU: 'Nhà cung cấp từ chối yêu cầu',
  GIAI_MA: 'Không đọc được khoá đã lưu, cần nhập lại',
};
const maLoi = ({ status, message = '' }) => {
  if (!status || status >= 500 || status === 408) return 'MAY_CHU';
  if (status === 402 || /insufficient.?(quota|balance|credit|fund)|credit balance is too low/i.test(message)) return 'HET_TIEN';
  if (status === 429) return 'QUA_NHANH'; if (status === 404 || /model.{0,120}(not.?found|does not exist|not supported)/i.test(message)) return 'MO_HINH';
  return status === 401 || status === 403 ? 'KHOA_SAI' : 'YEU_CAU';
};
const sai = (loi) => ({ loi });

/** macDinh = mô hình khai trong biến môi trường, dùng khi trang LLM chưa đặt gì. */
export function taoCauHinhMoHinh({ kho, biMat, macDinh = null, now = Date.now, fetchFn = fetch }) {
  const chia = Buffer.from(hkdfSync('sha256', biMat, '', 'khoa-mo-hinh', 32));
  const ma = (s) => { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', chia, iv); return Buffer.concat([iv, c.update(s, 'utf8'), c.final(), c.getAuthTag()]).toString('base64'); };
  const giai = (s) => { const b = Buffer.from(s, 'base64'); const d = createDecipheriv('aes-256-gcm', chia, b.subarray(0, 12)); d.setAuthTag(b.subarray(-16)); return d.update(b.subarray(12, -16), undefined, 'utf8') + d.final('utf8'); };
  const dung = ({ nhaCungCap, diaChi, moHinh }, khoa) => taoMoHinh({ url: diaChi ?? NHA_CUNG_CAP[nhaCungCap].goc, khoa, ten: moHinh, them: NHA_CUNG_CAP[nhaCungCap].them?.(moHinh) ?? {}, fetchFn });
  const doc = () => kho.docCauHinh('llm'); const khoaCua = (c) => (c?.khoa ? giai(c.khoa) : '');
  let dang = null;
  const nap = () => { const c = doc(); if (!c) { dang = null; return; } try { dang = dung(c, khoaCua(c)); } catch { dang = null; kho.ghiCauHinh('llm', { ...c, loi: { ma: 'GIAI_MA', luc: now() } }); } };
  nap();
  const ra = (c = doc()) => (c ? {
    nhaCungCap: c.nhaCungCap, diaChi: c.diaChi ?? NHA_CUNG_CAP[c.nhaCungCap].goc, moHinh: c.moHinh, coKhoa: !!c.khoa, khoaLuc: c.khoa ? new Date(c.khoaLuc).toISOString() : null,
    loi: c.loi ? { ma: c.loi.ma, chu: CHU_LOI[c.loi.ma] ?? null, luc: new Date(c.loi.luc).toISOString() } : null, capNhat: c.capNhat,
  } : null);
  const luu = (c) => { const v = { ...c, loi: null, capNhat: `${now()}-${randomBytes(4).toString('hex')}` }; kho.ghiCauHinh('llm', v); nap(); return ra(v); };

  /** { c, khoa } để gọi, hoặc { loi } bằng chữ cho người đọc. Khoá bỏ trống thì giữ khoá cũ của cùng địa chỉ. */
  function kiem(b) {
    if (typeof b.nhaCungCap !== 'string' || !Object.hasOwn(NHA_CUNG_CAP, b.nhaCungCap)) return sai('Chọn nhà cung cấp');
    const moHinh = typeof b.moHinh === 'string' ? b.moHinh.trim() : ''; if (!/^[\w.\-/@:]{2,120}$/.test(moHinh)) return sai('Tên mô hình dài 2 đến 120 ký tự, gồm chữ, số và . - _ / @ :');
    let diaChi = null;
    if (b.nhaCungCap === 'TU_CHON') {
      let u = null; try { u = new URL(String(b.diaChi ?? '')); } catch { /* báo ở dưới */ }
      if (!u || !/^https?:$/.test(u.protocol) || u.username || u.search || u.hash) return sai('Địa chỉ phải bắt đầu bằng http:// hoặc https:// và không có ? hay #');
      diaChi = `${u.origin}${u.pathname}`.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
    }
    const c = { nhaCungCap: b.nhaCungCap, diaChi, moHinh }; let khoa = '';
    if (b.khoa) { if (typeof b.khoa !== 'string' || !/^[\x21-\x7e]{8,2000}$/.test(b.khoa)) return sai('Khoá dài 8 đến 2000 ký tự, không dấu cách, không dấu tiếng Việt'); khoa = b.khoa; } else {
      // không đem khoá đã lưu gửi tới một địa chỉ khác
      const cu = doc(); if (cu?.khoa && cu.nhaCungCap === c.nhaCungCap && cu.diaChi === diaChi) { try { khoa = khoaCua(cu); } catch { return sai(CHU_LOI.GIAI_MA); } }
    }
    return !khoa && diaChi === null ? sai('Nhập khoá API') : { c, khoa };
  }
  const thu = async (moHinh) => { try { return (await moHinh.thu()) ? { ok: true } : { ok: false, ma: 'CONG_CU', loi: CHU_LOI.CONG_CU }; } catch (e) { const m = maLoi(e); return { ok: false, ma: m, loi: CHU_LOI[m] }; } };

  return {
    lay: () => dang ?? macDinh, ra, cu: (capNhat) => (doc()?.capNhat ?? null) === (capNhat ?? null),
    nhaCungCap: Object.entries(NHA_CUNG_CAP).map(([k, v]) => ({ ma: k, ten: v.ten, diaChi: v.goc })), macDinh: macDinh?.ten ?? null,
    async thuBan(b) { const k = kiem(b); return k.loi ? { ok: false, loi: k.loi } : thu(dung(k.c, k.khoa)); },
    async thuDangLuu() { const c = doc(); if (!c) return null; const kq = dang ? await thu(dang) : { ok: false, ma: 'GIAI_MA', loi: CHU_LOI.GIAI_MA }; if (doc()?.capNhat === c.capNhat) kho.ghiCauHinh('llm', { ...c, loi: kq.ok ? null : { ma: kq.ma, luc: now() } }); return kq; },
    /** Gọi thử được rồi mới lưu. */
    async luuBan(b) { const k = kiem(b); if (k.loi) return k; const kq = await thu(dung(k.c, k.khoa)); if (!kq.ok) return { loi: kq.loi }; return { khoa: luu({ ...k.c, khoa: k.khoa ? ma(k.khoa) : null, khoaLuc: now() }) }; },
    xoa() { kho.ghiCauHinh('llm', null); nap(); },
  };
}
