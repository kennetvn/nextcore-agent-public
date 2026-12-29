// Lệnh trên máy người dùng. Bộ cài gọi `cai`; sau khi cài thì dùng nc-connector <lệnh>.
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { hostname } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { docMayChu, taoMang } from '../lib/mang.mjs';
import { docCauHinhCsdl, ghiCauHinhCsdl, kiemMaNick, xemCauHinhCsdl } from '../lib/csdl-cau-hinh.mjs';
import { kiemDiaChiLlmCucBo } from '../lib/llm-cuc-bo.mjs';
import { moSo } from '../lib/so-dia.mjs';
import { lenhBoNoi } from './bo-noi.mjs';
import { BIEN_THU, CO_NODE, MAC, TEN_MAC_DINH, WIN, cho, docJson, duong, ghiJson, ghiTep, giuKhoa, goiHe, goiPs, gocMacDinh } from './chung.mjs';
import { moGoi, soBan } from './goi.mjs';
import { coKhoa, docKhoa, khoMacDinh, khoaThuMuc, taoKhoa, xoaKhoa } from './khoa-may.mjs';
import { chayNen, coDangKy, dangKy, dangKyGoCai, goDangKy } from './tu-chay.mjs';

const CACH_DUNG = `Dùng: nc-connector <lệnh>
  trang-thai              đang chạy hay không, còn bao nhiêu tin chờ gửi lên
  dung | chay             dừng hẳn, hoặc chạy lại (kể cả sau khi khởi động lại máy)
  cap-nhat <tệp .ncgoi>   cập nhật từ tệp; bình thường Connector tự cập nhật
  bo-noi ds               các bộ nối đã cài
  bo-noi them zalo | csdl cài bộ nối Zalo cá nhân, hoặc cơ sở dữ liệu (cài xong vẫn tắt)
  bo-noi bat | tat <tên>  bật, tắt bộ nối
  llm dat --dia-chi <url> [--mo-hinh <tên>] [--song-song <1..8>] [--han-giay <1..120>]
  llm xem | xoa           xem hoặc gỡ cấu hình mô hình tự chạy trên máy này
  csdl dat ca_<số> [--tep <tệp .json>]   lưu kết nối cơ sở dữ liệu, mã hoá trên máy này; thiếu --tep thì đọc từ stdin
  csdl xem ca_<số>        xem kết nối đã lưu, không in mật khẩu
  go [--bo-tin]           gỡ khỏi máy, xoá cả dữ liệu`;
const NOI = {
  SAN_SANG: 'Đang chạy, đã nối máy chủ', DANG_NOI: 'Đang nối máy chủ', MAT_MANG: 'Mất mạng, tin nhận được vẫn giữ trên máy', DEVICE_PENDING: 'Đang chờ bạn xác nhận trên web', PAIRING_EXPIRED: 'Quá hạn xác nhận. Gỡ rồi cài lại với mã mới',
  DEVICE_REVOKED: 'Máy đã bị thu hồi trên web. Gỡ rồi cài lại với mã mới', TENANT_INACTIVE: 'Doanh nghiệp đang bị khoá', CAN_NANG_CAP: 'Bản này quá cũ, đang chờ bản mới',
};
const noi = (s) => console.log(s);
const songDuoc = (p) => { const nha = giuKhoa(p.khoaChay); if (nha) { nha(); return false; } return true; };

async function dungHan(p, giay = 40) {
  if (!existsSync(p.duLieu)) return;
  ghiTep(p.tamDung, '1');
  for (let i = 0; i < giay * 4; i++) { if (!songDuoc(p)) return; await cho(250); }
  // không dừng êm được: đóng đúng các tiến trình chạy từ thư mục cài này
  if (WIN) goiPs(`Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:NC_DUONG -and $_.Id -ne ${process.pid} } | Stop-Process -Force`, { env: { NC_DUONG: p.node } });
  else for (const d of goiHe('/bin/ps', ['-axo', 'pid=,command=']).ra.split('\n')) { const m = /^\s*(\d+)\s+(.*)$/.exec(d); if (m && m[2].startsWith(`${p.node} `) && Number(m[1]) !== process.pid) process.kill(Number(m[1]), 'SIGKILL'); }
  await cho(500); if (songDuoc(p)) throw new Error('DUNG: Connector không chịu dừng. Khởi động lại máy rồi thử lại');
}
function goiLoi(p, ch, ban, thamSo) {
  const { NODE_OPTIONS: _bo, ...env } = process.env;
  const r = spawnSync(p.node, [...CO_NODE, join(p.ban(ban), 'connector', 'chay.mjs'), ...thamSo], { encoding: 'utf8', input: docKhoa(ch.khoKhoa, p, ch.ten), windowsHide: true, timeout: 60_000, env: { ...env, ...ch.bien, NC_DU_LIEU: p.duLieu, NC_KHOA_TEP: '-', NC_KHOA_CONG: p.khoaCong, NC_MAY_CHU: ch.mayChu } });
  return { ma: r.status ?? -1, ra: (r.stdout ?? '').trim(), loi: (r.stderr ?? '').trim() };
}
async function hoi(cau) { const r = createInterface({ input: process.stdin, output: process.stdout }); try { return (await r.question(cau)).trim(); } finally { r.close(); } }

async function goSach(p, ten, khoKhoa) {
  goDangKy(ten); await dungHan(p); xoaKhoa(khoKhoa, p, ten);
  for (const f of [p.duLieu, join(p.goc, 'ban'), p.cauHinh, p.hienTai, p.khoaCong]) rmSync(f, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

/** nguon = thư mục bộ cài đã xả: node(.exe), khoa-cap-nhat.pem, ban/ (mã của một bản, kèm ban.json). */
async function cai(v, nguon) {
  const ten = v['ten-cai'] ?? TEN_MAC_DINH; if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]{2,59}$/.test(ten)) throw new Error('TEN: tên bản cài chỉ gồm chữ không dấu, số, cách, chấm, gạch');
  const goc = v.goc ?? gocMacDinh(ten); if (!isAbsolute(goc) || basename(goc).length < 3) throw new Error('GOC: thư mục cài phải là đường dẫn đầy đủ');
  const p = duong(goc); const { ban } = docJson(join(nguon, 'ban', 'ban.json')); const cu = docJson(p.hienTai); const chCu = docJson(p.cauHinh);
  const bien = Object.fromEntries(BIEN_THU.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  if (existsSync(goc) && !chCu) throw new Error(`GOC: ${goc} đã có sẵn và không phải bản cài Connector`);
  if (cu && soBan(ban, cu.ban) < 0) throw new Error(`BAN_CU: máy đang có bản ${cu.ban}, mới hơn bộ cài này (${ban})`);
  const mayChu = chCu?.mayChu ?? docMayChu(v['may-chu'] ?? thieuMayChu(), { choHttp: bien.NC_CHO_HTTP === '1' });
  const ch = chCu ?? { ten, mayChu, khoKhoa: khoMacDinh(), bien };
  if (!ch.khoKhoa) throw new Error('Bộ cài này chỉ dành cho Windows và macOS');

  noi(`${ten} ${ban}\nCài vào ${goc}\n`);
  let huy = false; process.once('SIGINT', () => { huy = true; });
  const kiemHuy = () => { if (huy) throw new Error('Đã huỷ'); };
  try {
    if (cu) await dungHan(p);
    mkdirSync(join(goc, 'ban'), { recursive: true, mode: 0o700 }); ghiJson(p.cauHinh, ch); khoaThuMuc(p.duLieu); ghiTep(p.tamDung, '1');
    for (const [tu, den] of [[join(nguon, basename(p.node)), p.node], [join(nguon, 'khoa-cap-nhat.pem'), p.khoaCong], ...['khoi-dong.mjs', basename(p.lenh)].map((f) => [join(nguon, 'ban', 'connector', 'may-khach', f), join(goc, f)])]) { copyFileSync(tu, `${den}.moi`); renameSync(`${den}.moi`, den); }
    if (!WIN) for (const f of [p.node, p.lenh]) chmodSync(f, 0o700);
    if (!cu || cu.ban !== ban) { rmSync(p.ban(ban), { recursive: true, force: true }); cpSync(join(nguon, 'ban'), `${p.ban(ban)}.tam`, { recursive: true }); renameSync(`${p.ban(ban)}.tam`, p.ban(ban)); }
    ghiJson(p.hienTai, !cu ? { ban, truoc: null, hong: {} } : cu.ban === ban ? cu : { ban, truoc: cu.ban, hong: {}, thu: 1 });
    if (!coKhoa(ch.khoKhoa, p, ten)) { if (existsSync(join(p.duLieu, 'connector.db'))) throw new Error('KHO_KHOA: có dữ liệu cũ nhưng mất khoá mở. Thu hồi máy trên web, gỡ rồi cài lại'); taoKhoa(ch.khoKhoa, p, ten); }

    if (!ch.may) {
      const hoiDuoc = !v.ma && process.stdin.isTTY;
      if (hoiDuoc) noi('Mở trang quản trị CRM, vào mục Connector, bấm «Ghép máy» để lấy mã 6 số.');
      for (let lan = 1; ; lan++) {
        const ma = v.ma ?? (hoiDuoc ? await hoi('Mã 6 số: ') : null); kiemHuy();
        if (!ma) throw new Error('MA: thiếu mã 6 số (--ma)');
        const r = goiLoi(p, ch, ban, ['ghep', ma, '--ten', v['ten-may'] ?? hostname()]); kiemHuy();
        if (r.ma === 0) { ch.may = /cd_\d+/.exec(r.ra)[0]; noi(`\n${r.ra}\n`); break; }
        const daGhep = /DA_GHEP.*(cd_\d+)/.exec(r.loi); if (daGhep) { ch.may = daGhep[1]; break; }
        if (!hoiDuoc || lan >= 5) throw new Error(r.loi || `Ghép không được (mã ${r.ma})`);
        noi(r.loi);
      }
      ghiJson(p.cauHinh, ch);
    }
    ch.cach = dangKy({ ten, p, cach: v['tu-chay'] === 'run' ? 'RUN' : null }); ghiJson(p.cauHinh, ch); dangKyGoCai({ ten, p, ban });
    rmSync(p.tamDung, { force: true }); const luc = Date.now();
    if (!chayNen({ ten, p, cach: ch.cach })) throw new Error('TU_CHAY: đã đăng ký nhưng chưa chạy được');
    process.removeAllListeners('SIGINT');
    let truoc = null; const han = Date.now() + (v['khong-cho'] ? 60_000 : 11 * 60_000);
    while (Date.now() < han) {
      const s = docJson(p.trangThai);
      if (s?.ghiLuc >= luc) { if (s.trangThai !== truoc) { truoc = s.trangThai; noi(NOI[truoc] ?? truoc); } if (v['khong-cho'] || !['DANG_NOI', 'DEVICE_PENDING', 'MAT_MANG'].includes(truoc)) break; }
      await cho(500);
    }
    if (!truoc) throw new Error('CHAY: đã cài nhưng chưa thấy Connector chạy. Xem du-lieu/nhat-ky.log');
    noi(`\nXong. Connector chạy nền và tự chạy lại khi bạn đăng nhập máy.\nXem trạng thái: "${p.lenh}" trang-thai`);
    return ['SAN_SANG', 'DANG_NOI', 'DEVICE_PENDING', 'MAT_MANG'].includes(truoc) ? 0 : 1;
  } catch (e) {
    if (!cu) { await goSach(p, ten, ch.khoKhoa).then(() => rmSync(goc, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })).catch((x) => noi(`Chưa dọn hết: ${x.message}`)); noi('Chưa cài được, đã dọn các tệp vừa chép.'); }
    else if (existsSync(p.hienTai) && !songDuoc(p)) { rmSync(p.tamDung, { force: true }); chayNen({ ten, p, cach: ch.cach }); }
    throw e;
  }
}

function trangThai(p, ch) {
  const s = docJson(p.trangThai); const ht = docJson(p.hienTai); const cn = docJson(p.ketQua); const song = songDuoc(p); const moi = s && Date.now() - s.ghiLuc < 60_000;
  noi(`${ch.ten} ${ht.ban}  (${ch.may ?? 'chưa ghép'})`);
  noi(existsSync(p.tamDung) ? 'Đang dừng theo lệnh của bạn' : !song ? 'Không chạy' : moi ? NOI[s.trangThai] ?? s.trangThai : 'Đang mở lại');
  if (s) { noi(`Tin chờ gửi lên: ${s.suKienCho} · việc chờ làm: ${s.viecCho} · việc không rõ kết quả: ${s.viecKhongRo}`); for (const n of s.nick ?? []) noi(`Nick ${n.id}: ${n.coQuyen && moi && song ? 'đang chạy' : 'chưa chạy'}${n.boNoi ? ` · ${n.boNoi.ma}${n.boNoi.tu ? ` · giữ phiên từ ${new Date(n.boNoi.tu).toLocaleString('vi-VN')} · đứt ${n.boNoi.soLanDut} lần` : ''}` : ''}`); }
  const dk = coDangKy(ch.ten); noi(dk ? 'Tự chạy khi đăng nhập: có' : 'Tự chạy khi đăng nhập: KHÔNG. Cài lại để sửa');
  if (cn) noi(`Cập nhật gần nhất: ${cn.ban ?? '?'} ${{ DA_CAP_NHAT: 'đã lên', DA_LUI: 'hỏng, đã về bản cũ', TU_CHOI: `bị từ chối (${cn.loi})` }[cn.ketQua]}`);
  return song && moi && s.trangThai === 'SAN_SANG' && dk ? 0 : 1;
}

async function capNhat(p, tep) {
  if (!tep) throw new Error('Thiếu tệp .ncgoi'); if (!songDuoc(p)) throw new Error('Connector đang dừng. Chạy «nc-connector chay» trước');
  const chu = readFileSync(resolve(tep), 'utf8'); const g = moGoi(chu, readFileSync(p.khoaCong)); const luc = Date.now();
  if (soBan(g.ban, docJson(p.hienTai).ban) <= 0) throw new Error(`BAN_CU: gói ${g.ban} không mới hơn bản đang chạy`);
  ghiTep(p.choCapNhat, chu); noi(`Đang cập nhật lên ${g.ban}…`);
  for (let i = 0; i < 480; i++) { const k = docJson(p.ketQua); if (k?.luc >= luc) { noi(k.ketQua === 'DA_CAP_NHAT' ? `Đã lên bản ${k.ban}` : k.ketQua === 'DA_LUI' ? `Bản ${k.ban} không chạy được, đã về bản ${k.dangChay}` : k.loi); return k.ketQua === 'DA_CAP_NHAT' ? 0 : 1; } await cho(250); }
  throw new Error('Quá 2 phút chưa có kết quả. Xem nc-connector trang-thai');
}

async function napLaiNeuChay(p) {
  if (!songDuoc(p)) return;
  ghiTep(p.napLai, '1'); let xoaLuc = null; const het = Date.now() + 60_000;
  while (Date.now() < het) { xoaLuc ??= existsSync(p.napLai) ? null : Date.now(); if (xoaLuc && docJson(p.trangThai)?.ghiLuc > xoaLuc) { noi('Connector đã chạy lại với cấu hình mới.'); return; } await cho(250); }
  throw new Error('NAP_LAI: đã lưu nhưng Connector chưa chạy lại. Xem nc-connector trang-thai');
}

/** Giám sát chỉ đọc cấu hình lúc khởi động, và sau khi tự cập nhật thì vẫn là giám sát của bản cũ: đổi cấu hình phải mở lại cả giám sát. */
async function moLai(p, ch) {
  rmSync(p.tamDung, { force: true }); const luc = Date.now();
  for (let i = 0; i < 240; i++) {
    if (i % 12 === 0 && !songDuoc(p)) chayNen({ ten: ch.ten, p, cach: ch.cach }); // gọi lúc tiến trình cũ chưa thoát hẳn thì hệ điều hành bỏ qua, nên gọi lại
    await cho(250); if ((docJson(p.trangThai)?.ghiLuc ?? 0) > luc) { noi('Connector đã chạy lại với cấu hình mới.'); return; }
  }
  throw new Error('NAP_LAI: đã lưu nhưng Connector chưa chạy lại. Xem nc-connector trang-thai');
}
/** Làm một việc khi Connector đã dừng rồi mở lại. Người dùng đang cho dừng thì để yên. */
async function khiDung(p, ch, viec) {
  if (existsSync(p.tamDung) && !songDuoc(p)) return viec();
  await dungHan(p);
  let r; try { r = await viec(); } catch (e) { await moLai(p, ch).catch(() => {}); throw e; }
  await moLai(p, ch); return r;
}

async function csdl(p, ch, [viec, nick], v) {
  if (!['dat', 'xem'].includes(viec) || !nick || (viec === 'dat' && !v.tep && process.stdin.isTTY)) { noi('Dùng: nc-connector csdl dat ca_<số> --tep <tệp .json> | csdl xem ca_<số>\nTệp: {"loai":"mysql","host":"127.0.0.1","port":3306,"user":"…","password":"…","database":"…"}'); return 2; }
  kiemMaNick(nick); const moi = viec === 'dat' ? docCauHinhCsdl(readFileSync(v.tep ? resolve(v.tep) : 0, 'utf8')) : null;
  const kq = await khiDung(p, ch, () => { const so = moSo({ duong: join(p.duLieu, 'connector.db'), biMat: docKhoa(ch.khoKhoa, p, ch.ten) }); try { return moi ? ghiCauHinhCsdl(so, nick, moi) : xemCauHinhCsdl(so, nick); } finally { so.dong(); } });
  noi(JSON.stringify(kq)); if (moi && v.tep) noi(`Đã lưu. Nên xoá ${v.tep} vì trong đó có mật khẩu.`);
  return 0;
}

async function boNoi(p, ch, thamSo, v) {
  const tai = (path) => taoMang({ mayChu: docMayChu(ch.mayChu, { choHttp: ch.bien?.NC_CHO_HTTP === '1' }) })({ method: 'GET', path, themMs: 60_000 });
  const { ma, doi } = await lenhBoNoi(thamSo, { duLieu: p.duLieu, khoaCong: readFileSync(p.khoaCong), dongY: v['chap-nhan-rui-ro'], hoi: process.stdin.isTTY ? hoi : null, tai, noi });
  if (doi) await napLaiNeuChay(p);
  return ma;
}

async function cauHinhLlm(p, ch, [viec], v) {
  if (viec === 'xem') {
    if (!ch.llm) { noi('Chưa khai báo mô hình tự chạy trên máy này.'); return 0; }
    noi(`Địa chỉ cục bộ: ${ch.llm.diaChi}\nMô hình: ${ch.llm.moHinh ?? 'tự chọn theo máy chủ mô hình'}\nSong song tối đa: ${ch.llm.songSong}\nHạn chờ: ${Math.round(ch.llm.hanMs / 1000)} giây\nKhoá cục bộ: ${ch.llm.khoa ? 'có' : 'không'}`);
    return 0;
  }
  if (viec === 'xoa') {
    delete ch.llm; await khiDung(p, ch, () => ghiJson(p.cauHinh, ch)); noi('Đã gỡ cấu hình mô hình tự chạy.'); return 0;
  }
  if (viec === 'dat') {
    const { goc } = kiemDiaChiLlmCucBo(v['dia-chi']);
    const songSong = Math.min(8, Math.max(1, Math.floor(Number(v['song-song'] ?? 1) || 1)));
    const hanMs = Math.min(120_000, Math.max(1000, Math.floor((Number(v['han-giay'] ?? 45) || 45) * 1000)));
    ch.llm = { diaChi: goc, ...(v['mo-hinh'] ? { moHinh: String(v['mo-hinh']).trim() } : {}), ...(v.khoa ? { khoa: String(v.khoa).trim() } : {}), songSong, hanMs };
    await khiDung(p, ch, () => ghiJson(p.cauHinh, ch)); noi('Đã lưu cấu hình mô hình tự chạy (chỉ lưu trên máy này, không gửi địa chỉ lên máy chủ).'); return 0;
  }
  noi('Dùng: nc-connector llm dat --dia-chi http://127.0.0.1:18431/v1 [--mo-hinh <tên>] [--song-song <1..8>] [--han-giay <1..120>] | xem | xoa');
  return 2;
}

async function go(p, ch, v) {
  const s = docJson(p.trangThai); const con = (s?.suKienCho ?? 0) + (s?.viecChuaBao ?? 0);
  if (con && !v['bo-tin']) {
    noi(`Còn ${con} mục chưa gửi lên máy chủ, gỡ bây giờ là mất.`);
    if (!process.stdin.isTTY || !/^co$/i.test(await hoi('Gõ «co» để vẫn gỡ, phím khác để thôi: '))) { noi('Chưa gỡ. Muốn gỡ luôn thì thêm --bo-tin'); return 4; }
  }
  await goSach(p, ch.ten, ch.khoKhoa);
  noi(`Đã gỡ ${ch.ten} khỏi máy.${ch.may ? ` Nhớ thu hồi máy ${ch.may} trên web.` : ''}`);
  return 0; // phần còn lại của thư mục gốc do nc-connector(.cmd) xoá, vì node đang chạy từ đó
}

const thieuMayChu = () => { throw new Error('MAY_CHU: thêm --may-chu https://dia-chi-crm-cua-ban'); };

export async function lenh(argv, { goc = null, nguon = null } = {}) {
  let v = {};
  try {
    const { positionals: [viec, ...con], values } = parseArgs({ args: argv, allowPositionals: true, options: { ma: { type: 'string' }, 'ten-may': { type: 'string' }, 'may-chu': { type: 'string' }, 'ten-cai': { type: 'string' }, goc: { type: 'string' }, 'tu-chay': { type: 'string' }, 'khong-cho': { type: 'boolean' }, 'bo-tin': { type: 'boolean' }, 'chap-nhan-rui-ro': { type: 'boolean' }, hoi: { type: 'boolean' }, 'dia-chi': { type: 'string' }, 'mo-hinh': { type: 'string' }, khoa: { type: 'string' }, 'song-song': { type: 'string' }, 'han-giay': { type: 'string' }, tep: { type: 'string' } } });
    v = values;
    if (viec === 'cai' && nguon) return await cai(v, nguon);
    const p = goc && duong(goc); const ch = p && docJson(p.cauHinh);
    if (!ch) { noi(CACH_DUNG); return 2; }
    if (viec === 'trang-thai') return trangThai(p, ch);
    if (viec === 'dung') { await dungHan(p); noi('Đã dừng. Tin mới sẽ không được nhận cho tới khi chạy lại.'); return 0; }
    if (viec === 'chay') { rmSync(p.tamDung, { force: true }); if (!songDuoc(p) && !chayNen({ ten: ch.ten, p, cach: ch.cach })) throw new Error('Không chạy được. Cài lại để sửa'); noi('Đang chạy.'); return 0; }
    if (viec === 'cap-nhat') return await capNhat(p, con[0]);
    if (viec === 'bo-noi') return await boNoi(p, ch, con, v);
    if (viec === 'llm') return await cauHinhLlm(p, ch, con, v);
    if (viec === 'csdl') return await csdl(p, ch, con, v);
    if (viec === 'go') return await go(p, ch, v);
    noi(CACH_DUNG); return 2;
  } catch (e) { console.error(`\n${e.message}`); return 1; } finally { if (v.hoi && process.stdin.isTTY) await hoi('\nNhấn Enter để đóng. '); }
}

if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) process.exitCode = await lenh(process.argv.slice(2), { nguon: resolve(import.meta.dirname, '../../..') });
