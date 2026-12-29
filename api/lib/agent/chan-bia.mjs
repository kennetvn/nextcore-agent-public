// Rào số tiền và câu hứa suông, dùng chung cho mọi vai. Thuần.
// ---- chặn bịa / hứa suông (khớp chan-bia.ts) ------------------------------------------------------------------------------------
// Chữ vào đây có thể là tin khách hoặc trang web dài tới 64 KB: mọi mẫu phải chạy theo độ dài, không theo bình phương. Dãy số dài hơn 15 chữ số không phải số tiền,
// cắt còn 15 để mẫu mở đầu bằng \d+ không dò lại cả dãy từ từng chữ số.
const gonSo = (s) => s.replace(/\d{16,}/g, (m) => m.slice(0, 15));
export function docSoTien(cau) {
  const kq = [];
  const s = gonSo(String(cau).toLowerCase()).replace(/(?<![a-z])[a-z]{2,}(?:-[a-z0-9]+)+/g, ' ').replace(/\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?/g, ' ').replace(/\d{1,2}[:h]\d{2}/g, ' ');
  for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*(tr(?:iệu)?|k|nghìn|ngàn)(\s*rưỡi)?(?![a-zà-ỹ])/g)) {
    const so = /^\d{1,3}(?:[.,]\d{3})+$/.test(m[1]) ? Number(m[1].replace(/[.,]/g, '')) : Number(m[1].replace(',', '.'));
    const heSo = m[2].startsWith('tr') ? 1_000_000 : 1_000;
    const v = so * heSo + (m[3] ? heSo / 2 : 0);
    if (Number.isFinite(v) && v >= 1000) kq.push(Math.round(v));
  }
  for (const m of s.matchAll(/(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*(đ|₫|vnd|vnđ|đồng)?/g)) {
    const sau = s.slice(m.index + m[0].length, m.index + m[0].length + 6);
    if (/^\s*(tr|k|nghìn|ngàn)/.test(sau)) continue;
    const v = Number(m[1].replace(/[.,]/g, ''));
    if (!m[2] && v < 50_000) continue;
    if (Number.isFinite(v) && v >= 1000) kq.push(v);
  }
  return [...new Set(kq)];
}
export function soTrongDuLieu(x, ra = new Set()) {
  if (typeof x === 'number' && Number.isFinite(x)) ra.add(Math.round(x));
  else if (typeof x === 'string') for (const v of docSoTien(x)) ra.add(v);
  else if (Array.isArray(x)) for (const y of x) soTrongDuLieu(y, ra);
  else if (x && typeof x === 'object') for (const y of Object.values(x)) soTrongDuLieu(y, ra);
  return ra;
}
export function soTienBia(traLoi, nguon) {
  const co = [...new Set(nguon)].filter((v) => v >= 1000);
  const hopLe = new Set(co);
  for (let i = 0; i < co.length && i < 60; i++) {
    for (let j = i; j < co.length && j < 60; j++) hopLe.add(co[i] + co[j]);
    for (const k of [2, 3, 4, 5]) hopLe.add(co[i] * k);
  }
  const gan = (v) => [...hopLe].some((h) => Math.abs(h - v) <= Math.max(1000, h * 0.01));
  return docSoTien(traLoi).filter((v) => !gan(v));
}
const tachCau = (s) => String(s).split(/(?<=[.!?\n])/);
export const huaGuiAnh = (t) => tachCau(t).some((c) => !c.trim().endsWith('?') && /(gửi|gởi)\s[^.!?\n]{0,30}(ảnh|hình)/i.test(c));
export const huaHoiLai = (t) => tachCau(t).some((c) => !c.trim().endsWith('?')
  && (/em\s+(xin\s+phép\s+)?(hỏi|check|kiểm\s*tra|xác\s*nhận)\s*(lại|thêm)?[^.!?\n]{0,40}(chủ\s*nhà|bên\s*nhà|rồi\s*(báo|nhắn|gửi)|báo\s*lại|cho\s*chắc|sau)/i.test(c)
    || (/(chuyển|báo|nhờ)(?=\s)[^.!?\n]{0,50}(nhân\s*viên|người\s*phụ\s*trách|bộ\s*phận|quản\s*lý|team|đội\s*(ngũ|hỗ\s*trợ|kỹ\s*thuật|sản\s*phẩm))/i.test(c)
      && !/(nếu|có\s*thể|cần\s*gặp|muốn\s*gặp)/i.test(c))));

// ---- đọc giá chặt: dùng khi có bảng giá, không bỏ qua số nhỏ, không làm tròn ----
const DON_VI_TIEN = '(?:đ|₫|vnđ|vnd|đồng)';
const RE_CO_DON_VI = new RegExp(`(\\d{1,3}(?:[.,]\\d{3}){1,5}|\\d+)\\s*${DON_VI_TIEN}(?!\\p{L})`, 'gu');
const RE_CUOI_DON_VI = new RegExp(`${DON_VI_TIEN}$`);
/** Bỏ chữ chỉ đơn vị tiền đồng ở cuối một ô giá viết thường. */
export const boDonViTien = (s) => s.replace(RE_CUOI_DON_VI, '');
const DO_LUONG = '(?![.,]*\\d|\\s*(?:ml|l|lít|g|gr|gam|kg|mg|cm|mm|m|km|gb|tb|mb|mah|w|v|hz|inch|người|phút|giờ|ngày|tháng|năm)(?!\\p{L}))';
const RE_NGAN_CACH = new RegExp(`(?<![\\d.,])\\d{1,3}(?:[.,]\\d{3})+${DO_LUONG}`, 'gu');
const RE_SO_TRAN = new RegExp(`(?<![\\d.,])[1-9]\\d{3,8}${DO_LUONG}`, 'gu');
/** Mọi số tiền viết trong câu, đúng từng đồng: «25k», «1tr2», «1 triệu 200 nghìn», «25.000/ly», «500đ». Không tính dung tích, ngày giờ, số điện thoại. */
export function docGia(cau) {
  const ra = []; const them = (v) => { if (Number.isFinite(v) && v >= 100) ra.push(Math.round(v)); return ' '; };
  let s = gonSo(String(cau ?? '').normalize('NFC').toLowerCase()).replace(/\+?84\d{9}\b|\b0\d(?:[ .-]?\d){8}\b/g, ' ').replace(/\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/g, ' ').replace(/\d{1,2}(?::|h)\d{2}(?!\d)/g, ' ');
  s = s.replace(/(\d+)\s*(?:triệu|tr)\s*(\d{1,3})\s*(?:k|nghìn|ngàn)(?!\p{L})/gu, (_, a, b) => them(Number(a) * 1e6 + Number(b) * 1e3));
  s = s.replace(/(\d+)\s*(?:triệu|tr)\s*(\d{1,3})(?![.,]*\d)/gu, (_, a, b) => them(Number(a) * 1e6 + Number(b.padEnd(3, '0')) * 1e3));
  s = s.replace(/(\d{1,3}(?:[.,]\d{3}){1,5}|\d+(?:[.,]\d+)?)\s*(tr(?:iệu)?|k|nghìn|ngàn)(\s*rưỡi)?(?!\p{L})/gu, (_, a, d, r) => {
    const so = /^\d{1,3}(?:[.,]\d{3})+$/.test(a) ? Number(a.replace(/[.,]/g, '')) : Number(a.replace(',', '.')); const h = d.startsWith('tr') ? 1e6 : 1e3; return them(so * h + (r ? h / 2 : 0));
  });
  s = s.replace(RE_CO_DON_VI, (_, a) => them(Number(a.replace(/[.,]/g, ''))));
  s = s.replace(RE_NGAN_CACH, (a) => them(Number(a.replace(/[.,]/g, ''))));
  s.replace(RE_SO_TRAN, (a) => (/^(?:19|20)\d\d$/.test(a) ? '' : them(Number(a))));
  return [...new Set(ra)];
}
export const docPhanTram = (s) => [...new Set([...gonSo(String(s ?? '')).matchAll(/(\d+(?:[.,]\d+)?)\s*(?:%|phần trăm)/g)].map((m) => Number(m[1].replace(',', '.'))))];
