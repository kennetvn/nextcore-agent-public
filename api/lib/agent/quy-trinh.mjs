// Quy trình nhiều bước: hành động QUY_TRINH của một luật Khi/Và/Thì (luat.mjs), nằm trong `thi` nên đi cùng phiên bản luật.
// Không chạm CSDL, mạng, giờ máy: nơi gọi cấp `now` và `viec` ⇒ lượt thật và chạy thử chạy đúng một mã.
//   QUY_TRINH = { buoc: [...], tranBuoc: 1–50 (tính cả quy trình, qua mọi lượt), hanPhut: hạn chờ khách trả lời một câu hỏi }
//   Bước chạy lần lượt; `tiep` nhảy tới bước khác hoặc 'XONG'; `khongDuoc` = nơi đi khi bước hỏng, vắng ⇒ chuyển người.
//     HOI          { ma, chu, luuVao, kieu: CHU | SO | SDT | EMAIL | LUA_CHON, luaChon?, hoiLai?, tranHoi (số lần hỏi lại), tiep?, khongDuoc? }
//     TRA_DU_LIEU  { ma, nguon: SAN_PHAM | KIEN_THUC, cau, luuVao, tiep?, khongDuoc? }
//     GOI_API      { ma, congCu, thamSo: { ten: chữ }, luuVao, tiep?, khongDuoc? }      công cụ HTTP đã khai của doanh nghiệp (cong-cu-http.mjs)
//     TRA_LOI      { ma, chu } câu có sẵn · { ma, chiDan } mô hình viết từ dữ liệu đã tra; tiep?, khongDuoc?
//     NEU          { ma, bien, tuKhoa?, dung?, sai }                                    vắng tuKhoa ⇒ hỏi biến có giá trị không
//     GOI_NGUOI    { ma, lyDo?, chu? }                                                  luôn kết thúc quy trình
//   Chữ có {ten} hoặc {ten.truong} được điền từ biến; {cau} = tin mở đầu của khách. Thiếu giá trị ⇒ bước hỏng, không gửi câu dở.
// Mỗi lượt gộp mọi câu thành MỘT tin và ghi trạng thái một lần trước khi gửi ⇒ lượt chết giữa chừng chạy lại được mà không hỏi đôi.
import { normalizeEmail, normalizePhone } from '../lien-he.mjs';
import { chuKhuon, coTu, SaiKhuon } from './luat.mjs';

export const TRAN_BUOC_KHAI = 30;
export const TRAN_BUOC_CHAY = 50;
export const TRAN_HAN_PHUT = 7 * 24 * 60;
export const TRAN_API_MOI_LUOT = 5;
export const TRAN_MO_HINH_MOI_LUOT = 2;
const TRAN_BIEN = 12; const DAI_BIEN = 3000; const DAI_DIEN = 1000;
const MA = /^[a-z][a-z0-9_]{0,30}$/;
const KIEU = new Set(['CHU', 'SO', 'SDT', 'EMAIL', 'LUA_CHON']);
const CHO = /\{([a-z][a-z0-9_]{0,30}(?:\.[\p{L}\p{N}_-]{1,60}){0,5})\}/gu;
const DUONG = /^[a-z][a-z0-9_]{0,30}(?:\.[\p{L}\p{N}_-]{1,60}){0,5}$/u;

// ── kiểm dữ liệu nhập ─────────────────────────────────────────────────────────────────────────────
const sai = (s) => { throw new SaiKhuon(s); };
const so = (v, macDinh, tu, den, ten) => { if (v == null) return macDinh; if (!Number.isInteger(v) || v < tu || v > den) sai(`${ten} từ ${tu} tới ${den}`); return v; };
const neuCo = (khoa, v, doc) => (v == null || v === '' ? {} : { [khoa]: doc(v) });
const ma = (v, ten) => (typeof v === 'string' && MA.test(v) ? v : sai(`${ten} gồm chữ thường a-z, số, gạch dưới, tối đa 31 ký tự`));
const ds = (v, tran, dai, ten) => { if (!Array.isArray(v) || !v.length || v.length > tran) sai(`Cần 1 đến ${tran} ${ten}`); return [...new Set(v.map((x) => chuKhuon(x, dai, ten)))]; };
const dich = (v) => (v === 'XONG' ? v : ma(v, 'Bước tới'));
const luuVao = (v) => { const m = ma(v, 'Tên biến'); return m === 'cau' ? sai('Tên biến «cau» đã dành cho tin mở đầu của khách') : m; };

const KIEM = {
  HOI(b) {
    const kieu = b.kieu ?? 'CHU'; if (!KIEU.has(kieu)) sai('Kiểu câu trả lời không có trong danh sách');
    const luaChon = kieu === 'LUA_CHON' ? { luaChon: ds(b.luaChon, 10, 60, 'lựa chọn') } : {};
    return { chu: chuKhuon(b.chu, 1000, 'câu hỏi khách'), luuVao: luuVao(b.luuVao), kieu, ...luaChon, ...neuCo('hoiLai', b.hoiLai, (v) => chuKhuon(v, 1000, 'câu hỏi lại')), tranHoi: so(b.tranHoi, 2, 0, 5, 'Số lần hỏi lại') };
  },
  TRA_DU_LIEU(b) {
    if (!['SAN_PHAM', 'KIEN_THUC'].includes(b.nguon)) sai('Chọn nơi tra dữ liệu');
    return { nguon: b.nguon, cau: chuKhuon(b.cau ?? '{cau}', 300, 'nội dung cần tra'), luuVao: luuVao(b.luuVao) };
  },
  GOI_API(b) {
    if (typeof b.congCu !== 'string' || !/^[a-z][a-z0-9_]{2,39}$/.test(b.congCu)) sai('Chọn công cụ API');
    const t = b.thamSo ?? {}; if (typeof t !== 'object' || Array.isArray(t)) sai('Tham số API không đúng khuôn');
    const muc = Object.entries(t); if (muc.length > 8) sai('Tối đa 8 tham số API');
    return { congCu: b.congCu, thamSo: Object.fromEntries(muc.map(([k, v]) => [ma(k, 'Tên tham số'), chuKhuon(v, 200, 'giá trị tham số')])), luuVao: luuVao(b.luuVao) };
  },
  TRA_LOI(b) {
    if ((b.chu ? 1 : 0) + (b.chiDan ? 1 : 0) !== 1) sai('Bước trả lời cần đúng một trong hai: câu có sẵn, hoặc lời dặn cho Agent');
    if (b.chu) return { chu: chuKhuon(b.chu, 1000, 'câu gửi khách') };
    const chiDan = chuKhuon(b.chiDan, 500, 'lời dặn cho Agent');
    // giá trị do khách hay API viết không được thành chỉ dẫn cho mô hình
    return chiDan.search(CHO) >= 0 ? sai('Lời dặn cho Agent không nhận {biến}, Agent tự đọc dữ liệu đã tra') : { chiDan };
  },
  NEU(b) {
    if (typeof b.bien !== 'string' || !DUONG.test(b.bien)) sai('Chọn biến để so');
    return { bien: b.bien, ...neuCo('tuKhoa', b.tuKhoa, (v) => ds(v, 20, 60, 'từ khoá')), ...neuCo('dung', b.dung, dich), sai: dich(b.sai) };
  },
  GOI_NGUOI: (b) => ({ ...neuCo('lyDo', b.lyDo, (v) => chuKhuon(v, 160, 'lý do gọi người')), ...neuCo('chu', b.chu, (v) => chuKhuon(v, 1000, 'câu gửi khách')) }),
};
const bienTrong = (b) => [...[b.chu, b.hoiLai, b.cau, ...Object.values(b.thamSo ?? {})].flatMap((s) => [...String(s ?? '').matchAll(CHO)].map((m) => m[1])), ...(b.bien ? [b.bien] : [])].map((d) => d.split('.')[0]);

/** Kiểm và chuẩn hoá hành động QUY_TRINH (cấp cho kiemBo). Sai ⇒ ném SaiKhuon. */
export function kiemQuyTrinh(t) {
  if (!Array.isArray(t.buoc) || !t.buoc.length) sai('Quy trình cần ít nhất một bước');
  if (t.buoc.length > TRAN_BUOC_KHAI) sai(`Quy trình tối đa ${TRAN_BUOC_KHAI} bước`);
  const buoc = t.buoc.map((b, i) => {
    try {
      if (b === null || typeof b !== 'object' || !Object.hasOwn(KIEM, b.loai)) sai('loại bước không có trong danh sách');
      const chung = ['NEU', 'GOI_NGUOI'].includes(b.loai) ? {} : { ...neuCo('tiep', b.tiep, dich), ...neuCo('khongDuoc', b.khongDuoc, dich) };
      return { ma: ma(b.ma, 'Mã bước'), loai: b.loai, ...KIEM[b.loai](b), ...chung };
    } catch (e) { if (e instanceof SaiKhuon) sai(`Bước ${i + 1}: ${e.message}`); throw e; }
  });
  const co = new Set(buoc.map((b) => b.ma)); if (co.size !== buoc.length) sai('Hai bước trùng mã');
  const bien = new Set(buoc.map((b) => b.luuVao).filter(Boolean)); if (bien.size > TRAN_BIEN) sai(`Quy trình tối đa ${TRAN_BIEN} biến`);
  for (const [i, b] of buoc.entries()) {
    const lac = [b.tiep, b.khongDuoc, b.dung, b.sai].find((x) => x && x !== 'XONG' && !co.has(x)); if (lac) sai(`Bước ${i + 1}: không có bước «${lac}»`);
    const la = bienTrong(b).find((x) => x !== 'cau' && !bien.has(x)); if (la) sai(`Bước ${i + 1}: không bước nào lưu biến «${la}»`);
  }
  return { buoc, tranBuoc: so(t.tranBuoc, 20, 1, TRAN_BUOC_CHAY, 'Số bước tối đa'), hanPhut: so(t.hanPhut, 60, 1, TRAN_HAN_PHUT, 'Hạn chờ khách (phút)') };
}

// ── biến ──────────────────────────────────────────────────────────────────────────────────────────
function layBien(bien, duong) {
  let v = bien;
  for (const k of duong.split('.')) { if (v === null || typeof v !== 'object' || !Object.hasOwn(v, k)) return undefined; v = v[k]; }
  return v ?? undefined;
}
const laChu = (v) => ['string', 'number', 'boolean'].includes(typeof v) && String(v).trim() !== '';
/** Điền biến vào chữ. { ok, chu } hoặc { ok: false, loi } khi có biến chưa có giá trị. */
export function dien(chu, bien) {
  let thieu = null;
  const ra = chu.replace(CHO, (_, d) => { const v = layBien(bien, d); if (!laChu(v)) { thieu ??= d; return ''; } return String(v).trim().slice(0, DAI_DIEN); });
  return thieu ? { ok: false, loi: `chưa có giá trị «${thieu}»` } : { ok: true, chu: ra };
}
/** Giá trị đủ nhỏ để cất theo hội thoại: chữ JSON đọc được thì giữ cây, còn lại giữ chữ đã cắt. */
export function gonGiaTri(v) {
  const s = typeof v === 'string' ? v : JSON.stringify(v); if (s.length > DAI_BIEN) return s.slice(0, DAI_BIEN);
  if (typeof v !== 'string') return v;
  try { const c = JSON.parse(s); return c !== null && typeof c === 'object' ? c : s; } catch { return s; }
}

const tron = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Câu khách trả lời ⇒ giá trị theo kiểu của bước HOI; không đọc được ⇒ null. */
export function docTraLoi(b, cau) {
  const s = String(cau ?? '').trim(); if (!s) return null;
  if (b.kieu === 'SDT') { const m = /(?<![\d.,])(?:\+?84|0)(?:[ .-]?\d){9,10}(?![.,]?\d)/.exec(s); return m ? normalizePhone(m[0]) : null; }
  if (b.kieu === 'EMAIL') { const m = /[^\s@<>,;:"'()]{1,64}@[^\s@<>,;:"'()]{1,255}\.[a-z]{2,}/i.exec(s); return m ? normalizeEmail(m[0]) : null; }
  if (b.kieu === 'SO') { const m = /(?<![\d.,])\d{1,9}(?![\d.,]*\d)/.exec(s); return m ? Number(m[0]) : null; }
  if (b.kieu !== 'LUA_CHON') return s.slice(0, DAI_DIEN);
  const dung = b.luaChon.find((x) => tron(x) === tron(s)); if (dung) return dung;
  const thu = /^(\d{1,2})[.)]?$/.exec(s); if (thu) return b.luaChon[Number(thu[1]) - 1] ?? null;
  const khop = b.luaChon.filter((x) => coTu(s, x)).sort((x, y) => y.length - x.length);
  return khop.length && khop.slice(1).every((x) => coTu(khop[0], x)) ? khop[0] : null; // hai lựa chọn cùng xuất hiện ⇒ hỏi lại
}

// ── chạy ──────────────────────────────────────────────────────────────────────────────────────────
/**
 * Chạy tới khi phải chờ khách hoặc hết quy trình. tt = trạng thái lượt trước ({ buoc, so, hoi, bien }) khi khách đang trả lời một câu hỏi; vắng ⇒ bắt đầu.
 * viec = { conGiu() ném khi người đã tiếp quản · traDuLieu(nguon, cau) · goiApi(congCu, thamSo) ⇒ { ok, giaTri } | { ok: false, loi } · moHinh({ chiDan, duLieu }) ⇒ { chu, nguon, nguoi, khongChac } }
 * Trả { ket, gui, nguoi, nguon, vet, buoc, so, hoi, bien, den }:
 *   ket = CHO_KHACH · XONG · CHUYEN_NGUOI · LOI (bước hỏng, không có lối đi khác) · QUA_TRAN. gui = một tin gộp hoặc null. nguoi = lý do chuyển người.
 *   vet = [{ ma, loai, kq, ly? }] từng bước đã đi, không chứa chữ của khách. kq: CHO · NHAN · SAI · XONG · DUNG · KHONG · LOI · QUA_TRAN.
 *   Cấp sẵn mảng `vet` thì vẫn đọc được các bước đã đi khi lượt bị ném giữa chừng.
 */
export async function chayQuyTrinh(qt, { tt = null, cau, now, viec, vet = [] }) {
  const viTri = new Map(qt.buoc.map((b, j) => [b.ma, j])); const het = qt.buoc.length;
  const bien = tt ? { ...tt.bien } : { cau: String(cau ?? '').slice(0, DAI_DIEN) }; const ra = []; const nguon = [];
  let dem = tt?.so ?? 0; let hoi = tt?.hoi ?? 0; let api = 0; let moHinh = 0; let nhan = !!tt; let i = tt ? viTri.get(tt.buoc) ?? het : 0;
  const ghi = (b, kq, ly) => vet.push({ ma: b.ma, loai: b.loai, kq, ...(ly ? { ly: String(ly).slice(0, 160) } : {}) });
  const ket = (k, them = {}) => ({ ket: k, gui: ra.join('\n\n') || null, nguoi: null, nguon, vet, buoc: null, so: dem, hoi: 0, bien, den: null, ...them });
  const toi = (m) => (m == null ? i + 1 : m === 'XONG' ? het : viTri.get(m));
  const quaTran = (b, ly) => { ghi(b, 'QUA_TRAN', ly); return ket('QUA_TRAN', { gui: null, nguoi: ly }); };
  /** Bước hỏng: đi lối khongDuoc, hoặc trả kết quả LOI. */
  const hong = (b, ly) => { ghi(b, 'LOI', ly); if (b.khongDuoc) { i = toi(b.khongDuoc); return null; } return ket('LOI', { nguoi: `Bước «${b.ma}» không làm được: ${ly}`.slice(0, 200) }); };

  while (i < het) {
    const b = qt.buoc[i];
    if (nhan) {
      nhan = false; const v = docTraLoi(b, cau);
      if (v !== null) { bien[b.luuVao] = v; hoi = 0; ghi(b, 'NHAN'); i = toi(b.tiep); continue; }
      ghi(b, 'SAI', 'câu trả lời không đúng kiểu');
      if (++hoi > b.tranHoi) { hoi = 0; const r = hong(b, `khách trả lời ${b.tranHoi + 1} lần chưa đúng`); if (r) return r; continue; }
    }
    if (dem >= qt.tranBuoc) return quaTran(b, `Quy trình đã chạy ${dem} bước mà chưa xong`);
    dem++;
    await viec.conGiu();
    let r = null;
    if (b.loai === 'HOI') {
      const c = dien(hoi && b.hoiLai ? b.hoiLai : b.chu, bien);
      if (c.ok) { ra.push(c.chu); ghi(b, 'CHO'); return ket('CHO_KHACH', { buoc: b.ma, hoi, den: now + qt.hanPhut * 60_000 }); }
      r = hong(b, c.loi);
    } else if (b.loai === 'NEU') {
      const v = layBien(bien, b.bien); const s = typeof v === 'object' ? JSON.stringify(v) : String(v ?? '');
      const dung = b.tuKhoa ? b.tuKhoa.some((t) => coTu(s, t)) : s.trim() !== '';
      ghi(b, dung ? 'DUNG' : 'KHONG'); i = toi(dung ? b.dung : b.sai);
    } else if (b.loai === 'GOI_NGUOI') {
      const c = b.chu ? dien(b.chu, bien) : null; if (c?.ok) ra.push(c.chu);
      ghi(b, 'XONG'); return ket('CHUYEN_NGUOI', { nguoi: b.lyDo ?? 'Quy trình chuyển cho nhân viên' });
    } else if (b.loai === 'TRA_LOI' && b.chu) {
      const c = dien(b.chu, bien);
      if (c.ok) { ra.push(c.chu); ghi(b, 'XONG'); i = toi(b.tiep); } else r = hong(b, c.loi);
    } else if (b.loai === 'TRA_LOI') {
      if (++moHinh > TRAN_MO_HINH_MOI_LUOT) return quaTran(b, `Quy trình gọi mô hình quá ${TRAN_MO_HINH_MOI_LUOT} lần cho một tin`);
      const daTra = new Set(qt.buoc.filter((x) => ['GOI_API', 'TRA_DU_LIEU'].includes(x.loai)).map((x) => x.luuVao));
      const v = await viec.moHinh({ chiDan: b.chiDan, duLieu: Object.entries(bien).filter(([k]) => daTra.has(k)).map(([ten, giaTri]) => ({ ten, giaTri })) });
      nguon.push(...(v.nguon ?? []));
      if (v.nguoi) { if (v.chu) ra.push(v.chu); ghi(b, 'XONG', 'Agent chuyển người'); return ket('CHUYEN_NGUOI', { nguoi: v.nguoi }); }
      if (!v.chu || (v.khongChac && b.khongDuoc)) r = hong(b, v.loi ?? 'Agent không có thông tin để trả lời');
      else { ra.push(v.chu); ghi(b, 'XONG'); i = toi(b.tiep); }
    } else {
      const goi = b.loai === 'GOI_API'; const v = {}; let thieu = null;
      for (const [k, s] of Object.entries(goi ? b.thamSo : { cau: b.cau })) { const c = dien(s, bien); if (c.ok) v[k] = c.chu; else thieu ??= c.loi; }
      if (goi && !thieu && ++api > TRAN_API_MOI_LUOT) return quaTran(b, `Quy trình gọi API quá ${TRAN_API_MOI_LUOT} lần cho một tin`);
      const kq = thieu ? { ok: false, loi: thieu } : goi ? await viec.goiApi(b.congCu, v) : await viec.traDuLieu(b.nguon, v.cau);
      if (kq.ok) { bien[b.luuVao] = gonGiaTri(kq.giaTri); ghi(b, 'XONG'); i = toi(b.tiep); } else { delete bien[b.luuVao]; r = hong(b, kq.loi); }
    }
    if (r) return r;
  }
  return ket('XONG');
}

/** Dữ liệu đã tra ⇒ các dòng nguồn cho vai-chung.mjs. Số trần trong JSON ghi thêm dạng tiền để rào giá nhận ra. */
export function dongDuLieu(duLieu) {
  const soCua = (v) => (typeof v === 'number' ? (v >= 1000 ? [Math.round(v)] : []) : v !== null && typeof v === 'object' ? Object.values(v).flatMap(soCua) : []);
  return duLieu.map(({ ten, giaTri }) => ({ tieuDe: ten, noiDung: `${typeof giaTri === 'string' ? giaTri : JSON.stringify(giaTri)}\n${[...new Set(soCua(giaTri))].slice(0, 200).map((v) => `${v}đ`).join(' ')}`.trim() }));
}
