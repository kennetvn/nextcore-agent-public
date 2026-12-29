// Lượt thử bộ cài macOS trên máy Mac thật: LaunchAgent, Keychain, tiến trình thật; máy chủ và nền tảng giả ở cổng trống. Tên bản cài, thư mục, dữ liệu riêng, tự gỡ sạch kể cả khi hỏng giữa chừng.
//   node connector/thu/cai-mac.mjs                      tự dựng bộ cài bằng khoá thử, chạy đủ mọi bước
//   node connector/thu/cai-mac.mjs --tep <tệp .sh>      thử đúng tệp đã phát hành; bỏ các bước cần ký gói (cập nhật, bộ nối)
// Chạy trong phiên đang đăng nhập màn hình của chủ máy, không sudo. Không khởi động lại máy: «mở lại» là gỡ rồi nạp lại đúng LaunchAgent đã đăng ký.
import { spawn } from 'node:child_process';
import { createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, release, tmpdir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as cho } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { dung, taoGoi } from '../bo-cai/dong-goi.mjs';
import { docJson, duong, goiHe } from '../may-khach/chung.mjs';
import { NHAN_BO_NOI, dongGoi } from '../may-khach/goi.mjs';
import { coKhoa, xoaKhoa } from '../may-khach/khoa-may.mjs';
import { coDangKy, goDangKy } from '../may-khach/tu-chay.mjs';
import { moMayChuGia } from './may-chu-gia.mjs';

if (process.platform !== 'darwin' || process.getuid() === 0) { console.error('Chỉ chạy trên macOS, bằng tài khoản thường.'); process.exit(2); }
const { values: { tep } } = parseArgs({ options: { tep: { type: 'string' } } }); const NGAN = !!tep;
const khoa = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }); const KIEU = `mac-${process.arch}`;
const TEN = `nc-thu-p6m-${randomBytes(3).toString('hex')}`; const T = mkdtempSync(join(tmpdir(), 'nc-p6m-')); const GOC = join(T, 'Thư mục có dấu', TEN); mkdirSync(join(T, 'Thư mục có dấu')); const p = duong(GOC);
const NHAN = `nc-connector.${TEN}`; const MIEN = `gui/${userInfo().uid}`; const PLIST = join(homedir(), 'Library', 'LaunchAgents', `${NHAN}.plist`); const launchctl = (...a) => goiHe('/bin/launchctl', a);
const kq = { macOS: goiHe('/usr/bin/sw_vers', ['-productVersion']).ra.trim(), nhan: release(), kieu: KIEU, boCai: NGAN ? 'đã phát hành' : 'dựng tại chỗ' }; const ghi = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const doi = async (ten, fn, giay = 40) => { const t = Date.now(); while (Date.now() - t < giay * 1000) { const r = await fn(); if (r) return Date.now() - t; await cho(50); } throw new Error(`quá hạn: ${ten}`); };
const khang = (dk, chu) => { if (!dk) throw new Error(`SAI: ${chu}`); };
/** Tiến trình node chạy từ thư mục cài thử. So bằng tên bản cài vì ps có thể viết lại chữ có dấu trong đường dẫn. */
const tienTrinh = () => goiHe('/bin/ps', ['-axww', '-o', 'pid=,command=']).ra.split('\n').map((d) => /^\s*(\d+)\s+(.*)$/.exec(d)).filter((m) => m?.[2].includes(`/${TEN}/node `)).map((m) => ({ id: Number(m[1]), loi: m[2].includes('chay.mjs') }));
const pid = (loi) => tienTrinh().find((x) => x.loi === loi)?.id; const giet = (id) => { try { process.kill(id, 'SIGKILL'); } catch { /* đã chết */ } };
/** Bất đồng bộ: máy chủ giả nằm cùng tiến trình này. */
const chay = (f, a, env = {}) => { const c = spawn(f, a, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 150_000, env: { ...process.env, ...env } }); c.ra = ''; for (const o of [c.stdout, c.stderr]) o.setEncoding('utf8').on('data', (d) => { c.ra += d; }); c.het = new Promise((ok) => { c.on('exit', (ma, th) => ok(ma ?? th)); }); return c; };
const nc = async (...a) => { const c = chay(p.lenh, a); return { ma: await c.het, ra: c.ra.trim() }; };
const tt = () => docJson(p.trangThai); const banChay = () => docJson(p.hienTai)?.ban; const sanSang = (t) => tt()?.ghiLuc > t && tt().trangThai === 'SAN_SANG';
const canhTam = () => readdirSync(tmpdir()).filter((x) => x.startsWith('nc-connector-cai.')); const tamTruoc = new Set(canhTam());

const mc = await moMayChuGia(); let hong = null; const kho = join(T, 'kho');
const doiBan = (ban) => (s) => s.replace(/PHIEN_BAN = '[\d.]+'/, `PHIEN_BAN = '${ban}'`);
const goiThu = (ban, them = {}) => taoGoi(khoa, { 'connector/chay.mjs': (s) => (them.chay ?? ((x) => x))(doiBan(ban)(s)), ...them.tep }).goi;
const luu = (ten, nd) => { const f = join(T, ten); writeFileSync(f, nd); return f; };
const caiDat = (ma, f) => chay('/bin/bash', [f, ...(ma ? ['--ma', ma] : []), '--ten-may', 'Máy thử', '--ten-cai', TEN, '--goc', GOC, '--may-chu', mc.url, '--khong-cho'], { NC_CHO_HTTP: '1', NC_BO_NOI_GIA: mc.urlNt, NC_NHIP_CAP_NHAT_MS: '3000' });
try {
  let t = Date.now(); const sh = NGAN ? resolve(tep) : await dung(KIEU, { khoa, ra: join(T, 'ra'), kho }); if (!NGAN) { kq.dungBoCaiMs = Date.now() - t; ghi('dựng bộ cài', kq.dungBoCaiMs, 'ms'); }
  // ---- mã sai thì không để lại gì ----
  const sai = caiDat('000000', sh); khang((await sai.het) !== 0, 'mã sai mà cài xong'); khang(!existsSync(GOC) && !coDangKy(TEN) && !coKhoa('KEYCHAIN', p, TEN), `mã sai còn sót: ${sai.ra}`); ghi('mã sai: đã tự dọn');

  // ---- cài và ghép ----
  const t0 = Date.now(); const c = caiDat(await mc.taoMa(), sh); kq.toiVanTayMs = await doi('in vân tay', () => /Vân tay khoá: \S+/.test(c.ra) || (c.exitCode && khang(false, c.ra)), 90);
  await mc.batNick(); await mc.xacNhan(c.ra); await doi('đã nối', () => tt()?.trangThai === 'SAN_SANG', 60); kq.caiGhepNoiMs = Date.now() - t0; khang((await c.het) === 0, c.ra);
  khang(coDangKy(TEN) === 'LAUNCHD' && launchctl('print', `${MIEN}/${NHAN}`).ma === 0, 'LaunchAgent'); ghi('cài + ghép + nối', kq.caiGhepNoiMs, 'ms');
  mc.batBom({ nhip: 150 }); await doi('có tin vào', () => mc.nhan.length > 20, 90);
  const quyen = (f) => (statSync(f).mode & 0o777).toString(8); kq.quyen = { duLieu: quyen(p.duLieu), csdl: quyen(join(p.duLieu, 'connector.db')), cauHinh: quyen(p.cauHinh) }; khang(kq.quyen.duLieu === '700' && kq.quyen.cauHinh === '600', JSON.stringify(kq.quyen));
  khang(coKhoa('KEYCHAIN', p, TEN) && !existsSync(p.khoa), 'khoá phải nằm trong Keychain'); khang(!/PRIVATE KEY|tin \d/.test(['connector.db', 'connector.db-wal', 'nhat-ky.log'].map((f) => (existsSync(join(p.duLieu, f)) ? readFileSync(join(p.duLieu, f), 'latin1') : '')).join('')), 'lộ nội dung trên đĩa');

  // ---- giết lõi, rồi giết giám sát ----
  const loi1 = pid(true); giet(loi1); t = Date.now(); const n = mc.nhan.length; await doi('lõi dậy', () => mc.nhan.length > n + 10 && tt().ghiLuc > t, 60); kq.gietLoiDayMs = Date.now() - t; khang(pid(true) !== loi1, 'lõi mới'); ghi('giết lõi, dậy sau', kq.gietLoiDayMs, 'ms');
  const gs = pid(false); giet(gs); t = Date.now(); await doi('giám sát dậy', () => { const x = pid(false); return x && x !== gs; }, 60); await doi('nối lại', () => sanSang(t), 40); kq.gietGiamSatDayMs = Date.now() - t; ghi('giết giám sát, dậy sau', kq.gietGiamSatDayMs, 'ms');
  // ---- giả khởi động lại: gỡ khỏi launchd, đóng hết, nạp lại đúng plist đã đăng ký ----
  launchctl('bootout', `${MIEN}/${NHAN}`); await doi('đóng hết', () => { for (const x of tienTrinh()) giet(x.id); return !tienTrinh().length; }, 20); t = Date.now();
  await doi('nạp lại LaunchAgent', () => launchctl('bootstrap', MIEN, PLIST).ma === 0, 20); await doi('chạy lại sau khởi động', () => sanSang(t), 60); kq.moLaiMs = Date.now() - t; ghi('mở lại từ LaunchAgent', kq.moLaiMs, 'ms');
  const xem = await nc('trang-thai'); khang(xem.ma === 0, xem.ra); kq.trangThai = xem.ra.split('\n').map((x) => x.trim());

  if (!NGAN) {
    // ---- bộ nối: bật thì lõi nạp lại ngay, giám sát vẫn là tiến trình cũ ----
    const bn = dongGoi({ ban: '1.0.0', nodeToiThieu: '22.0.0', tep: { 'ban.json': JSON.stringify({ ban: '1.0.0', ten: 'zalo', nenTang: 'ZALO_PERSONAL', canhBao: 'Có thể bị khoá' }), 'bo-noi/zalo.mjs': 'export const boNoi = () => ({});' } }, khoa, NHAN_BO_NOI);
    let r = await nc('bo-noi', 'them', luu('zalo.ncgoi', bn)); khang(r.ma === 0, r.ra); khang((await nc('bo-noi', 'bat', 'zalo')).ma === 4, 'bật mà chưa nhận rủi ro'); const [l0, g0] = [pid(true), pid(false)];
    t = Date.now(); r = await nc('bo-noi', 'bat', 'zalo', '--chap-nhan-rui-ro'); khang(r.ma === 0 && pid(true) !== l0 && pid(false) === g0, `bật bộ nối: ${r.ra}`); kq.batBoNoiMs = Date.now() - t; r = await nc('bo-noi', 'tat', 'zalo'); khang(r.ma === 0, r.ra); await doi('nối lại', () => sanSang(t)); ghi('bật bộ nối, nạp lại sau', kq.batBoNoiMs, 'ms');
    // ---- mô hình tự chạy và CSDL: lưu xong là lõi đang chạy với cấu hình mới; mật khẩu không hiện ở đâu ----
    { const nk = () => readFileSync(p.nhatKy, 'utf8'); const dem = () => nk().split('"viec":"llm-bat"').length - 1; const d0 = dem(); const mk = randomBytes(12).toString('hex');
      t = Date.now(); let x = await nc('llm', 'dat', '--dia-chi', 'http://127.0.0.1:9/v1', '--mo-hinh', 'thu'); khang(x.ma === 0 && dem() === d0 + 1, `llm dat: ${x.ra}`); kq.llmDatMs = Date.now() - t; await doi('nối lại', () => sanSang(t));
      x = await nc('llm', 'xoa'); khang(x.ma === 0 && dem() === d0 + 1 && /Chưa khai báo/.test((await nc('llm', 'xem')).ra), `llm xoa: ${x.ra}`);
      t = Date.now(); x = await nc('csdl', 'dat', 'ca_1', '--tep', luu('csdl.json', JSON.stringify({ loai: 'mysql', host: '127.0.0.1', user: 'chi_doc', password: mk, database: 'kho_hang' }))); khang(x.ma === 0, `csdl dat: ${x.ra}`); kq.csdlDatMs = Date.now() - t; await doi('nối lại', () => sanSang(t));
      const y = await nc('csdl', 'xem', 'ca_1'); khang(y.ma === 0 && y.ra.includes('"database":"kho_hang"') && y.ra.includes('"coMatKhau":true'), `csdl xem: ${y.ra}`); khang(![x.ra, y.ra, nk(), readFileSync(p.cauHinh, 'utf8')].some((s) => s.includes(mk)), 'lộ mật khẩu CSDL');
      const s = await nc('csdl', 'dat', 'ca_1', '--tep', luu('sai.json', '{')); khang(s.ma === 1 && pid(true), `cấu hình sai: ${s.ra}`); ghi('llm dat', kq.llmDatMs, 'ms, csdl dat', kq.csdlDatMs, 'ms'); }
    // ---- gói bị từ chối: sửa một byte, khoá khác, bản cũ ----
    const tot = goiThu('0.2.1'); const kSua = JSON.parse(tot); kSua.than = `${kSua.than.slice(0, 200)}${kSua.than[200] === 'A' ? 'B' : 'A'}${kSua.than.slice(201)}`; const banTruoc = banChay();
    const la = taoGoi(generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { 'connector/chay.mjs': doiBan('9.9.9') }).goi;
    kq.tuChoi = {}; for (const [ten, nd] of Object.entries({ 'sửa một byte': JSON.stringify(kSua), 'khoá khác': la, 'bản cũ': goiThu('0.0.9') })) {
      r = await nc('cap-nhat', luu('goi.ncgoi', nd)); khang(r.ma === 1, `${ten}: ${r.ra}`); const luc = Date.now(); writeFileSync(p.choCapNhat, nd); await doi('giám sát từ chối', () => docJson(p.ketQua)?.luc >= luc, 20);
      kq.tuChoi[ten] = `${docJson(p.ketQua).ketQua} ${docJson(p.ketQua).loi.split(':')[0]}`; khang(docJson(p.ketQua).ketQua === 'TU_CHOI' && banChay() === banTruoc, ten);
    } ghi('từ chối', JSON.stringify(kq.tuChoi));
    // ---- cập nhật giữa lúc có hàng đợi, bản chết ngay thì lùi, tự cập nhật từ máy chủ ----
    t = Date.now(); r = await nc('cap-nhat', luu('goi.ncgoi', tot)); khang(r.ma === 0 && banChay() === '0.2.1' && tt().phienBan === '0.2.1', r.ra); kq.capNhatMs = Date.now() - t; ghi('lên 0.2.1 sau', kq.capNhatMs, 'ms');
    t = Date.now(); r = await nc('cap-nhat', luu('goi.ncgoi', goiThu('0.2.2', { chay: (s) => s.replace('async function chay() {', "async function chay() { throw new Error('hong');") }))); khang(r.ma === 1 && banChay() === '0.2.1', r.ra); await doi('chạy lại 0.2.1', () => tt().phienBan === '0.2.1' && sanSang(t)); kq.luiBanChetMs = Date.now() - t; ghi('bản chết ngay, lùi sau', kq.luiBanChetMs, 'ms');
    t = Date.now(); mc.tinh.set('/connector/nc-connector-0.2.4.ncgoi', goiThu('0.2.4')); mc.tinh.set('/connector/cap-nhat.json', JSON.stringify({ ban: '0.2.4' })); await doi('tự lên 0.2.4', () => docJson(p.ketQua)?.ban === '0.2.4' && docJson(p.ketQua).ketQua === 'DA_CAP_NHAT', 60); kq.tuCapNhatMs = Date.now() - t; ghi('tự lên 0.2.4 sau', kq.tuCapNhatMs, 'ms');
    // ---- cài đè: bộ cài cũ hơn thì từ chối và để yên; mới hơn thì lên bản, không phải ghép lại ----
    const giu = tt().may; t = Date.now(); const c1 = caiDat(null, sh); khang((await c1.het) === 1 && /BAN_CU/.test(c1.ra), c1.ra); await doi('vẫn chạy', () => sanSang(t));
    const moi = await dung(KIEU, { khoa, ra: join(T, 'ra-moi'), kho, thay: { 'connector/chay.mjs': doiBan('0.3.0') } }); t = Date.now(); const c2 = caiDat(null, moi); khang((await c2.het) === 0, c2.ra);
    await doi('chốt 0.3.0', () => tt().phienBan === '0.3.0' && tt().trangThai === 'SAN_SANG' && !docJson(p.hienTai).thu && banChay() === '0.3.0'); khang(tt().may === giu, 'phải ghép lại'); kq.caiDeMs = Date.now() - t; ghi('cài đè lên 0.3.0', kq.caiDeMs, 'ms');
  } else khang(createPublicKey(readFileSync(p.khoaCong)).export({ type: 'spki', format: 'der' }).equals(createPublicKey(readFileSync(new URL('../khoa-cap-nhat.pub', import.meta.url))).export({ type: 'spki', format: 'der' })), 'bộ cài phát hành phải mang khoá công khai trong git');

  // ---- dừng rồi chạy bằng lệnh; đang dừng thì launchd gọi cũng không chạy ----
  khang((await nc('dung')).ma === 0 && !tienTrinh().length, 'dừng'); launchctl('kickstart', `${MIEN}/${NHAN}`); await cho(3000); khang(!tienTrinh().length, 'đang dừng mà tự chạy lại');
  t = Date.now(); khang((await nc('chay')).ma === 0, 'chạy'); await doi('chạy lại', () => sanSang(t), 40);
  await mc.ngungBom(); kq.dem = await mc.demHet(30); khang(!kq.dem.conCho && !kq.dem.matTin && !kq.dem.doiTin && !kq.dem.guiDoi && !kq.dem.baoSai, JSON.stringify(kq.dem)); ghi('đếm', JSON.stringify(kq.dem));
  await doi('trạng thái ghi 0 tin chờ', () => tt().suKienCho === 0 && tt().viecChuaBao === 0, 30); t = Date.now(); const g = await nc('go'); khang(g.ma === 0, g.ra); kq.goMs = Date.now() - t;
} catch (e) { hong = e; kq.loi = e.message; if (existsSync(p.nhatKy)) console.log(readFileSync(p.nhatKy, 'utf8').split('\n').slice(-25).join('\n')); } finally {
  await cho(500);
  kq.sauGo = { thuMuc: existsSync(GOC), tuChay: coDangKy(TEN), launchd: launchctl('print', `${MIEN}/${NHAN}`).ma === 0, keychain: coKhoa('KEYCHAIN', p, TEN), tienTrinh: tienTrinh().length, tamBoCai: canhTam().filter((x) => !tamTruoc.has(x)).length };
  goDangKy(TEN); if (existsSync(p.duLieu)) writeFileSync(p.tamDung, '1'); for (let i = 0; i < 20 && tienTrinh().length; i++) { for (const x of tienTrinh()) giet(x.id); await cho(300); } xoaKhoa('KEYCHAIN', p, TEN);
  await mc.dong(); rmSync(T, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
console.log(JSON.stringify(kq, null, 1)); const sot = Object.values(kq.sauGo).some(Boolean); console.log(hong ? `HỎNG: ${hong.message}` : sot ? 'SAI: còn sót sau khi gỡ' : 'TẤT CẢ ĐẠT'); if (hong || sot) process.exitCode = 1;
