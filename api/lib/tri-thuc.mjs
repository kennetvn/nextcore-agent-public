// Dẫn nguồn [n]: đoạn nào đủ điểm, câu trả lời dẫn đúng đoạn nào. Thuần, không import.
export const CAU_CHUA_CO = 'Mình chưa có thông tin về việc này trong tài liệu. Bạn muốn mình chuyển nhân viên hỗ trợ không?';
export const HANG_FULLTEXT_TOI_DA = 10;
export const COSINE_TOI_THIEU = 0.5;
export const duDiem = (k) => (k.hangFulltext !== null && k.hangFulltext <= HANG_FULLTEXT_TOI_DA) || (k.cosine !== null && k.cosine >= COSINE_TOI_THIEU);
/** Thêm kết quả tìm vào bảng (giữ số cũ cho đoạn trùng). Trả các đoạn của LẦN gọi này, đã đánh số. */
export function themVaoBang(bang, ketQua) {
  const out = [];
  for (const k of ketQua) {
    if (!duDiem(k)) continue;
    let d = bang.find((x) => x.chunkId === k.chunkId);
    if (!d) { d = { n: bang.length + 1, chunkId: k.chunkId, sourceId: k.sourceId, diem: k.cosine ?? k.diem, tieuDe: k.tieuDe, url: k.urlNeo ?? k.uri, noiDung: k.noiDung }; bang.push(d); }
    out.push(d);
  }
  return out;
}
export function docSoTrich(s) {
  const out = [];
  for (const m of s.matchAll(/\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g)) for (const x of m[1].split(',')) { const n = Number(x.trim()); if (n > 0 && !out.includes(n)) out.push(n); }
  return out;
}
export function kiemTrich(traLoi, bang) {
  const hopLe = []; const sai = [];
  for (const n of docSoTrich(traLoi)) { const d = bang.find((x) => x.n === n); if (d) hopLe.push(d); else sai.push(n); }
  return { hopLe, sai };
}
export function laTuChoi(s) {
  return /chưa có thông tin|không có thông tin|ngoài phạm vi|không thuộc phạm vi|không hỗ trợ (?:câu|việc|nội dung) này|chỉ (?:có thể )?hỗ trợ (?:các |những )?(?:câu hỏi|thông tin|vấn đề)? ?(?:về|liên quan)|only (?:help|answer|assist)|don.t have (?:that )?information/i.test(s);
}
export function boTrichSai(s, sai) {
  if (!sai.length) return s;
  return s.replace(/\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g, (_m, g) => { const giu = g.split(',').map((x) => x.trim()).filter((x) => !sai.includes(Number(x))); return giu.length ? `[${giu.join(', ')}]` : ''; })
    .replace(/(?<! ) +([.,;:!?])/g, '$1').trim();
}
