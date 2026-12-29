#!/usr/bin/env node
// Connector: node connector/chay.mjs ghep <mã 6 số> | chay | kiem | bo-noi <ds | them | bat | tat | bo> [tên]
//   NC_MAY_CHU     địa chỉ máy chủ (https)
//   NC_DU_LIEU     thư mục dữ liệu, mặc định /data
//   NC_KHOA_TEP    tệp khoá mã hoá dữ liệu, mặc định /run/secrets/nc-connector-khoa; thiếu thì không khởi động. «-» = đọc từ stdin (bản cài trên máy người dùng, khoá lấy từ kho của hệ điều hành)
//   NC_KHOA_CONG   khoá công khai kiểm chữ ký gói bộ nối; thiếu thì không nạp bộ nối nào
//   NC_BO_NOI_GIA  chỉ để thử: địa chỉ nền tảng giả. NC_CHO_HTTP=1: cho http tới địa chỉ nội bộ
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { hostname, platform, release } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { docBiMat } from './lib/bi-mat.mjs';
import { docCauHinhCsdl, ghiCauHinhCsdl, kiemMaNick, xemCauHinhCsdl } from './lib/csdl-cau-hinh.mjs';
import { moSo } from './lib/so-dia.mjs';
import { taoLoi } from './lib/loi.mjs';
import { docMayChu, taoMang } from './lib/mang.mjs';
import { boNoiGia } from './lib/bo-noi-gia.mjs';
import { docCauHinhLlm, taoChayLlmCucBo } from './lib/llm-cuc-bo.mjs';
import { lenhBoNoi, napBoNoi } from './may-khach/bo-noi.mjs';
import { taoKhach } from '../api/lib/connector/khach.mjs';
import { taoKhoaMay } from '../api/lib/connector/giao-thuc.mjs';

export const PHIEN_BAN = '0.2.0';
const { NC_DU_LIEU = '/data', NC_KHOA_TEP = '/run/secrets/nc-connector-khoa', NC_KHOA_CONG, NC_BO_NOI_GIA, NC_CHO_HTTP } = process.env;
const TEP_TRANG_THAI = join(NC_DU_LIEU, 'trang-thai.json');
const GHEP_LOI = { BAD_CODE: 'Mã sai, đã dùng hoặc quá 10 phút. Tạo mã mới trên web rồi chạy lại.', RATE_LIMITED: 'Sai mã nhiều lần. Đợi 10 phút rồi thử lại.', UPGRADE_REQUIRED: 'Phiên bản Connector này quá cũ.' };

/** Nhật ký một dòng JSON, chỉ có mã và số, không có nội dung tin. */
const log = (muc, viec, them = {}) => console.log(JSON.stringify({ luc: new Date().toISOString(), muc, viec, ...them }));
const mo = () => { process.umask(0o077); mkdirSync(NC_DU_LIEU, { recursive: true }); return moSo({ duong: join(NC_DU_LIEU, 'connector.db'), biMat: docBiMat(NC_KHOA_TEP) }); };

async function ghep(ma, { 'may-chu': mayChuVao, ten }) {
  if (!/^\d{6}$/.test(ma ?? '')) throw new Error('MA: cần mã 6 số lấy trên web');
  const mayChu = docMayChu(mayChuVao ?? process.env.NC_MAY_CHU ?? '', { choHttp: NC_CHO_HTTP === '1' });
  const so = mo();
  try {
    const cu = so.docMay();
    if (cu?.deviceId) throw new Error(`DA_GHEP: thư mục này đã ghép thành ${cu.deviceId}. Muốn ghép lại, thu hồi máy trên web rồi dùng thư mục dữ liệu mới`);
    const k = taoKhoaMay();
    const r = await taoKhach({ gui: taoMang({ mayChu }) }).ghep({ code: ma, public_key: k.khoaCongKhai, device_name: ten || hostname(), os: `${platform()} ${release()}`.slice(0, 40), version: PHIEN_BAN });
    if (r.status !== 201) throw new Error(`GHEP: ${GHEP_LOI[r.json.error] ?? `máy chủ trả ${r.status} ${r.json.error ?? ''}`}`);
    so.ghiMay({ ...k, deviceId: r.json.device_id, mayChu });
    console.log(`Đã gửi yêu cầu ghép ${r.json.device_id}.\nVân tay khoá: ${r.json.fingerprint}\nMở web, so đúng vân tay này rồi bấm xác nhận trong 10 phút.`);
  } finally { so.dong(); }
}

async function chay() {
  const so = mo(); const may = so.docMay();
  if (!may?.deviceId) { so.dong(); throw new Error('CHUA_GHEP: chạy «ghep <mã>» trước'); }
  const boNoi = NC_KHOA_CONG ? await napBoNoi(NC_DU_LIEU, readFileSync(NC_KHOA_CONG), log) : {}; let dangDung = false;
  if (NC_BO_NOI_GIA) { log('canh-bao', 'bo-noi-gia', { ghiChu: 'chỉ để thử, không nối nền tảng thật' }); for (const x of ['ZALO_PERSONAL', 'TIKTOK_PERSONAL']) boNoi[x] = boNoiGia(NC_BO_NOI_GIA); }
  const cfgLlm = docCauHinhLlm({ env: process.env });
  const llm = cfgLlm ? taoChayLlmCucBo({ cauHinh: cfgLlm, log }) : null;
  if (llm) log('tin', 'llm-bat', { moHinh: cfgLlm.moHinh ?? 'tu-dong', songSong: cfgLlm.songSong, hanMs: cfgLlm.hanMs });
  const khaNang = ['message.send', ...Object.keys(boNoi).map((x) => `platform.${x.toLowerCase()}`), ...(llm ? ['llm.chat'] : [])];
  const loi = taoLoi({ so, gui: taoMang({ mayChu: may.mayChu }), boNoi, llm, phienBan: PHIEN_BAN, khaNang, log: (muc, viec, them) => { log(muc, viec, them); if (['trang-thai', 'co-quyen', 'mat-quyen'].includes(viec)) setImmediate(() => { if (!dangDung) ghiTrangThai(); }); } });
  const ghiTrangThai = () => { try { writeFileSync(`${TEP_TRANG_THAI}.moi`, JSON.stringify({ ...loi.trangThai(), ghiLuc: Date.now() })); renameSync(`${TEP_TRANG_THAI}.moi`, TEP_TRANG_THAI); } catch (e) { log('loi', 'ghi-trang-thai', { loi: e.code }); } };
  loi.chay(); ghiTrangThai(); const t = setInterval(ghiTrangThai, 10_000);
  const dung = async () => { if (dangDung) return; dangDung = true; clearInterval(t); await loi.dung(); ghiTrangThai(); so.dong(); log('tin', 'da-dung'); process.exit(0); };
  process.on('SIGTERM', dung); process.on('SIGINT', dung);
  // chạy dưới giám sát: Windows không có SIGTERM nên lời mời dừng đi qua kênh IPC; giám sát chết thì lõi cũng dừng êm
  if (process.send) { process.on('message', (m) => { if (m === 'dung') dung(); }); process.on('disconnect', dung); }
}

/** Chỉ đọc ghi tệp, không mở sổ, nên chạy được khi lõi đang chạy. Đổi xong thì mở lại lõi mới có hiệu lực. */
async function boNoiCaiThem(viec, v) {
  if (!NC_KHOA_CONG) throw new Error('KHOA_CONG: thiếu NC_KHOA_CONG');
  process.umask(0o077);
  const tai = (path) => taoMang({ mayChu: docMayChu(v['may-chu'] ?? process.env.NC_MAY_CHU ?? '', { choHttp: NC_CHO_HTTP === '1' }) })({ method: 'GET', path, themMs: 60_000 });
  const { ma, doi } = await lenhBoNoi(viec, { duLieu: NC_DU_LIEU, khoaCong: readFileSync(NC_KHOA_CONG), dongY: v['chap-nhan-rui-ro'], tai });
  if (doi) console.log('Khởi động lại Connector để áp dụng.');
  process.exitCode = ma;
}

/** Cho HEALTHCHECK: tiến trình còn sống và đã liên lạc máy chủ trong 2 phút. */
function kiem() {
  const s = JSON.parse(readFileSync(TEP_TRANG_THAI, 'utf8'));
  console.log(JSON.stringify(s, null, 2));
  process.exitCode = Date.now() - s.ghiLuc < 60_000 && s.trangThai === 'SAN_SANG' && Date.now() - s.lienLacCuoi < 120_000 ? 0 : 1;
}

/** Đọc và ghi cấu hình CSDL cần mở sổ, nên Connector phải đang dừng. Ghi thì đọc JSON từ stdin, không qua tham số dòng lệnh. */
function csdl(accountId, ghi) {
  kiemMaNick(accountId); const v = ghi ? docCauHinhCsdl(readFileSync(0, 'utf8')) : null; const so = mo();
  try { console.log(JSON.stringify(ghi ? ghiCauHinhCsdl(so, accountId, v) : xemCauHinhCsdl(so, accountId))); } finally { so.dong(); }
}

try {
  const { positionals: [lenh, ma, ...con], values } = parseArgs({ allowPositionals: true, options: { 'may-chu': { type: 'string' }, ten: { type: 'string' }, 'chap-nhan-rui-ro': { type: 'boolean' } } });
  if (lenh === 'ghep') await ghep(ma, values); else if (lenh === 'chay') await chay(); else if (lenh === 'kiem') kiem(); else if (lenh === 'bo-noi') await boNoiCaiThem([ma, ...con], values); else if (lenh === 'csdl-cau-hinh') csdl(ma, true); else if (lenh === 'csdl-xem') csdl(ma, false);
  else { console.error('Dùng: ghep <mã 6 số> [--may-chu https://…] [--ten «Tên máy»] | chay | kiem | bo-noi <ds | them | bat | tat | bo> [tên] | csdl-cau-hinh <ca_id> | csdl-xem <ca_id>'); process.exitCode = 2; }
} catch (e) { console.error(e.message); process.exitCode = 1; }
