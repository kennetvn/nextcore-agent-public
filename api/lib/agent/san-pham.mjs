// Bảng sản phẩm tự nhập: tra theo dòng, đọc CSV, rào giá theo đúng dòng đã tra. Thuần, không chạm CSDL, không nhúng.
// Dòng sản phẩm: { id, ma, ten, tenKhac, nhom, gia (số nguyên đồng | null), donVi, conHang, moTa, anh, trangThai: 'BAN' | 'NGUNG' }
import { boDonViTien, docGia, docPhanTram } from './chan-bia.mjs';

export const TRAN_SAN_PHAM = 2000;
export const TRAN_DONG = 8;
const TRAN_CAU = 500;
const catCau = (s) => { const c = String(s ?? ''); return c.length > TRAN_CAU ? c.slice(0, TRAN_CAU).replace(/\S*$/, '') : c; };

// ---- tách chữ, so chữ có dấu và không dấu ----
/** khoa = chữ có dấu, dấu thanh dời về cuối ⇒ «hoà» = «hòa». tho = bỏ hết dấu. */
function motTu(raw) {
  const nfd = raw.normalize('NFD').replace(/đ/g, 'd\u0335');
  const thanh = /[\u0300\u0301\u0303\u0309\u0323]/g;
  const tho = nfd.replace(/[\u0300-\u036f]/g, '');
  return { raw, tho, khoa: nfd.replace(thanh, '') + (nfd.match(thanh) ?? []).join(''), coDau: tho !== nfd };
}
export const tachTu = (s) => (String(s ?? '').normalize('NFC').toLowerCase().replace(/(\d)(?=\p{L})/gu, '$1 ').replace(/(\p{L})(?=\d)/gu, '$1 ').match(/[\p{L}\p{N}]+/gu) ?? []).map(motTu);
const DONG_NGHIA = { cafe: 'cà phê', caphe: 'cà phê', coffee: 'cà phê', cf: 'cà phê', cfe: 'cà phê', sz: 'size' };
const VIET_TAT = { ts: 'trà sữa', st: 'sinh tố', bm: 'bánh mì', nc: 'nước', bmi: 'bánh mì' };
const TU_PHU = new Set(['size', 'loai']);
const TU_BO = tachTu(`a à ạ ơi em anh chị mình tôi tui bạn shop quán cửa hàng ad admin bên nhà cô chú cho hỏi xin với và hay hoặc thì là mà của ở có không ko hok hông hem k kh được đc dc vậy v thế nào sao
  giá bao nhiêu nhiu nhiêu bn bnh bnhiu bnhieu bao tiền thế ạh nha nhé nhỉ hả hở dạ da vâng ừ ok này kia đó đấy đang còn hết bán mua lấy đặt order một hai ba bốn năm sáu bảy tám chín mười cái ly cốc phần suất chiếc hộp gói kg
  tổng cộng tính tất cả luôn nữa thêm nếu muốn cần xem báo giùm giúp dùm hôm nay bây giờ giờ mấy món loại size cỡ sản phẩm mặt hàng menu bảng rẻ mắc đắt giảm bớt khuyến mãi sale ưu đãi xuống về ăn uống dùng rồi vẫn nhưng mỗi per how much is the price of do you have`);
const BO_THO = new Set(TU_BO.map((t) => t.tho)); const BO_KHOA = new Set(TU_BO.map((t) => t.khoa));
const laBo = (t) => (t.coDau ? BO_KHOA.has(t.khoa) : BO_THO.has(t.tho)) || /^\d+$/.test(t.tho);
const bang = (t, v, chat) => t.tho === v.tho && (!chat || !t.coDau || t.khoa === v.khoa);
const moRong = (ds, bo, giuDau) => ds.flatMap((t) => (Object.hasOwn(bo, t.tho) && !t.coDau ? tachTu(bo[t.tho]).map((x) => ({ ...(giuDau ? x : motTu(x.tho)), i: t.i })) : [t]));

/** Khoảng cách sửa chữ, dừng sớm khi vượt trần. */
function lech(a, b, tran) {
  if (Math.abs(a.length - b.length) > tran) return tran + 1;
  let h = Array.from({ length: b.length + 1 }, (_, i) => i); let truoc = null;
  for (let i = 1; i <= a.length; i++) {
    const m = [i];
    for (let j = 1; j <= b.length; j++) {
      m[j] = Math.min(h[j] + 1, m[j - 1] + 1, h[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (truoc && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) m[j] = Math.min(m[j], truoc[j - 2] + 1);
    }
    truoc = h; h = m;
  }
  return h[b.length];
}

/** Tên chính + các tên khác của một dòng, tách chữ sẵn. */
function bienThe(sp) {
  return [sp.ten, ...String(sp.tenKhac ?? '').split(/[,;\n]/)].map((x) => moRong(tachTu(x), DONG_NGHIA, true)).filter((x) => x.length)
    .map((du) => { const chinh = du.filter((t) => !TU_PHU.has(t.tho)); return { chinh: chinh.length ? chinh : du, du, dau: du.map((t) => t.tho[0]).join('') }; });
}

/** Chỗ trong câu chứa đủ tên, các chữ nằm gần nhau. Trả tập vị trí hoặc null. */
function timDu(cau, v, chat, bo = null) {
  const c = cau.filter((t) => !bo?.has(t.i)).flatMap((t) => {
    const k = !t.coDau && t.la && t.tho.length >= 2 && t.tho.length <= 6 ? v.dau.indexOf(t.tho) : -1; // «bmt» ⇒ bánh mì thịt
    return k < 0 ? [t] : v.du.slice(k, k + t.tho.length).map((x) => ({ ...x, i: t.i }));
  });
  if (!v.chinh.every((x) => c.some((t) => bang(t, x, chat)))) return null;
  for (let s = 0; s < c.length; s++) {
    if (!v.chinh.some((x) => bang(c[s], x, chat))) continue;
    const cua = c.slice(s, s + v.chinh.length + 3); const dung = new Set();
    if (v.chinh.every((x) => { const j = cua.findIndex((t, k) => !dung.has(k) && bang(t, x, chat)); if (j >= 0) dung.add(j); return j >= 0; })) return new Set([...dung].map((j) => cua[j].i));
  }
  return null;
}

/**
 * Tra các dòng khớp với chữ của khách. ds = mọi dòng của doanh nghiệp (kể cả đã ngừng bán).
 * Trả { muc, dong, con, gan, la }: muc = DU (câu có đủ tên món) · HO (chỉ nói một phần tên, có thể nhiều món) · GAN (chỉ có món gần giống, KHÔNG phải món khách hỏi) · KHONG.
 * Gõ không dấu ⇒ trả mọi món trùng chữ («banh dua» ⇒ cả dừa lẫn dứa); có dấu ⇒ đúng dấu.
 */
export function traSanPham(ds, cauHoi) {
  const sp = ds.map((x) => ({ x, bt: bienThe(x) })); const vocab = new Map();
  for (const { bt } of sp) for (const v of bt) for (const t of v.du) (vocab.get(t.tho) ?? vocab.set(t.tho, []).get(t.tho)).push(t);
  let cau = moRong(tachTu(catCau(cauHoi)).map((t, i) => ({ ...t, i })), DONG_NGHIA, false);
  cau = cau.flatMap((t) => (!vocab.has(t.tho) && VIET_TAT[t.tho] && !t.coDau && tachTu(VIET_TAT[t.tho]).every((x) => vocab.has(x.tho)) ? moRong([t], VIET_TAT, false) : [t]));
  cau = cau.map((t) => {
    if (vocab.has(t.tho) || t.coDau || laBo(t) || t.tho.length < 5) return t;
    const tran = t.tho.length >= 8 ? 2 : 1; const gan = [...vocab.keys()].filter((k) => k.length >= 4 && lech(t.tho, k, tran) <= tran);
    return gan.length === 1 ? { ...motTu(gan[0]), i: t.i } : t;
  }).map((t) => ({ ...t, la: !vocab.has(t.tho) }));
  // «cho m hỏi»: m là mình, không phải size M; «da cho em hỏi»: da là dạ, không phải đá
  cau = cau.filter((t, k) => !(t.tho === 'm' && ['cho', 'ban', 'gium', 'giup', 'voi'].includes(cau[k - 1]?.tho)) && !(t.tho === 'da' && !t.coDau && (k === 0 || ['cho', 'em', 'shop', 'ban', 'minh', 'anh', 'chi'].includes(cau[k + 1]?.tho))));

  const du = (chat, toiThieu) => sp.map(({ x, bt }) => {
    for (const v of bt) if (v.chinh.length >= toiThieu) { const cho = timDu(cau, v, chat); if (cho) return { x, v, cho }; }
    return null;
  }).filter(Boolean);
  let day = du(true, 1);
  if (!day.length) day = du(false, 2); // gõ sai dấu, hoặc tên trong bảng viết không dấu
  if (day.length) {
    // «cà phê sữa đá» đã khớp thì bỏ «cà phê sữa», trừ khi khách nhắc riêng cả hai
    const con = day.filter((p) => !day.some((o) => o !== p && o.v.chinh.length > p.v.chinh.length && p.v.chinh.every((t) => o.v.chinh.some((y) => y.tho === t.tho)) && !timDu(cau, p.v, false, o.cho)));
    const dung = new Set(con.flatMap((p) => [...p.cho]));
    return { muc: 'DU', dong: con.slice(0, TRAN_DONG).map((p) => p.x), con: Math.max(0, con.length - TRAN_DONG), gan: [], la: cau.filter((t) => !dung.has(t.i) && t.la && !laBo(t)).map((t) => t.raw) };
  }

  const coTrong = (t) => (vocab.get(t.tho) ?? []).some((v) => bang(t, v, true));
  const noiDung = cau.filter((t) => !laBo(t)); const biet = noiDung.filter(coTrong); const la = noiDung.filter((t) => !coTrong(t)).map((t) => t.raw);
  if (!biet.length) return { muc: 'KHONG', dong: [], con: 0, gan: [], la };
  const diem = sp.map(({ x, bt }) => ({ x, d: Math.max(...bt.map((v) => biet.filter((t) => v.du.some((y) => bang(t, y, true))).length)) })).filter((p) => p.d > 0).sort((a, b) => b.d - a.d);
  const tron = diem.filter((p) => p.d === biet.length);
  if (tron.length && !la.length) return { muc: 'HO', dong: tron.slice(0, TRAN_DONG).map((p) => p.x), con: Math.max(0, tron.length - TRAN_DONG), gan: [], la };
  return { muc: 'GAN', dong: [], con: 0, gan: diem.filter((p) => p.d >= Math.ceil(biet.length / 2) && p.x.trangThai === 'BAN').slice(0, 5).map((p) => p.x.ten), la };
}

/** Mô hình hay tự thêm dấu cho chữ khách gõ không dấu («banh dua» ⇒ «bánh dừa»): trả các chữ đó về đúng như khách gõ. */
export function giuChuKhach(q, khachNoi) {
  const khach = khachNoi.flatMap((s) => tachTu(s));
  return tachTu(q).map((t) => (t.coDau && khach.some((k) => k.tho === t.tho && !k.coDau) && !khach.some((k) => k.khoa === t.khoa && k.coDau) ? t.tho : t.raw)).join(' ');
}

const RE_HOI_GIA = /\b(gia|bao nhieu|nhieu tien|nhiu|nhieu|bn|bnh|bnhiu|bnhieu|may (?:k|tien)|tien|con (?:hang|khong|ko|k|ban)|het hang|giam|bot|khuyen mai|uu dai|sale|co ban|ban (?:khong|ko|k)|mua|lay|dat|order|tong|tinh|price|how much)\b|\b\d+ (?:k|tr|trieu|nghin|ngan|d)\b/;
/** Câu hỏi giá, hỏi còn hàng, hoặc «có … không». */
export function hoiGia(s) {
  const c = tachTu(s).map((t) => t.tho).join(' '); if (RE_HOI_GIA.test(c)) return true;
  const co = c.search(/\bco\b/); return co >= 0 && /\b(?:khong|ko|k|hok|hong)\b/.test(c.slice(co + 2));
}

// ---- đưa cho mô hình ----
export const chuGia = (g) => `${String(g).replace(/\B(?=(\d{3})+$)/g, '.')}đ`;
export const tinhTrang = (sp) => (sp.trangThai === 'NGUNG' ? 'đã ngừng bán' : sp.conHang ? 'còn hàng' : 'tạm hết hàng');
/** Dòng đã ngừng bán không kèm giá, để không ai báo giá món không còn bán. */
export const giaHien = (sp) => (sp.trangThai === 'NGUNG' ? null : sp.gia == null ? 'chưa có giá trong bảng' : `${chuGia(sp.gia)}${sp.donVi ? `/${sp.donVi}` : ''}`);
export const dongChoMoHinh = (sp, n) => ({ n, ten: sp.ten, ...(giaHien(sp) ? { gia: giaHien(sp) } : {}), tinhTrang: tinhTrang(sp), ...(sp.nhom ? { nhom: sp.nhom } : {}), ...(sp.moTa ? { moTa: sp.moTa.slice(0, 300) } : {}) });
/** Câu tự soạn từ bảng, dùng khi mô hình viết hai lần vẫn sai số. */
export const cauTuBang = (dong) => dong.map(({ sp, n }) => `${sp.ten}: ${[giaHien(sp), tinhTrang(sp)].filter(Boolean).join(', ')} [${n}].`).join('\n');

// ---- rào giá: số trong câu phải là số của đúng dòng được dẫn ----
const SO_CHU = { hai: 2, ba: 3, 'bốn': 4, bon: 4, 'năm': 5, 'sáu': 6, sau: 6, 'bảy': 7, bay: 7, 'tám': 8, tam: 8, 'chín': 9, chin: 9, 'mười': 10, muoi: 10 };
const soLuong = (khachNoi) => [...new Set(khachNoi.flatMap((s) => [...String(s).toLowerCase().matchAll(/(?<![\d.,])\d{1,3}(?![\d.,]*\d|\s*(?:k|tr|đ|%))|\p{L}+/gu)].map((m) => (/^\d/.test(m[0]) ? Number(m[0]) : SO_CHU[m[0]])).filter((k) => k >= 2 && k <= 999)))].slice(0, 6);
const RE_UU_DAI = /giảm|bớt|khuyến mãi|khuyến mại|ưu đãi|tặng|miễn phí|freeship|discount/i;
const chuoiTu = (s) => ` ${tachTu(s).map((t) => t.khoa).join(' ')} `;

/** Khách gõ không dấu mà nhiều món đang bán chỉ khác nhau ở dấu («banh dua» ⇒ dừa, dứa) ⇒ các món phải nêu đủ. Khách đã gõ có dấu tên một món thì không còn mơ hồ. */
export function monTrungChu(dong, khachNoi = []) {
  const nhom = new Map(); const noi = khachNoi.map(chuoiTu);
  for (const d of dong ?? []) if (d.sp.trangThai === 'BAN') { const k = tachTu(d.sp.ten).map((t) => t.tho).join(' '); nhom.set(k, [...(nhom.get(k) ?? []), d]); }
  return [...nhom.values()].filter((ds) => ds.length > 1 && !ds.some((d) => tachTu(d.sp.ten).some((t) => t.coDau) && noi.some((s) => s.includes(chuoiTu(d.sp.ten))))).flat();
}

/** Số tiền được phép viết ở một đoạn dẫn các dòng này: giá, giá × số lượng khách nói, tổng hai hoặc ba món (đoạn dẫn quá 20 dòng thì chỉ tổng hai món: số tổ hợp tăng theo lập phương). */
function soDuocPhep(dong, sl) {
  const dem = new Map(); const ra = new Set(); // một dòng dẫn lặp nhiều lần: lần thứ tư trở đi không thêm tổng nào mới
  const nhan = dong.filter((d) => d.sp.trangThai === 'BAN' && d.sp.gia != null && dem.set(d, (dem.get(d) ?? 0) + 1).get(d) <= 3).map((d) => [1, ...sl].map((k) => d.sp.gia * k)); const ba = nhan.length <= 20;
  for (const d of new Set(dong)) for (const v of docGia([d.sp.ten, d.sp.moTa, d.sp.nhom].join(' '))) ra.add(v);
  nhan.forEach((a, i) => { for (const x of a) { ra.add(x); nhan.slice(i + 1).forEach((b, j) => { for (const y of b) { ra.add(x + y); if (ba) for (const c of nhan.slice(i + j + 2)) for (const z of c) ra.add(x + y + z); } }); } });
  return ra;
}

/**
 * Soát câu trả lời khi doanh nghiệp có bảng sản phẩm. bangDan = bảng đánh số của lượt (dòng sản phẩm có `sp`, đoạn tài liệu có `noiDung`); them = chữ khác được coi là có nguồn (lời dặn của luật); trung = các dòng khớp tên khách hỏi.
 * Mỗi đoạn kết thúc bằng [n] chỉ được mang số của các dòng n. Trả danh sách lỗi, rỗng = đạt.
 */
export function soatGia(traLoi, bangDan, { khachNoi = [], them = '', trung = null } = {}) {
  const loi = []; const mo = monTrungChu(trung, khachNoi); const caCau = chuoiTu(traLoi);
  if (docGia(traLoi).length && mo.some((d) => !caCau.includes(chuoiTu(d.sp.ten)))) loi.push(`khách gõ không dấu, chưa rõ là món nào, phải nêu giá của cả ${mo.map((d) => `«${d.sp.ten}» [${d.n}]`).join(' và ')}`);
  const sl = soLuong(khachNoi); const theoN = new Map(bangDan.map((d) => [d.n, d]));
  const RE = /(?<!\s)(?:\s*\[\d{1,3}(?:\s*,\s*\d{1,3})*\])+/g; const doan = []; let dau = 0;
  for (const m of String(traLoi).matchAll(RE)) { doan.push({ chu: traLoi.slice(dau, m.index), ns: [...m[0].matchAll(/\d+/g)].map((x) => Number(x[0])) }); dau = m.index + m[0].length; }
  const cuoi = traLoi.slice(dau); if (cuoi.trim()) doan.push({ chu: cuoi, ns: [...new Set(doan.flatMap((d) => d.ns))] });
  const phepThem = new Set(docGia(them)); const ptThem = docPhanTram(them);
  for (const { chu, ns } of doan) {
    const dan = ns.map((n) => theoN.get(n)).filter(Boolean); const dong = dan.filter((d) => d.sp); const tai = dan.filter((d) => !d.sp).map((d) => `${d.tieuDe ?? ''} ${d.noiDung}`).join('\n');
    const phep = soDuocPhep(dong, sl); for (const v of docGia(tai)) phep.add(v);
    loi.push(...docGia(chu).filter((v) => !phep.has(v) && !phepThem.has(v)).map(chuGia));
    if (/(?:mươi|mười|trăm|lăm|rưỡi|một|hai|ba|bốn|năm|sáu|bảy|tám|chín)\s+(?:nghìn|ngàn|triệu)|\$\s*\d|\d\s*(?:usd|đô)(?!\p{L})/iu.test(chu)) loi.push('giá viết bằng chữ hoặc ngoại tệ, hãy viết số tiền đồng như trong bảng');
    const nguonChu = [tai, them, ...dong.map((d) => `${d.sp.ten} ${d.sp.moTa ?? ''}`)].join('\n'); const pt = new Set([...docPhanTram(nguonChu), ...ptThem]);
    loi.push(...docPhanTram(chu).filter((v) => !pt.has(v)).map((v) => `${v}%`));
    const cau = chu.split(/(?<=[.!?\n])/);
    if (!RE_UU_DAI.test(nguonChu) && cau.some((c) => RE_UU_DAI.test(c) && !/không|chưa|\bko\b|nếu|nhân viên|\?\s*$/i.test(c))) loi.push('ưu đãi không có trong bảng');
    if (dong.length && dong.every((d) => d.sp.trangThai === 'NGUNG' || !d.sp.conHang) && cau.some((c) => /còn hàng|còn bán|đang bán|sẵn hàng/i.test(c) && !/không|chưa|hết|ngừng/i.test(c))) loi.push('món này không còn hàng');
    if (dong.length && docGia(chu).length) {
      const s = chuoiTu(chu); const co = (d) => s.includes(chuoiTu(d.sp.ten)); const nham = bangDan.find((d) => d.sp && !ns.includes(d.n) && co(d));
      if (nham && !dong.some(co)) loi.push(`giá của món khác gắn vào «${nham.sp.ten}»`);
    }
  }
  return [...new Set(loi)];
}

// ---- nhập ----
const chuO = (v, max) => { const s = String(v ?? '').replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
export const khoaTen = (ten) => String(ten).normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
const DAU_HANG = /^\s*(?:liên hệ|lien he|lh|chưa có|-|—|\/)?\s*$/i;
/** Ô giá trong bảng ⇒ { gia } (số nguyên đồng hoặc null) hay { loi }. Không đoán: «25» và «20k-25k» là lỗi. */
export function docOGia(v) {
  if (typeof v === 'number') v = String(v);
  const s = String(v ?? '').toLowerCase().trim(); if (DAU_HANG.test(s)) return { gia: null };
  const gon = boDonViTien(s.replace(/\s+/g, '')); let g = null; let m;
  if ((m = /^(\d+)(?:tr|triệu)(\d{1,3})$/.exec(gon))) g = Number(m[1]) * 1e6 + Number(m[2].padEnd(3, '0')) * 1e3;
  else if ((m = /^(\d+(?:[.,]\d{1,2})?)(k|nghìn|ngàn|tr|triệu)$/.exec(gon))) g = Number(m[1].replace(',', '.')) * (m[2].startsWith('t') ? 1e6 : 1e3);
  else if ((m = /^(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]00?)?$/.exec(gon))) g = Number(m[1].replace(/[.,]/g, ''));
  if (g == null) return { loi: `Giá «${s.slice(0, 40)}» không đọc được, ghi một số như 25.000` };
  g = Math.round(g);
  return g < 100 ? { loi: `Giá «${s.slice(0, 40)}» quá nhỏ, ghi đủ số tiền đồng (25.000, không ghi 25); chưa có giá thì để trống` } : g > 999_999_999_999 ? { loi: 'Giá quá lớn' } : { gia: g };
}
function docCo(v) {
  if (v === true || v === false) return v;
  const s = khoaTen(v ?? ''); if (/^\d+([.,]\d+)?$/.test(s)) return Number(s.replace(',', '.')) > 0;
  if (['', 'có', 'co', 'còn', 'con', 'còn hàng', 'con hang', 'x', 'yes', 'true'].includes(s)) return true;
  return ['không', 'khong', 'hết', 'het', 'hết hàng', 'het hang', 'tạm hết', 'no', 'false'].includes(s) ? false : null;
}
/** Kiểm một dòng do người nhập hoặc từ CSV. Chỉ trả các trường có trong `v`. */
export function kiemSanPham(v, { moi = true } = {}) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, loi: 'Dòng sản phẩm không hợp lệ' };
  const ra = {};
  if (moi || v.ten !== undefined) {
    ra.ten = chuO(v.ten, 201); if (!ra.ten || !tachTu(ra.ten).length) return { ok: false, loi: 'Thiếu tên sản phẩm' };
    if (ra.ten.length > 200) return { ok: false, loi: 'Tên dài quá 200 chữ' };
  }
  for (const [k, max] of [['ma', 64], ['tenKhac', 500], ['nhom', 120], ['donVi', 40], ['moTa', 1000]]) if (v[k] !== undefined) ra[k] = chuO(v[k], max);
  if (v.anh !== undefined) { ra.anh = chuO(v.anh, 500); if (ra.anh && !/^https:\/\/[^\s"'<>]+$/.test(ra.anh)) return { ok: false, loi: 'Link ảnh phải bắt đầu bằng https://' }; }
  if (v.gia !== undefined) { const g = docOGia(v.gia); if (g.loi) return { ok: false, loi: g.loi }; ra.gia = g.gia; }
  if (v.conHang !== undefined) { ra.conHang = docCo(v.conHang); if (ra.conHang === null) return { ok: false, loi: `Ô còn hàng «${String(v.conHang).slice(0, 40)}» không đọc được, ghi «còn», «hết» hoặc số tồn` }; }
  return { ok: true, sp: ra };
}

const COT = {
  ten: 'tên|tên sản phẩm|tên món|tên hàng|tên hàng hóa|tên hàng hoá|sản phẩm|món|name|product', gia: 'giá|giá bán|đơn giá|giá tiền|giá (đ)|giá (vnd)|giá bán (đ)|price', donVi: 'đơn vị|đơn vị tính|đvt|unit',
  ma: 'mã|mã hàng|mã sản phẩm|mã sp|sku|code', tenKhac: 'tên khác|tên gọi khác|viết tắt|alias', nhom: 'nhóm|nhóm hàng|danh mục|loại|category', conHang: 'còn hàng|tồn|tồn kho|số lượng tồn|tình trạng|stock', moTa: 'mô tả|ghi chú|description', anh: 'ảnh|hình ảnh|link ảnh|image',
};
const tenCot = (s) => tachTu(s).map((t) => t.tho).join(' ');
const COT_THEO_TEN = new Map(Object.entries(COT).flatMap(([k, v]) => v.split('|').map((x) => [tenCot(x), k])));
/** hang = kết quả docCsv. Trả { ds: [{ dong, sp }], loi: [{ dong, loi }], cot } — `dong` là số hàng thấy trong bảng tính, hàng tiêu đề là 1. */
export function docBangSanPham(hang) {
  const cot = (hang[0] ?? []).map((x) => COT_THEO_TEN.get(tenCot(x)) ?? null); const loi = [];
  if (!cot.includes('ten') || !cot.includes('gia')) return { ds: [], cot: [], loi: [{ dong: 1, loi: 'Hàng đầu phải là tên cột, có ít nhất «Tên» và «Giá»' }] };
  if (hang.length - 1 > TRAN_SAN_PHAM) return { ds: [], cot: [], loi: [{ dong: 1, loi: `Tối đa ${TRAN_SAN_PHAM} dòng mỗi doanh nghiệp` }] };
  const ds = []; const thay = new Map();
  hang.slice(1).forEach((h, i) => {
    const dong = i + 2; const v = {}; cot.forEach((k, j) => { if (k && v[k] === undefined) v[k] = h[j] ?? ''; });
    const k = kiemSanPham(v); if (!k.ok) { loi.push({ dong, loi: k.loi }); return; }
    for (const kh of [`t:${khoaTen(k.sp.ten)}`, ...(k.sp.ma ? [`m:${k.sp.ma.toLowerCase()}`] : [])]) {
      if (thay.has(kh)) { loi.push({ dong, loi: `Trùng ${kh[0] === 't' ? 'tên' : 'mã'} với hàng ${thay.get(kh)}` }); return; }
    }
    thay.set(`t:${khoaTen(k.sp.ten)}`, dong); if (k.sp.ma) thay.set(`m:${k.sp.ma.toLowerCase()}`, dong);
    ds.push({ dong, sp: k.sp });
  });
  return { ds, loi, cot: [...new Set(cot.filter(Boolean))] };
}
