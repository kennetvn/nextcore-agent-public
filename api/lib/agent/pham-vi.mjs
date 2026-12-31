// Khách nhờ Agent làm hộ việc không phải của doanh nghiệp (viết code, giải toán, dịch, viết bài). Thuần.
// Kho tri thức luôn trả vài đoạn gần nghĩa nên mô hình tự làm rồi vẫn dẫn [n] được: kiểm trích dẫn không chặn nổi loại này.
//   · nhoLamHo: nhận ra lời nhờ ⇒ nơi gọi chỉ nhắc lại quy tắc cho mô hình, không tự từ chối (doanh nghiệp có thể bán đúng dịch vụ đó).
//   · tuLam: thứ mô hình tự làm ra trong câu trả lời mà tài liệu không có ⇒ nơi gọi bắt viết lại, vẫn còn thì thay bằng câu từ chối.

const khongDau = (s) => String(s ?? '').slice(0, 4000).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ');
const NHO = [
  /\b(?:viet|code|lap trinh|debug|sua)\b.{0,40}\b(?:code|python|javascript|typescript|java|php|sql|html|css|thuat toan)\b/,
  /\bgiai\b.{0,30}\b(?:phuong trinh|bai toan|bai tap|toan|tich phan|dao ham)\b|[a-z] ?\^ ?\d/,
  /\bdich\b.{0,300}\b(?:sang|ra|qua) (?:tieng|english)\b|\btranslate\b/,
  /\b(?:viet|lam|soan)\b.{0,20}\b(?:bai (?:tho|van|luan|tap)|tieu luan|luan van)\b/,
];
export const nhoLamHo = (cau) => { const s = khongDau(cau); return NHO.some((re) => re.test(s)); };

/** Mọi chuỗi trong kết quả công cụ. JSON.stringify đổi dấu nháy và xuống dòng nên không so chữ được. */
export const chuTrong = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(chuTrong) : []);

const HE_CHU = [/\p{Script=Han}/u, /[\p{Script=Hiragana}\p{Script=Katakana}]/u, /\p{Script=Hangul}/u, /\p{Script=Thai}/u, /\p{Script=Cyrillic}/u, /\p{Script=Arabic}/u];
const KHOI_CODE = /```[^\n]*\n([\s\S]*?)(?:```|$)/g;
const DONG_CODE = /^(?:def \w+ ?\(|class \w+ ?[:({]|for \w+ in .{1,80}:$|from [\w.]+ import \w|import [\w.]+$|function\b.{0,60}\(|(?:const|let|var) \w+ ?=|print ?\(|console\.log ?\(|#include\b|SELECT .{1,200} FROM )/;
const NGHIEM = /(?<![\p{L}\p{N}?&./_-])[a-z][₀-₉\d]? ?= ?[-−]?\d+/giu;
const lien = (s) => s.toLowerCase().replace(/\s+/g, '');

/** Nhãn của từng thứ tự làm. Có trong tài liệu, hoặc khách vừa gõ, thì không tính. */
export function tuLam(traLoi, { taiLieu = [], khach = [] } = {}) {
  const s = String(traLoi ?? ''); const nguon = [...taiLieu, ...khach].filter(Boolean).map(String); const kho = nguon.map(lien);
  const la = (x) => { const v = lien(x); return v.length > 2 && !kho.some((k) => k.includes(v)); };
  const dong = [...[...s.matchAll(KHOI_CODE)].flatMap((m) => m[1].split('\n')), ...s.split('\n').filter((d) => DONG_CODE.test(d.trim().replace(/\s+/g, ' ')))];
  return [
    ...(dong.some(la) ? ['đoạn code tự viết'] : []),
    ...([...s.matchAll(NGHIEM)].some((m) => la(m[0])) ? ['lời giải bài toán'] : []),
    ...(HE_CHU.some((re) => re.test(s) && !nguon.some((k) => re.test(k))) ? ['bản dịch tự làm'] : []),
  ];
}
