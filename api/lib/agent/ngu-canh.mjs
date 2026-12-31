// Ngữ cảnh hội thoại dùng chung cho mọi vai: lịch sử chat, trạng thái chờ nhân viên. Thuần.
// ---- lịch sử chat ⇒ tin cho mô hình ----------------------------------------
const TEN_LOAI = { image: 'ảnh', sticker: 'sticker (hình biểu cảm, không có chữ, thường là lời chào hoặc cảm xúc)', video: 'video', audio: 'tin nhắn thoại', location: 'vị trí', file: 'tệp' };
export function tomTatDinhKem(att, ai) {
  if (Array.isArray(att)) att = att.filter((a) => !(a && typeof a === 'object' && a.type === 'link'));
  if (!Array.isArray(att) || att.length === 0) return '';
  const dem = new Map();
  for (const a of att) { const ten = TEN_LOAI[a && typeof a === 'object' ? String(a.type ?? '') : ''] ?? 'tệp'; dem.set(ten, (dem.get(ten) ?? 0) + 1); }
  const vat = [...dem].map(([ten, n]) => `${n} ${ten}`).join(', ');
  return ai === 'khách' ? ` [khách gửi ${vat}]` : ` [đã gửi khách ${vat}]`;
}
/** Tin khách tới trong lúc lượt trước đang soạn nằm TRƯỚC câu trả lời của lượt đó mà chưa ai trả lời ⇒ đưa về cuối để lượt này trả lời.
 *  rows = [hướng, chữ, đính kèm, is_bot, mã], cũ trước. daXuLy = mã tin khách cuối đã có lượt xử lý; vắng ⇒ giữ nguyên. Nhân viên đã nhắn sau đó ⇒ coi như đã trả lời. */
export function xepTinMoi(rows, daXuLy) {
  if (daXuLy == null) return rows;
  const nguoi = rows.findLastIndex((r) => r[0] === 'OUT' && r[3] !== '1');
  const moi = new Set(rows.filter((r, i) => i > nguoi && r[0] === 'IN' && r[4] != null && BigInt(r[4]) > BigInt(daXuLy)));
  return moi.size ? [...rows.filter((r) => !moi.has(r)), ...moi] : rows;
}

const PLACEHOLDER_THOAI = /^(?:tin nhắn thoại|\[tin thoại\])$/i;
/** Trợ lý chờ tin thoại thành chữ tối đa chừng này: nhịp quét 5 s + nạp mô hình + tin dài 180 s ở tốc độ 4 lần thời gian thực. */
export const CHO_CHUYEN_CHU_MS = 60_000;
/** Lời khách trong tin thoại đã nghe rõ; chưa nghe được hoặc nghe chưa chắc ⇒ null. */
export const chuThoai = (thoai) => (thoai?.trangThai === 'xong' && typeof thoai.chu === 'string' && thoai.chu.trim() ? thoai.chu.trim() : null);
function dinhDangThoai(thoai) {
  if (!thoai || typeof thoai !== 'object') return '';
  const chu = chuThoai(thoai);
  if (chu) return `[tin thoại khách gửi, đã chuyển thành chữ: "${chu}"]`;
  if (thoai.trangThai === 'khong-chac' || thoai.trangThai === 'loi') {
    const ly = typeof thoai.lyDo === 'string' && thoai.lyDo.trim() ? `: ${thoai.lyDo.trim()}` : '';
    return `[tin thoại khách gửi nhưng máy nghe chưa chắc${ly} — KHÔNG đoán nội dung; lịch sự hỏi lại khách (nhờ gõ chữ hoặc gửi lại rõ hơn) hoặc gọi chuyen_nhan_vien]`;
  }
  return '';
}

export function dungLichSu(tin) {
  const out = [];
  for (const m of tin) {
    const thoaiChu = m.dir === 'IN' ? dinhDangThoai(m.thoai) : '';
    const textGoc = String(m.text ?? '').trim();
    const than = thoaiChu && (!textGoc || PLACEHOLDER_THOAI.test(textGoc)) ? thoaiChu : `${textGoc}${thoaiChu ? ` ${thoaiChu}` : ''}`;
    const noiDung = `${than}${thoaiChu ? '' : tomTatDinhKem(m.att, m.dir === 'IN' ? 'khách' : 'đã gửi khách')}`.trim();
    if (!noiDung) continue;
    const role = m.dir === 'IN' ? 'user' : 'assistant';
    const dong = role === 'assistant' && !m.bot ? `(nhân viên đã trả lời) ${noiDung}` : noiDung;
    const cuoi = out.at(-1);
    if (cuoi && cuoi.role === role) cuoi.content = `${cuoi.content}\n${dong}`; else out.push({ role, content: dong });
  }
  return out;
}

// ---- chờ nhân viên ----------------------------------------------------------------------------------------
export const CAU_CHO_NHAN_VIEN = 'Nhân viên chưa tiếp nhận — trong lúc chờ, mình vẫn hỗ trợ bạn.';
export function docChoNhanVien(meta) {
  const c = meta?.choNhanVien;
  return c && typeof c.luc === 'string' && !Number.isNaN(Date.parse(c.luc)) ? c : null;
}
export const moDauKhiCho = (cho, t, cau = CAU_CHO_NHAN_VIEN) => (!cho || cho.daBao || t.startsWith(cau) ? t : `${cau}\n${t}`);
export function khoiChoNhanVien(cho) {
  if (!cho) return '';
  return `\n\nĐANG CHỜ NHÂN VIÊN: hội thoại đã chuyển nhân viên lúc ${cho.luc.slice(11, 16)} UTC${cho.lyDo ? ` (${String(cho.lyDo).slice(0, 160)})` : ''} nhưng nhân viên CHƯA tiếp nhận.
- Vẫn trả lời khách bình thường bằng dữ liệu/công cụ của bạn; không bỏ mặc khách. KHÔNG gọi chuyen_nhan_vien lại (đã chuyển rồi).
- Không lặp câu "đã chuyển nhân viên" ở mọi tin${cho.daBao ? '' : '; hệ thống tự thêm một câu báo đang chờ vào đầu tin này, bạn KHÔNG viết câu đó'}.`;
}
