#!/usr/bin/env node
// node may-chu/chay.mjs            chạy máy chủ (biến môi trường: xem .env.example)
// node may-chu/chay.mjs khoa       in khoá quản trị đã tự tạo
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { kiemGiong } from '../api/lib/agent/giong.mjs';
import { docBangSanPham } from '../api/lib/agent/san-pham.mjs';
import { docCsv } from '../api/lib/tri-thuc-trich.mjs';
import { kiemLuat } from './giao-dien-api.mjs';
import { taoMoHinh } from './mo-hinh.mjs';
import { docMau, taoUngDung } from './ung-dung.mjs';

const E = process.env; const DU_LIEU = resolve(E.DU_LIEU || 'du-lieu'); const MAU = resolve(E.THU_MUC_MAU || join(import.meta.dirname, '../mau'));
const log = (viec, them = {}) => console.log(JSON.stringify({ luc: new Date().toISOString(), viec, ...them }));

/** Bí mật lấy từ biến môi trường; thiếu thì tự tạo một lần rồi cất trong thư mục dữ liệu, chỉ chủ tiến trình đọc được. */
function biMat(bien, tep) {
  if (E[bien]) return E[bien];
  const f = join(DU_LIEU, tep); if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('base64url'), { mode: 0o600, flag: 'wx' });
  return readFileSync(f, 'utf8').trim();
}

/** Lần chạy đầu tiên: nạp dữ liệu mẫu để có thứ mà hỏi. NAP_MAU=0 thì bắt đầu trống. */
function napMau(kho) {
  if (kho.docCauHinh('daNapMau')) return false;
  if (E.NAP_MAU !== '0') {
    const doc = (f) => readFileSync(join(MAU, f), 'utf8'); const sp = docBangSanPham(docCsv(doc('san-pham.csv'))); const luat = kiemLuat(JSON.parse(doc('luat.json')).luat); const giong = kiemGiong(JSON.parse(doc('giong.json')));
    if (sp.loi.length || !luat.ok || !giong.ok) throw new Error('Dữ liệu mẫu hỏng');
    kho.ghiCauHinh('sanPham', sp.ds.map((x, i) => ({ id: i + 1, ...x.sp }))); kho.ghiCauHinh('luat', luat.ds); kho.ghiCauHinh('mau', docMau(JSON.parse(doc('tra-loi-nhanh.json')).mau)); kho.ghiCauHinh('giong', giong.giong); kho.ghiCauHinh('chung', JSON.parse(doc('chung.json')));
  }
  kho.ghiCauHinh('daNapMau', true); return true;
}

mkdirSync(DU_LIEU, { recursive: true });
if (process.argv[2] === 'khoa') console.log(biMat('KHOA_QUAN_TRI', 'khoa-quan-tri'));
else {
  const moHinh = taoMoHinh({ url: E.LLM_URL, khoa: E.LLM_KEY, ten: E.LLM_MODEL, them: E.LLM_THEM ? JSON.parse(E.LLM_THEM) : {} });
  const u = taoUngDung({
    duongDb: join(DU_LIEU, 'crm.db'), khoaQuanTri: biMat('KHOA_QUAN_TRI', 'khoa-quan-tri'), biMatMa: biMat('BI_MAT_CONNECTOR', 'bi-mat-connector'), moHinh,
    nguonChoPhep: (E.NGUON_CHO_PHEP ?? '').split(',').map((s) => s.trim()).filter(Boolean), tinProxy: E.TIN_PROXY === '1', log,
  });
  const mauMoi = napMau(u.kho); u.triThuc.napThuMuc(resolve(E.TRI_THUC || (E.NAP_MAU === '0' ? join(DU_LIEU, 'tri-thuc') : join(MAU, 'tri-thuc'))));
  const cong = await u.nghe(Number(E.CONG || 8080), E.DIA_CHI || '0.0.0.0');
  log('san-sang', { cong, moHinh: u.moHinh()?.ten ?? null, duLieuMau: mauMoi && E.NAP_MAU !== '0', sanPham: (u.kho.docCauHinh('sanPham') ?? []).length, nguonTriThuc: u.triThuc.dsNguon().length });
  if (!u.moHinh()) log('chu-y', { ghiChu: 'Chưa đặt mô hình ở trang LLM hay biến LLM_URL: Agent chỉ trả lời theo luật và bảng sản phẩm, câu khác thì gọi người' });
  let dang = false; const dung = async () => { if (dang) return; dang = true; await u.dong(); log('da-dung'); process.exit(0); };
  process.on('SIGTERM', dung); process.on('SIGINT', dung);
}
