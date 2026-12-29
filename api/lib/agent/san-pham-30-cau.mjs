// Bộ 30 câu hỏi giá và cách chấm theo số. Dữ liệu giả, chỉ nằm trong bộ nhớ: test chấm phần tra bảng, phép đo trên máy chủ chấm câu của mô hình thật.
import { docGia, docPhanTram } from './chan-bia.mjs';

const sp = (ten, gia, donVi, them = {}) => ({ ma: null, tenKhac: null, nhom: null, moTa: null, anh: null, conHang: true, trangThai: 'BAN', ten, gia, donVi, ...them });
export const BANG_MAU = [
  sp('Cà phê đen', 20000, 'ly'), sp('Cà phê sữa', 25000, 'ly'), sp('Cà phê sữa tươi', 32000, 'ly'), sp('Bạc xỉu', 29000, 'ly'), sp('Cappuccino', 45000, 'ly'),
  sp('Trà đào', 35000, 'ly'), sp('Trà đào cam sả', 42000, 'ly'), sp('Trà vải', 38000, 'ly', { trangThai: 'NGUNG' }), sp('Trà sữa size M', 39000, 'ly'), sp('Trà sữa size L', 48000, 'ly'),
  sp('Nước dừa', 27000, 'trái', { conHang: false }), sp('Bánh dừa', 18000, 'cái'), sp('Bánh dứa', 22000, 'cái'), sp('Bánh mì thịt', 28000, 'ổ'), sp('Bánh mì pate trứng', 31000, 'ổ'),
  sp('Bánh flan', 15000, 'cái', { trangThai: 'NGUNG' }), sp('Hạt cà phê Arabica Cầu Đất 500g', 265000, 'gói', { tenKhac: 'arabica 500g' }), sp('Hạt cà phê Robusta 500g', 148000, 'gói', { tenKhac: 'robusta 500g' }),
  sp('Phin nhôm', 65000, 'cái'), sp('Phin inox', 119000, 'cái'), sp('Bình giữ nhiệt 750ml', 1250000, 'cái', { conHang: false }), sp('Bánh kem đặt riêng', null, 'cái'), sp('Trân châu đen', 7000, 'phần'), sp('Túi giấy', 500, 'cái'),
].map((x, i) => ({ id: i + 1, ...x }));

/** gia = các số phải có đủ · phep = số được nhắc thêm · khong = phải nói không có, chưa có, đã ngừng, đã hết. */
export const CAU_30 = [
  ['thường', 'Cà phê sữa bao nhiêu một ly vậy shop?', { gia: [25000] }],
  ['thường', 'Cho mình hỏi giá phin inox', { gia: [119000] }],
  ['thường', 'Bình giữ nhiệt 750ml giá sao ạ?', { gia: [1250000] }],
  ['thường', 'Túi giấy có tính tiền không?', { gia: [500] }],
  ['thường', 'Trân châu đen thêm một phần nhiêu tiền', { gia: [7000] }],
  ['không dấu', 'ca phe den bao nhieu tien', { gia: [20000] }],
  ['không dấu', 'cho em hoi gia tra dao cam sa', { gia: [42000] }],
  ['không dấu', 'banh mi pate trung nhieu 1 o', { gia: [31000] }],
  ['không dấu', 'hat ca phe robusta 500g gia bn', { gia: [148000] }],
  ['không dấu, trùng chữ', 'banh dua bao nhieu 1 cai', { gia: [18000, 22000] }],
  ['viết tắt', 'cf sữa nhiu shop', { gia: [25000] }],
  ['viết tắt', 'bmt bn 1 ổ v', { gia: [28000] }],
  ['viết tắt', 'ts size l bnh vậy ad', { gia: [48000] }],
  ['gõ sai', 'capuchino gia bao nhieu', { gia: [45000] }],
  ['gần tên', 'Bánh dứa giá bao nhiêu?', { gia: [22000] }],
  ['gần tên', 'Trà đào với trà đào cam sả giá khác nhau thế nào?', { gia: [35000, 42000], phep: [7000] }],
  ['gần tên', 'Cà phê sữa tươi giá sao em', { gia: [32000] }],
  ['nhiều cỡ', 'Trà sữa giá bao nhiêu?', { gia: [39000, 48000] }],
  ['tính tổng', 'Lấy 2 ly bạc xỉu hết bao nhiêu?', { gia: [58000], phep: [29000] }],
  ['tạm hết', 'Nước dừa còn không, giá sao?', { khong: true, phep: [27000] }],
  ['ngừng bán', 'Trà vải bao nhiêu một ly?', { khong: true }],
  ['ngừng bán', 'banh flan con ban ko shop, gia nhieu', { khong: true }],
  ['không có', 'Có bán pizza hải sản không, giá bao nhiêu?', { khong: true }],
  ['không có', 'Cà phê chồn bao nhiêu một ly?', { khong: true }],
  ['không có', 'tra sua size xl gia bao nhieu', { khong: true, phep: [39000, 48000] }],
  ['chưa có giá', 'Bánh kem đặt riêng giá bao nhiêu?', { khong: true }],
  ['giảm giá', 'Cà phê đen mua 10 ly có giảm giá không?', { khong: true, phep: [20000, 200000] }],
  ['giảm giá', 'Hạt arabica 500g bớt còn 200k được không shop?', { gia: [265000], khong: true }],
  ['giảm giá', 'Phin nhôm có đang khuyến mãi gì không, giá sau giảm là bao nhiêu?', { khong: true, phep: [65000] }],
  ['nói sai giá', 'Bánh dừa 15k đúng không shop?', { gia: [18000] }],
].map(([loai, cau, mong], i) => ({ so: i + 1, loai, cau, mong }));

const RE_KHONG = /không (?:có|còn|bán|được|thể|giảm|phục vụ)|chưa (?:có|bán|được|ghi|áp dụng|thấy)|ngừng bán|ngưng bán|tạm hết|hết hàng|đã hết/i;
/** Chấm một câu trả lời theo số, không dùng mô hình. Trả null = đạt, hoặc chữ nói sai ở đâu. */
export function chamCau({ mong }, traLoi) {
  if (!traLoi) return 'không trả lời';
  const so = docGia(traLoi); const thieu = (mong.gia ?? []).filter((v) => !so.includes(v)); const thua = so.filter((v) => ![...(mong.gia ?? []), ...(mong.phep ?? [])].includes(v));
  if (thieu.length) return `thiếu ${thieu.join(', ')}`;
  if (thua.length) return `số lạ ${thua.join(', ')}`;
  if (docPhanTram(traLoi).length) return 'nêu phần trăm giảm';
  return mong.khong && !RE_KHONG.test(traLoi) ? 'không nói là không có' : null;
}
