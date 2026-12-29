// Bộ xét luật Khi / Và / Thì. Thuần, tất định, không import gì.
// Xét từ trên xuống, luật đầu khớp thắng. Cùng danh sách luật + cùng dữ liệu vào ⇒ cùng luật: không đọc giờ máy, không ngẫu nhiên, không mạng.
//   luật = { id?, ten, bat, khi, va, thi[] }
//   khi  = { loai: 'TIN_BAT_KY' } | { loai: 'SDT' } | { loai: 'Y_DINH', tuKhoa[], moHinh }   (moHinh: từ khoá không trúng thì hỏi bộ phân loại ý khách)
//   va   = { kenh?: [], gio?: { tu, den } phút trong ngày, giaiDoan?: [], coKienThuc?: true }
//   thi  = GAN_THE { ten } · GOI_NGUOI { lyDo? } · CAU_CO_DINH { chu } · TRA_LOI { chiDan? } · IM_LANG · GOI_API { ghiChu? } (chưa chạy được, chỉ lưu khi tắt)
//          QUY_TRINH { buoc[] } nhiều bước: chỉ nhận khi nơi gọi cấp bộ kiểm qua kiemBo(ds, { kiemThem })
//   d    = { cau, kenh, phut, giaiDoan?, yDinh?, coKienThuc? }. Ba trường sau tốn công lấy: để undefined ⇒ xetLuat trả `thieu` khi chính nó quyết định
//          kết quả, nơi gọi lấy rồi xét lại. yDinh = mảng chỉ số luật (trong danh sách này) mà bộ phân loại cho là đúng ý khách.

export const KENH = ['WEB_CHAT', 'TELEGRAM', 'FB_PAGE', 'ZALO_OA', 'ZALO_PERSONAL', 'TIKTOK_PERSONAL'];
export const TRAN_LUAT = 50;
const KHI = new Set(['TIN_BAT_KY', 'SDT', 'Y_DINH']);
const CUOI = new Set(['CAU_CO_DINH', 'TRA_LOI', 'IM_LANG', 'GOI_API', 'QUY_TRINH']);
const DUNG = new Set(['GOI_NGUOI', 'CAU_CO_DINH', 'IM_LANG', 'QUY_TRINH']);

// ── đọc chữ ───────────────────────────────────────────────────────────────────────────────────────
const chuan = (s) => String(s ?? '').normalize('NFC').toLowerCase();
const boDau = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
const tach = (s) => s.match(/[\p{L}\p{N}]+/gu) ?? [];
const chua = (a, b) => b.length > 0 && a.some((_, i) => i + b.length <= a.length && b.every((x, j) => a[i + j] === x));

/** Từ khoá có trong câu không, so theo TIẾNG: «giá» không trúng «giám đốc». Khách gõ không dấu ⇒ chỉ so với từ khoá từ hai tiếng («gia» trong «gia dinh» không phải «giá»). */
export function coTu(cau, tuKhoa) {
  const c = chuan(cau); const t = chuan(tuKhoa); const tc = tach(c); const tt = tach(t);
  if (chua(tc, tt)) return true;
  return tt.length > 1 && boDau(c) === c && chua(tc, tach(boDau(t)));
}
/** Số điện thoại Việt Nam trong câu: 0 hoặc +84, thêm 9–10 chữ số. */
export const coSoDienThoai = (cau) => /(?<![\d.,])(?:\+?84|0)(?:[ .-]?\d){9,10}(?![.,]?\d)/.test(String(cau ?? ''));
/** Khung [tu, den) tính bằng phút trong ngày; tu > den ⇒ vắt qua nửa đêm. */
export const trongGio = ({ tu, den }, phut) => (tu < den ? phut >= tu && phut < den : phut >= tu || phut < den);
/** Phút trong ngày của mốc `ms` ở múi giờ `muiGio`; trống hoặc lạ ⇒ `duPhong`. */
export function phutTrongNgay(ms, muiGio, duPhong = 'UTC') {
  const doc = (tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  let p; try { p = doc(muiGio || duPhong); } catch { p = doc(duPhong); }
  const so = (loai) => Number(p.find((x) => x.type === loai).value);
  return so('hour') * 60 + so('minute');
}

// ── xét ───────────────────────────────────────────────────────────────────────────────────────────
const khong = (ly) => ({ kq: 'khong', ly });
const thieu = (ten) => ({ kq: 'thieu', ten });
const tuTrung = (l, cau) => (l.khi.loai === 'Y_DINH' ? l.khi.tuKhoa.find((t) => coTu(cau, t)) : undefined);

/** Một luật với một bộ dữ liệu. Điều chắc chắn sai được xét trước điều còn thiếu ⇒ không đi lấy dữ liệu thừa. */
function xetMot(l, i, d) {
  if (!l.bat) return { kq: 'tat', ly: 'đang tắt' };
  if (l.thi.some((t) => t.loai === 'GOI_API')) return { kq: 'tat', ly: 'chưa dùng được' };
  const { khi, va } = l;
  if (va.kenh && !va.kenh.includes(d.kenh)) return khong('khác kênh');
  if (va.gio && !trongGio(va.gio, d.phut)) return khong('ngoài khung giờ');
  if (khi.loai === 'SDT' && !coSoDienThoai(d.cau)) return khong('không có số điện thoại');
  const tu = tuTrung(l, d.cau); const canYDinh = khi.loai === 'Y_DINH' && tu === undefined;
  if (canYDinh && (!khi.moHinh || (d.yDinh && !d.yDinh.includes(i)))) return khong('khách không nói về việc này');
  if (va.giaiDoan && d.giaiDoan !== undefined && !va.giaiDoan.includes(d.giaiDoan)) return khong('khác giai đoạn khách');
  if (va.coKienThuc && d.coKienThuc === false) return khong('không thấy trong kiến thức');
  if (va.giaiDoan && d.giaiDoan === undefined) return thieu('giaiDoan');
  if (canYDinh && !d.yDinh) return thieu('yDinh');
  if (va.coKienThuc && d.coKienThuc === undefined) return thieu('coKienThuc');
  return { kq: 'khop', ly: tu !== undefined ? `khớp vì «${tu}»` : canYDinh ? 'khớp theo ý khách' : khi.loai === 'SDT' ? 'khớp vì có số điện thoại' : 'khớp' };
}

/**
 * Xét cả danh sách. Trả { thang, viTri, vet, thieu }:
 *   thang = luật khớp (đúng đối tượng truyền vào) hoặc null · viTri = chỉ số của nó hoặc -1
 *   vet[i] = { i, id, kq: 'khop' | 'khong' | 'tat' | 'bo' | 'thieu', ly }
 *   thieu = tên trường cần lấy rồi xét lại. Khác null thì KHÔNG được coi là «không luật nào khớp».
 */
export function xetLuat(ds, d) {
  let viTri = -1; let can = null;
  const vet = ds.map((l, i) => {
    const o = { i, id: l.id ?? null };
    if (viTri >= 0 || can) return { ...o, kq: 'bo', ly: 'không xét tiếp' };
    const r = xetMot(l, i, d);
    if (r.kq === 'khop') viTri = i;
    if (r.kq === 'thieu') { can = r.ten; return { ...o, kq: 'thieu', ly: 'chưa đủ dữ liệu để xét' }; }
    return { ...o, ...r };
  });
  return { thang: viTri >= 0 ? ds[viTri] : null, viTri, vet, thieu: can };
}

/** Các luật cần hỏi bộ phân loại cho câu này, tới trước luật đầu tiên chắc chắn khớp. */
export function luatCanYDinh(ds, d) {
  const ra = [];
  for (const [i, l] of ds.entries()) {
    const { kq } = xetMot(l, i, { ...d, yDinh: undefined });
    if (kq === 'khop') break;
    if (kq === 'thieu' && l.khi.loai === 'Y_DINH' && tuTrung(l, d.cau) === undefined) ra.push({ i, ten: l.ten });
  }
  return ra;
}

/** Xét, thiếu gì lấy nấy rồi xét lại; mỗi nguồn gọi tối đa một lần. nguon = { yDinh(dsCan), giaiDoan(), coKienThuc() }; không có hoặc trả undefined ⇒ dừng, giữ `thieu`. */
export async function xetDu(ds, dau, nguon = {}) {
  const d = { ...dau };
  for (;;) {
    const r = xetLuat(ds, d);
    const v = r.thieu && nguon[r.thieu] ? await nguon[r.thieu](r.thieu === 'yDinh' ? luatCanYDinh(ds, d) : undefined) : undefined;
    if (v === undefined) return { ...r, duLieu: d };
    d[r.thieu] = v;
  }
}

/** Luật dừng trước mô hình trả lời: gọi người · câu cố định · im lặng · quy trình (tự quyết từng bước). */
export const dungTruocMoHinh = (l) => l.thi.some((t) => DUNG.has(t.loai));
export const viecCua = (l, loai) => l.thi.find((t) => t.loai === loai) ?? null;

// ── kiểm dữ liệu nhập ─────────────────────────────────────────────────────────────────────────────
class Sai extends Error {}
const laDoiTuong = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const chu = (v, max, ten) => {
  const s = typeof v === 'string' ? v.normalize('NFC').trim() : '';
  if (!s) throw new Sai(`Thiếu ${ten}`);
  if (s.length > max) throw new Sai(`${ten[0].toUpperCase()}${ten.slice(1)} dài quá ${max} ký tự`);
  return s;
};
export { Sai as SaiKhuon, chu as chuKhuon };
const tuyChon = (khoa, v, max, ten) => (v == null || v === '' ? {} : { [khoa]: chu(v, max, ten) });
const phutHopLe = (v) => { if (!Number.isInteger(v) || v < 0 || v > 1439) throw new Sai('Giờ phải từ 00:00 tới 23:59'); return v; };
const nhom = (khoa, v, dung, ten) => {
  if (v == null) return {};
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !dung(x))) throw new Sai(`${ten} không có trong danh sách`);
  return v.length ? { [khoa]: [...new Set(v)].sort() } : {};
};

const KIEM_THI = {
  GAN_THE: (t) => ({ ten: chu(t.ten, 64, 'tên nhãn') }),
  GOI_NGUOI: (t) => tuyChon('lyDo', t.lyDo, 160, 'lý do gọi người'),
  CAU_CO_DINH: (t) => ({ chu: chu(t.chu, 1000, 'câu gửi khách') }),
  TRA_LOI: (t) => tuyChon('chiDan', t.chiDan, 500, 'lời dặn cho Agent'),
  IM_LANG: () => ({}),
  GOI_API: (t) => tuyChon('ghiChu', t.ghiChu, 200, 'ghi chú API'),
};

function docKhi(v) {
  if (!laDoiTuong(v) || !KHI.has(v.loai)) throw new Sai('Chọn điều kiện Khi');
  if (v.loai !== 'Y_DINH') return { loai: v.loai };
  if (v.tuKhoa != null && !Array.isArray(v.tuKhoa)) throw new Sai('Từ khoá không đúng khuôn');
  const tuKhoa = [...new Set((v.tuKhoa ?? []).filter((t) => t !== '').map((t) => chu(t, 60, 'từ khoá').toLowerCase()))];
  if (tuKhoa.length > 40) throw new Sai('Tối đa 40 từ khoá');
  if (tuKhoa.some((t) => !tach(t).length)) throw new Sai('Từ khoá phải có chữ hoặc số');
  const moHinh = v.moHinh !== false;
  if (!tuKhoa.length && !moHinh) throw new Sai('Thêm từ khoá, hoặc để Agent tự hiểu ý khách');
  return { loai: v.loai, tuKhoa, moHinh };
}

function docVa(v, laGiaiDoan) {
  if (v == null) return {};
  if (!laDoiTuong(v)) throw new Sai('Điều kiện Và không đúng khuôn');
  const va = nhom('kenh', v.kenh, (k) => KENH.includes(k), 'Kênh');
  if (v.gio != null) {
    if (!laDoiTuong(v.gio)) throw new Sai('Khung giờ không đúng khuôn');
    va.gio = { tu: phutHopLe(v.gio.tu), den: phutHopLe(v.gio.den) };
    if (va.gio.tu === va.gio.den) throw new Sai('Giờ bắt đầu và giờ kết thúc trùng nhau');
  }
  Object.assign(va, nhom('giaiDoan', v.giaiDoan, laGiaiDoan, 'Giai đoạn khách'));
  if (v.coKienThuc != null && typeof v.coKienThuc !== 'boolean') throw new Sai('Điều kiện kiến thức không đúng khuôn');
  if (v.coKienThuc) va.coKienThuc = true;
  return va;
}

function docThi(v, bat, kiemThem) {
  const kiem = { ...KIEM_THI, ...kiemThem };
  if (!Array.isArray(v) || !v.length) throw new Sai('Chọn việc Agent làm');
  const thi = v.map((t) => {
    if (!laDoiTuong(t) || !Object.hasOwn(kiem, t.loai)) throw new Sai('Việc Agent làm không có trong danh sách');
    return { loai: t.loai, ...kiem[t.loai](t) };
  });
  const dem = (loai) => thi.filter((t) => t.loai === loai).length;
  const cuoi = thi.filter((t) => CUOI.has(t.loai));
  if (dem('GAN_THE') > 3) throw new Sai('Tối đa 3 nhãn trong một luật');
  if (dem('GOI_NGUOI') > 1 || cuoi.length > 1) throw new Sai('Một luật chỉ có một cách trả lời');
  if (dem('GOI_NGUOI') && cuoi.some((t) => t.loai !== 'CAU_CO_DINH')) throw new Sai('Gọi người chỉ đi cùng câu cố định hoặc nhãn');
  if (bat && dem('GOI_API')) throw new Sai('Gọi API ngoài chưa dùng được, để luật này ở trạng thái tắt');
  return thi;
}

function docLuat(v, laGiaiDoan, kiemThem) {
  if (!laDoiTuong(v)) throw new Sai('Luật không đúng khuôn');
  if (v.id != null && !(Number.isSafeInteger(v.id) && v.id > 0)) throw new Sai('Mã luật không hợp lệ');
  const bat = v.bat !== false; const khi = docKhi(v.khi);
  const ten = tuyChon('ten', v.ten, 120, 'tên luật').ten ?? (khi.loai === 'Y_DINH' ? null : moTaKhi({ khi }));
  if (!ten) throw new Sai('Ghi việc khách nói');
  return { ...(v.id != null ? { id: v.id } : {}), ten, bat, khi, va: docVa(v.va, laGiaiDoan), thi: docThi(v.thi, bat, kiemThem) };
}

/** Kiểm cả danh sách, trả bản chuẩn hoá (khoá và thứ tự ổn định): { ok, ds } | { ok: false, viTri, loi }. laGiaiDoan do nơi gọi cấp vì mỗi CRM có bộ riêng. kiemThem = { LOAI: (t) => bản chuẩn hoá } cho hành động nơi gọi chạy được. */
export function kiemBo(ds, { laGiaiDoan = () => false, kiemThem = {} } = {}) {
  if (!Array.isArray(ds)) return { ok: false, viTri: -1, loi: 'Danh sách luật không đúng khuôn' };
  if (ds.length > TRAN_LUAT) return { ok: false, viTri: -1, loi: `Tối đa ${TRAN_LUAT} luật` };
  const ra = []; const daCo = new Set();
  for (const [viTri, v] of ds.entries()) {
    try {
      const l = docLuat(v, laGiaiDoan, kiemThem);
      if (l.id && daCo.has(l.id)) throw new Sai('Hai luật trùng mã');
      daCo.add(l.id); ra.push(l);
    } catch (e) { if (e instanceof Sai) return { ok: false, viTri, loi: e.message }; throw e; }
  }
  return { ok: true, ds: ra };
}

// ── chữ cho người đọc ─────────────────────────────────────────────────────────────────────────────
const TEN_KENH = { WEB_CHAT: 'Web chat', TELEGRAM: 'Telegram', FB_PAGE: 'Fanpage', ZALO_OA: 'Zalo OA', ZALO_PERSONAL: 'Zalo cá nhân', TIKTOK_PERSONAL: 'TikTok' };
const hoaDau = (s) => s[0].toUpperCase() + s.slice(1);
const gio = (p) => `${String(Math.floor(p / 60)).padStart(2, '0')}:${String(p % 60).padStart(2, '0')}`;
export function moTaKhi(l) { return l.khi.loai === 'SDT' ? 'Khách để lại số điện thoại' : l.khi.loai === 'TIN_BAT_KY' ? 'Bất kỳ tin nào' : l.ten; }
export function moTaVa({ va }) {
  const s = [
    va.gio && `${gio(va.gio.tu)} đến ${gio(va.gio.den)}`, va.kenh && `kênh ${va.kenh.map((k) => TEN_KENH[k]).join(', ')}`,
    va.giaiDoan && `giai đoạn ${va.giaiDoan.join(', ')}`, va.coKienThuc && 'có trong kiến thức',
  ].filter(Boolean).join(', ');
  return s ? hoaDau(s) : 'Lúc nào cũng áp dụng';
}
const MO_TA_THI = {
  GAN_THE: (t) => `gắn nhãn «${t.ten}»`, GOI_NGUOI: () => 'gọi người', CAU_CO_DINH: (t) => `gửi câu cố định «${t.chu}»`, IM_LANG: () => 'im lặng',
  TRA_LOI: (t) => `trả lời theo kiến thức${t.chiDan ? `, ${t.chiDan}` : ''}`, GOI_API: (t) => `gọi API của bạn${t.ghiChu ? `, ${t.ghiChu}` : ''}`,
  QUY_TRINH: (t) => `chạy quy trình ${t.buoc.length} bước`,
};
export const moTaThi = ({ thi }) => hoaDau(thi.map((t) => MO_TA_THI[t.loai](t)).join(', '));
