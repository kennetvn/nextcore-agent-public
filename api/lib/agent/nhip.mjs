// Nhịp và khuôn câu trả lời theo hồ sơ sản phẩm: đếm câu, cắt câu thừa, emoji, tách nhiều tin, nhận ra tiếng Việt hay tiếng Anh. Thuần.
// Lời dặn chỉ nhờ mô hình làm đúng; các hàm ở đây là thứ bảo đảm khách nhận đúng thiết lập.
import { noiTiengAnh } from './giong.mjs';

/** «Đang gõ» phía khách tự tắt sau 5 giây ⇒ nhắc lại trước mốc đó. */
export const NHAC_GO_MS = 4_000;
export const TRAN_TIN = 4;
const TIN_NGAN = 25;

// ---- câu ----
const RE_BUOC = /^\s*(?:\d{1,2}[.)]|[-•*])\s/;
const KHONG_HET_CAU = /(?:^|\s)(?:\d{1,2}|TP|Tp|v\.v|Mr|Mrs|Ms|Dr|St|No|vs|e\.g|i\.e)\.$/;
/** Tách chữ thành các đơn vị giữ nguyên dấu ngăn: { chu, truoc: chữ ngăn đứng trước, buoc: dòng gạch đầu dòng hoặc bước đánh số }. */
function tachDonVi(s) {
  const ra = [];
  for (const [i, dong] of String(s ?? '').split('\n').entries()) {
    if (!dong.trim()) { if (ra.length) ra.at(-1).sau = `${ra.at(-1).sau ?? ''}\n`; continue; }
    const xuong = i && ra.length ? `\n${ra.at(-1).sau ?? ''}` : '';
    if (RE_BUOC.test(dong)) { ra.push({ chu: dong.trimEnd(), truoc: xuong, buoc: true }); continue; }
    let dau = true; let gop = '';
    for (const m of dong.trim().split(/(?<=[.!?…][)\]"'”»]{0,2})\s+/)) {
      gop = gop ? `${gop} ${m}` : m;
      if (KHONG_HET_CAU.test(gop)) continue;
      ra.push({ chu: gop, truoc: dau ? xuong : ' ', buoc: false }); gop = ''; dau = false;
    }
    if (gop) ra.push({ chu: gop, truoc: dau ? xuong : ' ', buoc: false });
  }
  return ra;
}
const ghep = (ds) => ds.map((d, i) => (i ? d.truoc : '') + d.chu).join('').trim();
/** Có chữ hoặc số ngoài đường dẫn và dấu [n]. */
const laCau = (d) => !d.buoc && /[\p{L}\p{N}]/u.test(d.chu.replace(/https?:\/\/\S+/g, '').replace(/\[\d{1,3}\]/g, ''));
/** Số câu văn; bước đánh số, gạch đầu dòng và dòng chỉ có đường dẫn không tính. */
export const demCau = (s) => tachDonVi(s).filter(laCau).length;
/** Giữ `n` câu văn đầu; các bước đánh số giữ đủ vì thiếu một bước là hướng dẫn sai. */
export function catCau(s, n) {
  if (!n || demCau(s) <= n) return s;
  let con = n;
  return ghep(tachDonVi(s).filter((d) => !laCau(d) || con-- > 0));
}

// ---- emoji ----
const RE_EMOJI = /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|[\u{1F000}-\u{1FAFF}])(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*/gu;
export const demEmoji = (s) => [...String(s ?? '').matchAll(RE_EMOJI)].length;
/** muc: KHONG bỏ hết · TOI_DA_1 giữ cái đầu · còn lại giữ nguyên. */
export function locEmoji(s, muc) {
  if (muc !== 'KHONG' && muc !== 'TOI_DA_1') return s;
  let con = muc === 'KHONG' ? 0 : 1;
  return s.replace(new RegExp(`[ \\t]*${RE_EMOJI.source}`, 'gu'), (m) => (con-- > 0 ? m : '')).replace(/^[ \t]+/gm, (m, i) => (i === 0 ? '' : m)).trim();
}

// ---- tiếng ----
const CHU_VIET = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const TU_VIET = new Set('ban minh em anh chi khong duoc la co cho gia bao nhieu cai dat sao the nao nha nhe vay gi voi cua va mua goi tra loi giup hoi con'.split(' '));
const TU_ANH = new Set('the a an is are am was were be do does did can could will would should have has had i you we they he she it my your our this that these those what how when where which who why and or but not to of in on for with from about if there please want need help price much many cost use using get buy install download update account language'.split(' '));
/** 'VI' · 'EN' · null (không đủ chữ để biết, hoặc tiếng khác). Tên nút tiếng Việt nằm trong câu tiếng Anh không làm câu đó thành tiếng Việt. */
export function tiengCua(s) {
  const tu = String(s ?? '').normalize('NFC').replace(/https?:\/\/\S+/g, ' ').toLowerCase().match(/\p{L}+(?:'\p{L}+)?/gu) ?? [];
  if (!tu.length) return null;
  const dau = tu.filter((w) => CHU_VIET.test(w)).length; const anh = tu.filter((w) => TU_ANH.has(w.split("'")[0])).length; const viet = dau + tu.filter((w) => TU_VIET.has(w)).length;
  if (viet > anh && (dau / tu.length >= 0.25 || viet / tu.length >= 0.3)) return 'VI';
  return anh >= 2 && anh > viet && anh / tu.length >= 0.2 ? 'EN' : null;
}
/** Ghi tiếng khách đang viết vào giọng của lượt; chỉ cần khi hồ sơ đặt «theo khách». Tin mới quá ngắn để biết ⇒ xét các tin trước. */
export const theoTieng = (g, tinMoi, tinTruoc = '') => (g?.ngonNgu === 'THEO_KHACH' ? { ...g, tieng: tiengCua(tinMoi) ?? tiengCua(tinTruoc) } : g);

// ---- khuôn của câu trả lời ----
/** Điều câu trả lời làm sai so với hồ sơ mà mô hình phải tự viết lại; [] = đạt hoặc hồ sơ không khai. */
export function loiKhuon(g, s) {
  const ra = []; const n = g?.soCau ? demCau(s) : 0; const tieng = g?.ngonNgu ? tiengCua(s) : null;
  if (n > g?.soCau) ra.push(`có ${n} câu, chỉ được tối đa ${g.soCau} câu (bước đánh số không tính): giữ ý khách hỏi, bỏ phần thừa`);
  if (noiTiengAnh(g) && tieng === 'VI') ra.push('viết bằng tiếng Việt, phải viết hoàn toàn bằng tiếng Anh');
  if (tieng === 'EN' && (g.ngonNgu === 'VI' || g.tieng === 'VI')) ra.push('viết bằng tiếng Anh, phải viết hoàn toàn bằng tiếng Việt');
  return ra;
}
/** Bước cuối trước khi gửi: cắt câu thừa, lọc emoji. Chỉ bỏ bớt, không thêm chữ, nên câu đã qua các rào thì vẫn qua. */
export const chotKhuon = (g, s) => (s ? locEmoji(catCau(s, g?.soCau), g?.tinhCach?.emoji) || s : s);

// ---- tách tin ----
/** Một câu trả lời thành nhiều tin ngắn, mỗi ý một tin, tối đa TRAN_TIN. Câu quá ngắn đi cùng câu sau; các bước đi liền với câu dẫn; khối nguồn đi với tin cuối. */
export function tachTin(s) {
  const [than, ...nguon] = String(s ?? '').split('\n\nNguồn:\n'); const duoi = nguon.length ? `\n\nNguồn:\n${nguon.join('\n\nNguồn:\n')}` : '';
  const nhom = [];
  for (const d of tachDonVi(than)) {
    const cuoi = nhom.at(-1);
    if (cuoi && (d.buoc || !laCau(d) || ghep(cuoi).length < TIN_NGAN)) cuoi.push(d); else nhom.push([d]);
  }
  if (nhom.length > 1 && ghep(nhom.at(-1)).length < TIN_NGAN) nhom.splice(-2, 2, nhom.slice(-2).flat());
  while (nhom.length > TRAN_TIN) nhom.splice(-2, 2, nhom.slice(-2).flat());
  const tin = nhom.map(ghep).filter(Boolean);
  if (!tin.length) return [String(s ?? '')];
  tin[tin.length - 1] += duoi;
  return tin;
}
