// Hồ sơ sản phẩm: một workspace bán nhiều sản phẩm, mỗi sản phẩm một cách trả lời. Thuần, không chạm CSDL.
// Nội dung hồ sơ = { giong, tinhCach, ngonNgu, nhip, nguon, nhomGia, luat, moHinh }. Trường null ⇒ dùng cấu hình của workspace; hồ sơ trống chỉ khác workspace ở tên sản phẩm trong lời nhắc của vai chung.
//   giong    { cach, khongChac, cam }          khuôn của giong.mjs
//   tinhCach { xung, goi, moTa, emoji }        «tự viết» = giong.cach null + moTa
//   nhip     { gom, dangGo, soCau, tach }      giây, giây, số câu tối đa, tách nhiều tin
//   nguon    mã chat_knowledge_sources[]       [] = không đọc nguồn nào
//   nhomGia  tên nhóm trong bảng sản phẩm[]    [] = không đọc bảng giá; món không ghi nhóm chỉ vào khi null
//   luat     danh sách Khi/Và/Thì              mã luật chỉ có nghĩa trong hồ sơ này
//   moHinh   NEXTCORE | RIENG                  RIENG = khoá LLM của workspace
// Khoá lạ bị từ chối: giới hạn cứng (không bịa giá, không hứa thay người, khách đòi người thì chuyển) không phải thiết lập nên không có khoá nào tắt được.
import { GIONG_TRONG, kiemGiong } from './giong.mjs';

export const EMOJI = ['KHONG', 'TOI_DA_1', 'TU_NHIEN'];
export const NGON_NGU = ['THEO_KHACH', 'VI', 'EN'];
export const MO_HINH = ['NEXTCORE', 'RIENG'];
export const GIOI_HAN = { ten: 60, xungHo: 30, moTa: 600, gom: 10, dangGo: 8, soCau: 4, nguon: 50, nhomGia: 50, daiNhomGia: 120, hoSo: 30, tuKhoa: 40, daiTuKhoa: 60, hoiLai: 200 };
export const HO_SO_TRONG = Object.freeze({ giong: null, tinhCach: null, ngonNgu: null, nhip: null, nguon: null, nhomGia: null, luat: null, moHinh: null });

class Sai extends Error {}
const laDoiTuong = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const chuan = (v) => v.normalize('NFC').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
function chu(v, max, ten) {
  if (v == null) return null;
  if (typeof v !== 'string') throw new Sai(`${ten} phải là chữ`);
  const s = chuan(v);
  if (s.length > max) throw new Sai(`${ten} dài quá ${max} ký tự`);
  return s || null;
}
function dungKhoa(v, khoa, ten) {
  if (!laDoiTuong(v)) throw new Sai(`${ten} không đúng khuôn`);
  const la = Object.keys(v).find((k) => !khoa.includes(k));
  if (la) throw new Sai(`${ten} có mục không nhận: ${la.slice(0, 40)}`);
}
function chon(v, ds, ten) {
  if (v == null) return null;
  if (!ds.includes(v)) throw new Sai(`${ten} không có trong danh sách`);
  return v;
}
function giay(v, max, ten) {
  if (v == null) return null;
  if (typeof v !== 'number' || !(v >= 0 && v <= max) || !Number.isInteger(v * 2)) throw new Sai(`${ten} từ 0 tới ${max} giây, mỗi nấc nửa giây`);
  return v;
}
/** Mọi mục đều null ⇒ coi như chưa khai. */
const hoacNull = (o) => (Object.values(o).every((x) => x == null) ? null : o);
export const laMa = (v) => Number.isSafeInteger(v) && v > 0;

function docTinhCach(v) {
  if (v == null) return null;
  dungKhoa(v, ['xung', 'goi', 'moTa', 'emoji'], 'Tính cách');
  return hoacNull({ xung: chu(v.xung, GIOI_HAN.xungHo, 'Tự xưng'), goi: chu(v.goi, GIOI_HAN.xungHo, 'Gọi khách'), moTa: chu(v.moTa, GIOI_HAN.moTa, 'Mô tả tính cách'), emoji: chon(v.emoji, EMOJI, 'Emoji') });
}
function docNhip(v) {
  if (v == null) return null;
  dungKhoa(v, ['gom', 'dangGo', 'soCau', 'tach'], 'Nhịp');
  if (v.soCau != null && !(Number.isInteger(v.soCau) && v.soCau >= 1 && v.soCau <= GIOI_HAN.soCau)) throw new Sai(`Số câu tối đa từ 1 tới ${GIOI_HAN.soCau}`);
  if (v.tach != null && typeof v.tach !== 'boolean') throw new Sai('Tách tin không đúng khuôn');
  return hoacNull({ gom: giay(v.gom, GIOI_HAN.gom, 'Chờ gom tin'), dangGo: giay(v.dangGo, GIOI_HAN.dangGo, 'Hiện đang gõ'), soCau: v.soCau ?? null, tach: v.tach ?? null });
}
function docNguon(v) {
  if (v == null) return null;
  if (!Array.isArray(v) || v.some((x) => !laMa(x))) throw new Sai('Nguồn kiến thức không đúng khuôn');
  const ds = [...new Set(v)].sort((a, b) => a - b);
  if (ds.length > GIOI_HAN.nguon) throw new Sai(`Tối đa ${GIOI_HAN.nguon} nguồn kiến thức`);
  return ds;
}

const khoaNhom = (s) => chuan(String(s ?? '')).toLowerCase();
function docNhomGia(v) {
  if (v == null) return null;
  if (!Array.isArray(v)) throw new Sai('Nhóm sản phẩm không đúng khuôn');
  const ds = new Map();
  for (const x of v) { const s = chu(x, GIOI_HAN.daiNhomGia, 'Tên nhóm sản phẩm'); if (!s) throw new Sai('Có nhóm sản phẩm đang để trống'); if (!ds.has(khoaNhom(s))) ds.set(khoaNhom(s), s); }
  if (ds.size > GIOI_HAN.nhomGia) throw new Sai(`Tối đa ${GIOI_HAN.nhomGia} nhóm sản phẩm`);
  return [...ds.values()];
}
/** Các dòng bảng sản phẩm mà hồ sơ được đọc; nhomGia null ⇒ cả bảng. */
export function locNhomGia(ds, nhomGia) {
  if (nhomGia == null) return ds;
  const co = new Set(nhomGia.map(khoaNhom));
  return ds.filter((sp) => sp.nhom && co.has(khoaNhom(sp.nhom)));
}

/** Kiểm và chuẩn hoá nội dung hồ sơ. kiemLuat = (ds) ⇒ { ok, ds } | { ok: false, viTri, loi }. Trả { ok, noiDung } | { ok: false, loi, viTri? }. */
export function kiemHoSo(v, { kiemLuat }) {
  try {
    dungKhoa(v, Object.keys(HO_SO_TRONG), 'Hồ sơ');
    let giong = null; let luat = null;
    if (v.giong != null) { const k = kiemGiong(v.giong); if (!k.ok) throw new Sai(k.loi); giong = k.giong; }
    if (v.luat != null) { const k = kiemLuat(v.luat); if (!k.ok) return { ok: false, loi: k.loi, viTri: k.viTri }; luat = k.ds; }
    return { ok: true, noiDung: { giong, tinhCach: docTinhCach(v.tinhCach), ngonNgu: chon(v.ngonNgu, NGON_NGU, 'Ngôn ngữ'), nhip: docNhip(v.nhip), nguon: docNguon(v.nguon), nhomGia: docNhomGia(v.nhomGia), luat, moHinh: chon(v.moHinh, MO_HINH, 'Nguồn mô hình') } };
  } catch (e) { if (e instanceof Sai) return { ok: false, loi: e.message }; throw e; }
}

export function kiemTen(v) {
  const s = typeof v === 'string' ? chuan(v) : '';
  return !s ? { ok: false, loi: 'Nhập tên sản phẩm' } : s.length > GIOI_HAN.ten ? { ok: false, loi: `Tên sản phẩm dài quá ${GIOI_HAN.ten} ký tự` } : { ok: true, ten: s };
}

/**
 * Kênh dùng chung nhiều sản phẩm: chọn hồ sơ theo tin đầu, không chắc thì hỏi khách một câu.
 * v = { theo: [{ hoSo, tuKhoa[] }], hoiLai }. Một từ khoá chỉ thuộc một hồ sơ, nếu không thì không biết chọn bên nào.
 */
export function kiemCachChon(v) {
  try {
    dungKhoa(v, ['theo', 'hoiLai'], 'Cách chọn sản phẩm');
    if (!Array.isArray(v.theo) || v.theo.length < 2 || v.theo.length > GIOI_HAN.hoSo) throw new Sai('Kênh dùng chung cần ít nhất hai sản phẩm');
    const daCo = new Set(); const hoSo = new Set();
    const theo = v.theo.map((x) => {
      dungKhoa(x, ['hoSo', 'tuKhoa'], 'Cách chọn sản phẩm');
      if (!laMa(x.hoSo) || hoSo.has(x.hoSo)) throw new Sai('Sản phẩm trong kênh dùng chung không hợp lệ');
      hoSo.add(x.hoSo);
      if (!Array.isArray(x.tuKhoa)) throw new Sai('Từ khoá không đúng khuôn');
      const tuKhoa = [...new Set(x.tuKhoa.map((t) => (chu(t, GIOI_HAN.daiTuKhoa, 'Từ khoá') ?? '').toLowerCase()).filter(Boolean))];
      if (!tuKhoa.length) throw new Sai('Mỗi sản phẩm cần ít nhất một từ khoá');
      if (tuKhoa.length > GIOI_HAN.tuKhoa) throw new Sai(`Tối đa ${GIOI_HAN.tuKhoa} từ khoá mỗi sản phẩm`);
      const trung = tuKhoa.find((t) => daCo.has(t));
      if (trung) throw new Sai(`Từ khoá «${trung}» đang nằm ở hai sản phẩm`);
      tuKhoa.forEach((t) => daCo.add(t));
      return { hoSo: x.hoSo, tuKhoa };
    });
    const hoiLai = chu(v.hoiLai, GIOI_HAN.hoiLai, 'Câu hỏi khách');
    if (!hoiLai) throw new Sai('Nhập câu hỏi khách khi chưa rõ sản phẩm');
    return { ok: true, chon: { theo, hoiLai } };
  } catch (e) { if (e instanceof Sai) return { ok: false, loi: e.message }; throw e; }
}

const khongDau = (s) => ` ${String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
/** Hồ sơ mà tin khách nói tới, so nguyên từ, không phân biệt dấu. Không hồ sơ nào hoặc từ hai hồ sơ trở lên ⇒ null. */
export function hoSoTheoTin(theo, tin) {
  const s = khongDau(tin); const khop = theo.filter((x) => x.tuKhoa.some((t) => s.includes(khongDau(t))));
  return khop.length === 1 ? khop[0].hoSo : null;
}
/** Khách đòi gặp người hoặc khiếu nại: không chặn bằng câu hỏi chọn sản phẩm. */
export const doiNguoi = (tin) => / (?:nhan vien|nguoi that|nguoi ho tro|tu van vien|gap nguoi|gap ai|khieu nai|hoan tien|human|staff|real person|refund) /.test(khongDau(tin));

/** Khách đòi nói chuyện với người, không tính câu chỉ hỏi về hoàn tiền hay khiếu nại. */
export const doiGapNguoi = (tin) => / (?:gap|noi chuyen|chat|chuyen|noi may|lien he|goi|ket noi|can|muon|cho|talk|speak|connect|transfer|need|want|get)(?: \S+){0,4} (?:nhan vien|nguoi that|nguoi ho tro|tu van vien|human|staff|real person|real agent) /.test(khongDau(tin));

/**
 * Cấu hình có hiệu lực. chung = { giong, phienBanGiong, luat, phienBanLuat } của workspace; hs = { id, ten, ban, noiDung } hoặc null (kênh chưa gán, hồ sơ chưa bật).
 * hs null ⇒ đúng cấu hình workspace, không thêm bớt. Trường hồ sơ có khai thay hẳn trường của workspace, không trộn: điều cấm, luật, nguồn của bên khác không lọt vào.
 */
export function hieuLuc(chung, hs) {
  const n = hs?.noiDung ?? HO_SO_TRONG;
  return {
    hoSo: hs ? { id: hs.id, ten: hs.ten, ban: hs.ban } : null,
    giong: n.giong ?? chung.giong ?? GIONG_TRONG, phienBanGiong: n.giong ? null : chung.phienBanGiong ?? null,
    luat: n.luat ?? chung.luat ?? [], phienBanLuat: n.luat ? null : chung.phienBanLuat ?? null, luatRieng: n.luat != null,
    tinhCach: n.tinhCach, ngonNgu: n.ngonNgu, nhip: n.nhip, nguon: n.nguon, nhomGia: n.nhomGia, moHinh: n.moHinh,
  };
}
