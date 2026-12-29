// Lượt thử bộ cài Windows thật, với tên bản cài, thư mục và dữ liệu riêng; máy chủ và nền tảng giả ở cổng trống. Tự gỡ sạch kể cả khi hỏng giữa chừng.
//   node connector/thu/cai-windows.mjs <bộ cài .exe> <khoá riêng đã ký bộ cài đó> [--run] [--ngan]        --ngan = bỏ các bước cập nhật · --run = ép dùng khoá Run thay cho tác vụ hẹn giờ
// Không khởi động lại máy: «mở lại» là chạy đúng mục tự khởi động đã đăng ký.
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as cho } from 'node:timers/promises';
import { taoGoi, xepNguon } from '../bo-cai/dong-goi.mjs';
import { docJson, duong, goiHe, goiPs } from '../may-khach/chung.mjs';
import { coDangKy, goDangKy } from '../may-khach/tu-chay.mjs';
import { moMayChuGia } from './may-chu-gia.mjs';

const [exe, tepKhoa] = process.argv.slice(2); const RUN = process.argv.includes('--run'); const khoa = readFileSync(tepKhoa, 'utf8');
const TEN = `nc-thu-p6e-${randomBytes(3).toString('hex')}`; const T = mkdtempSync(join(tmpdir(), 'nc-p6e-')); const GOC = join(T, 'Thư mục có dấu', TEN); mkdirSync(join(T, 'Thư mục có dấu')); const p = duong(GOC);
const kq = { cach: RUN ? 'RUN' : 'TAC_VU' }; const ghi = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const doi = async (ten, fn, giay = 40) => { const t = Date.now(); while (Date.now() - t < giay * 1000) { const r = await fn(); if (r) return Date.now() - t; await cho(50); } throw new Error(`quá hạn: ${ten}`); };
const khang = (dk, chu) => { if (!dk) throw new Error(`SAI: ${chu}`); };
/** Tiến trình chạy từ thư mục cài thử. */
const tienTrinh = () => { const r = goiPs('$g=$env:NC_DUONG; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | ? { $_.ExecutablePath -and $_.CommandLine -like "*$g*" -and $_.Name -in "node.exe","conhost.exe" } | % { $w=(Get-Process -Id $_.ProcessId -ea 0).MainWindowHandle; @{ id=$_.ProcessId; cha=$_.ParentProcessId; ten=$_.Name; loi=($_.CommandLine -like "*chay.mjs*"); cuaSo=[int64]$w } })', { env: { NC_DUONG: TEN } }); return JSON.parse(r.ra || '[]'); };
/** Bất đồng bộ: máy chủ giả nằm cùng tiến trình này, chặn vòng lặp là máy chủ đứng theo. */
const cmd = (thamSo) => new Promise((ok) => { const c = spawn('cmd.exe', [thamSo], { windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 150_000 }); let ra = ''; for (const o of [c.stdout, c.stderr]) o.setEncoding('utf8').on('data', (d) => { ra += d; }); c.on('exit', (ma) => ok({ ma, ra: ra.trim() })); });
const nc = (...a) => cmd(`/d /s /c ""${p.lenh}" ${a.map((x) => `"${x}"`).join(' ')}"`);
const tt = () => docJson(p.trangThai); const banChay = () => docJson(p.hienTai)?.ban;
/** Bắt mọi cửa sổ thấy được mới hiện của node, conhost, powershell, cmd, schtasks trong suốt lượt thử. */
const canh = spawn(join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-Command', '$d=@{}; Get-Process node,conhost,powershell,cmd,schtasks,reg,icacls,WindowsTerminal,OpenConsole -ea 0 | ? { $_.MainWindowHandle -ne 0 } | % { $d["$($_.Id)"]=1 }; "san"; while($true){ Get-Process node,conhost,powershell,cmd,schtasks,reg,icacls,WindowsTerminal,OpenConsole -ea 0 | ? { $_.MainWindowHandle -ne 0 -and -not $d["$($_.Id)"] } | % { $d["$($_.Id)"]=1; "CUASO $($_.Id) $($_.Name) $($_.Path) $($_.MainWindowTitle)" }; Start-Sleep -Milliseconds 40 }'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
const cuaSo = []; canh.stdout.setEncoding('utf8'); await new Promise((ok) => { canh.stdout.on('data', (d) => { if (/san/.test(d)) ok(); cuaSo.push(...d.split('\n').filter((x) => x.startsWith('CUASO'))); }); });
const canhTam = () => readdirSync(tmpdir()).filter((x) => x.startsWith('nc-connector-cai-')); const tamTruoc = new Set(canhTam());

const mc = await moMayChuGia(); let hong = null;
const goiThu = (ban, them = {}) => taoGoi(khoa, { 'connector/chay.mjs': (s) => (them.chay ?? ((x) => x))(s.replace(/PHIEN_BAN = '[\d.]+'/, `PHIEN_BAN = '${ban}'`)), ...them.tep }).goi;
const luu = (ten, nd) => { const f = join(T, ten); writeFileSync(f, nd); return f; };
const caiDat = (ma, [f, ...truoc] = [exe]) => { const c = spawn(f, [...truoc, ...(ma ? ['--ma', ma] : []), '--ten-may', 'Máy thử', '--ten-cai', TEN, '--goc', GOC, '--may-chu', mc.url, '--khong-cho', ...(RUN ? ['--tu-chay', 'run'] : [])], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NC_CHO_HTTP: '1', NC_BO_NOI_GIA: mc.urlNt, NC_NHIP_CAP_NHAT_MS: '3000' } }); c.ra = ''; for (const o of [c.stdout, c.stderr]) o.setEncoding('utf8').on('data', (d) => { c.ra += d; }); c.het = new Promise((ok) => { c.on('exit', ok); }); return c; };
try {
  // ---- mã sai thì không để lại gì ----
  const sai = caiDat('000000'); khang((await sai.het) !== 0, 'mã sai mà cài xong'); khang(!existsSync(GOC) && !coDangKy(TEN), `mã sai còn sót: ${sai.ra}`); ghi('mã sai: đã tự dọn');

  // ---- cài và ghép ----
  const t0 = Date.now(); const c = caiDat(await mc.taoMa()); kq.toiMaMs = await doi('in vân tay', () => /Vân tay khoá: \S+/.test(c.ra) || (c.exitCode && khang(false, c.ra)), 90);
  await mc.batNick(); await mc.xacNhan(c.ra); await doi('đã nối', () => tt()?.trangThai === 'SAN_SANG', 60); kq.caiGhepNoiMs = Date.now() - t0;
  kq.maThoatBoCai = await c.het; kq.boCaiXongMs = Date.now() - t0; khang(kq.maThoatBoCai === 0, c.ra); khang(coDangKy(TEN) === kq.cach, 'mục tự chạy'); ghi('cài + ghép + nối', kq.caiGhepNoiMs, 'ms');
  kq.dungLuongMB = Math.round(Number(goiPs('(Get-ChildItem -LiteralPath $env:NC_DUONG -Recurse -File | Measure-Object Length -Sum).Sum', { env: { NC_DUONG: GOC } }).ra) / 1e6);
  mc.batBom({ nhip: 150 }); await doi('có tin vào', () => mc.nhan.length > 20, 90);
  const quyen = goiHe('icacls.exe', [p.duLieu]).ra; kq.quyenDuLieu = [...quyen.matchAll(/([^\s\\]+\\[^\\:\n]+|S-1-[\d-]+):((?:\([A-Z]+\))+)/g)].map((m) => `${m[1].trim().includes(process.env.USERNAME) ? '<chủ máy>' : m[1].trim()} ${m[2]}`); khang(kq.quyenDuLieu.length === 1 && kq.quyenDuLieu[0].startsWith('<chủ máy>'), `quyền: ${quyen}`);
  khang(!/PRIVATE KEY|tin \d/.test(['connector.db', 'connector.db-wal', 'nhat-ky.log', 'khoa'].map((f) => (existsSync(join(p.duLieu, f)) ? readFileSync(join(p.duLieu, f), 'latin1') : '')).join('')), 'lộ nội dung trên đĩa');

  // ---- giết lõi ----
  const pid = (loi) => tienTrinh().find((x) => x.ten === 'node.exe' && x.loi === loi)?.id; const loi1 = pid(true); process.kill(loi1, 'SIGKILL'); let t = Date.now(); let n = mc.nhan.length;
  await doi('lõi dậy', () => mc.nhan.length > n + 10 && tt().ghiLuc > t, 60); kq.gietLoiDayMs = Date.now() - t; khang(pid(true) !== loi1, 'lõi mới'); ghi('giết lõi, dậy sau', kq.gietLoiDayMs, 'ms');
  // ---- giết giám sát: lõi cũng dừng êm; tác vụ hẹn giờ mở lại, khoá Run thì chờ lần đăng nhập ----
  const gs = pid(false); process.kill(gs, 'SIGKILL'); t = Date.now(); await doi('lõi dừng theo', () => !tienTrinh().some((x) => x.ten === 'node.exe' && x.id !== gs && x.loi) || Date.now() - t > 1500, 30);
  if (!RUN) { await doi('giám sát dậy', () => { const x = pid(false); return x && x !== gs; }, 100); await doi('nối lại', () => tt().ghiLuc > t && tt().trangThai === 'SAN_SANG', 40); kq.gietGiamSatDayMs = Date.now() - t; ghi('giết giám sát, dậy sau', kq.gietGiamSatDayMs, 'ms'); }
  // ---- giả khởi động lại: đóng hết, rồi chạy đúng mục đã đăng ký ----
  await doi('đóng hết', () => { for (const x of tienTrinh().filter((y) => y.ten === 'node.exe')) try { process.kill(x.id, 'SIGKILL'); } catch { /* đã chết */ } return !tienTrinh().some((y) => y.ten === 'node.exe'); }, 20); t = Date.now();
  if (RUN) { const lenh = /REG_SZ\s+(.+)/.exec(goiHe('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', TEN]).ra); khang(lenh, 'đọc khoá Run'); khang(goiHe('WindowsPowerShell\\v1.0\\powershell.exe', ['-NoProfile', '-Command', `([wmiclass]'Win32_Process').Create((Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run').'${TEN}').ReturnValue`]).ra.trim() === '0', 'chạy khoá Run'); } else khang(goiHe('schtasks.exe', ['/run', '/tn', TEN]).ma === 0, 'chạy tác vụ');
  await doi('chạy lại sau khởi động', () => tt().ghiLuc > t && tt().trangThai === 'SAN_SANG', 60); kq.moLaiMs = Date.now() - t; ghi('mở lại từ mục tự chạy', kq.moLaiMs, 'ms');
  const ds = tienTrinh(); kq.tienTrinh = ds.map((x) => x.ten).sort(); khang(ds.every((x) => x.cuaSo === 0), 'có cửa sổ');
  const xem = await nc('trang-thai'); khang(xem.ma === 0, xem.ra); kq.trangThai = xem.ra.split('\n').map((x) => x.trim());

  if (!process.argv.includes('--ngan')) {
  // ---- mô hình tự chạy và CSDL: lưu xong là lõi đang chạy với cấu hình mới; mật khẩu không hiện ở đâu ----
  { const nk = () => readFileSync(p.nhatKy, 'utf8'); const dem = () => nk().split('"viec":"llm-bat"').length - 1; const d0 = dem(); const mk = randomBytes(12).toString('hex');
    t = Date.now(); let x = await nc('llm', 'dat', '--dia-chi', 'http://127.0.0.1:9/v1', '--mo-hinh', 'thu'); khang(x.ma === 0 && dem() === d0 + 1, `llm dat: ${x.ra}`); kq.llmDatMs = Date.now() - t; await doi('nối lại', () => tt().ghiLuc > t && tt().trangThai === 'SAN_SANG');
    x = await nc('llm', 'xoa'); khang(x.ma === 0 && dem() === d0 + 1 && /Chưa khai báo/.test((await nc('llm', 'xem')).ra), `llm xoa: ${x.ra}`);
    t = Date.now(); x = await nc('csdl', 'dat', 'ca_1', '--tep', luu('csdl.json', JSON.stringify({ loai: 'mysql', host: '127.0.0.1', user: 'chi_doc', password: mk, database: 'kho_hang' }))); khang(x.ma === 0, `csdl dat: ${x.ra}`); kq.csdlDatMs = Date.now() - t; await doi('nối lại', () => tt().ghiLuc > t && tt().trangThai === 'SAN_SANG');
    const y = await nc('csdl', 'xem', 'ca_1'); khang(y.ma === 0 && y.ra.includes('"database":"kho_hang"') && y.ra.includes('"coMatKhau":true'), `csdl xem: ${y.ra}`); khang(![x.ra, y.ra, nk(), readFileSync(p.cauHinh, 'utf8')].some((s) => s.includes(mk)), 'lộ mật khẩu CSDL');
    const s = await nc('csdl', 'dat', 'ca_1', '--tep', luu('sai.json', '{')); khang(s.ma === 1 && pid(true), `cấu hình sai: ${s.ra}`); ghi('llm dat', kq.llmDatMs, 'ms, csdl dat', kq.csdlDatMs, 'ms'); }
  // ---- gói bị từ chối: sửa một byte, khoá khác, bản cũ ----
  const tot = goiThu('0.2.1'); const kSua = JSON.parse(tot); kSua.than = `${kSua.than.slice(0, 200)}${kSua.than[200] === 'A' ? 'B' : 'A'}${kSua.than.slice(201)}`; const banTruoc = banChay();
  const khac = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }); const la = taoGoi(khac, { 'connector/chay.mjs': (s) => s.replace(/PHIEN_BAN = '[\d.]+'/, "PHIEN_BAN = '9.9.9'") }).goi;
  kq.tuChoi = {}; for (const [ten, nd] of Object.entries({ 'sửa một byte': JSON.stringify(kSua), 'khoá khác': la, 'bản cũ': goiThu('0.0.9') })) {
    const r = await nc('cap-nhat', luu('goi.ncgoi', nd)); khang(r.ma === 1, `${ten}: ${r.ra}`); writeFileSync(p.choCapNhat, nd); const luc = Date.now(); await doi('giám sát từ chối', () => docJson(p.ketQua)?.luc >= luc, 20); // đặt thẳng vào hộp chờ: giám sát tự kiểm, không tin lệnh
    kq.tuChoi[ten] = `${docJson(p.ketQua).ketQua} ${docJson(p.ketQua).loi.split(':')[0]}`; khang(docJson(p.ketQua).ketQua === 'TU_CHOI' && banChay() === banTruoc, ten);
  } ghi('từ chối', JSON.stringify(kq.tuChoi));

  // ---- cập nhật giữa lúc có hàng đợi ----
  t = Date.now(); kq.hangDoiLucThay = tt().suKienCho + tt().viecCho; const r1 = await nc('cap-nhat', luu('goi.ncgoi', tot)); khang(r1.ma === 0 && banChay() === '0.2.1' && tt().phienBan === '0.2.1', r1.ra); kq.capNhatMs = Date.now() - t; ghi('lên 0.2.1 sau', kq.capNhatMs, 'ms');
  // ---- bản hỏng: chết ngay; chạy mà không nối được ----
  t = Date.now(); const r2 = await nc('cap-nhat', luu('goi.ncgoi', goiThu('0.2.2', { chay: (s) => s.replace('async function chay() {', "async function chay() { throw new Error('hong');") }))); khang(r2.ma === 1 && banChay() === '0.2.1', r2.ra); await doi('chạy lại 0.2.1', () => tt().phienBan === '0.2.1' && tt().trangThai === 'SAN_SANG' && tt().ghiLuc > t, 40); kq.luiBanChetMs = Date.now() - t; ghi('bản chết ngay, lùi sau', kq.luiBanChetMs, 'ms');
  t = Date.now(); const r3 = await nc('cap-nhat', luu('goi.ncgoi', goiThu('0.2.3', { tep: { 'connector/lib/mang.mjs': (s) => s.replace('const r = await fetch(', "throw new Error('hong'); const r = await fetch(") } }))); khang(r3.ma === 1 && banChay() === '0.2.1', r3.ra); await doi('nối lại 0.2.1', () => tt().phienBan === '0.2.1' && tt().trangThai === 'SAN_SANG' && tt().ghiLuc > t, 40); kq.luiBanKhongNoiMs = Date.now() - t; ghi('bản không nối được, lùi sau', kq.luiBanKhongNoiMs, 'ms');
  // ---- tự cập nhật từ máy chủ ----
  t = Date.now(); mc.tinh.set('/connector/nc-connector-0.2.4.ncgoi', goiThu('0.2.4')); mc.tinh.set('/connector/cap-nhat.json', JSON.stringify({ ban: '0.2.4' })); await doi('tự lên 0.2.4', () => docJson(p.ketQua)?.ban === '0.2.4' && docJson(p.ketQua).ketQua === 'DA_CAP_NHAT', 60); kq.tuCapNhatMs = Date.now() - t; ghi('tự lên 0.2.4 sau', kq.tuCapNhatMs, 'ms'); kq.banConTrenDia = readdirSync(join(GOC, 'ban')).sort();
  }
  // ---- cài đè: bộ cài cũ hơn thì từ chối và để yên; bộ cài mới hơn thì lên bản, không phải ghép lại ----
  const giu = tt().may; if (banChay() !== '0.2.0') { t = Date.now(); const c1 = caiDat(null); khang((await c1.het) === 1 && /BAN_CU/.test(c1.ra), c1.ra); await doi('vẫn chạy', () => tt().ghiLuc > t && tt().trangThai === 'SAN_SANG'); }
  const nguon = join(T, 'nguồn mới'); xepNguon(nguon, khoa, { 'connector/chay.mjs': (s) => s.replace(/PHIEN_BAN = '[\d.]+'/, "PHIEN_BAN = '0.3.0'") }); cpSync(p.node, join(nguon, 'node.exe')); t = Date.now();
  const c2 = caiDat(null, [join(nguon, 'node.exe'), join(nguon, 'ban', 'connector', 'may-khach', 'lenh.mjs'), 'cai']); khang((await c2.het) === 0, c2.ra); await doi('chốt 0.3.0', () => tt().phienBan === '0.3.0' && tt().trangThai === 'SAN_SANG' && !docJson(p.hienTai).thu && banChay() === '0.3.0'); khang(tt().may === giu, 'phải ghép lại'); kq.caiDeMs = Date.now() - t; ghi('cài đè lên 0.3.0', kq.caiDeMs, 'ms');
  // ---- dừng rồi chạy bằng lệnh ----
  khang((await nc('dung')).ma === 0 && !tienTrinh().some((x) => x.ten === 'node.exe'), 'dừng'); khang(goiHe('schtasks.exe', ['/run', '/tn', TEN]).ma === 0 || RUN, 'chạy tác vụ khi đang dừng'); await cho(2500); khang(!tienTrinh().some((x) => x.ten === 'node.exe'), 'đang dừng mà tự chạy lại');
  t = Date.now(); khang((await nc('chay')).ma === 0, 'chạy'); await doi('chạy lại', () => tt().ghiLuc > t && tt().trangThai === 'SAN_SANG', 40);

  await mc.ngungBom(); kq.dem = await mc.demHet(30); khang(!kq.dem.conCho && !kq.dem.matTin && !kq.dem.doiTin && !kq.dem.guiDoi && !kq.dem.baoSai, JSON.stringify(kq.dem)); ghi('đếm', JSON.stringify(kq.dem));
  // ---- gỡ ----
  await doi('trạng thái ghi 0 tin chờ', () => tt().suKienCho === 0 && tt().viecChuaBao === 0, 30); const m = /^"([^"]+)"\s+(.+)$/.exec(goiPs('[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-ItemProperty "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\$env:NC_DUONG").UninstallString', { env: { NC_DUONG: TEN } }).ra.trim());
  t = Date.now(); kq.go = (await cmd(m[2].trim())).ra;
  kq.goMs = Date.now() - t;
} catch (e) { hong = e; kq.loi = e.message; if (existsSync(p.nhatKy)) console.log(readFileSync(p.nhatKy, 'utf8').split('\n').slice(-25).join('\n')); } finally {
  await cho(300);
  kq.sauGo = { thuMuc: existsSync(GOC), tuChay: coDangKy(TEN), goCai: goiHe('reg.exe', ['query', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${TEN}`]).ma === 0, tienTrinh: tienTrinh().length, tamBoCai: canhTam().filter((x) => !tamTruoc.has(x)).length };
  canh.kill(); kq.cuaSoHienRa = cuaSo.map((x) => x.trim()).filter((x) => x.includes(TEN) || /conhost|schtasks|reg|icacls/i.test(x.split(' ')[2] ?? ''));
  try { goDangKy(TEN); } catch (e) { console.log(e.message); }
  if (existsSync(p.duLieu)) writeFileSync(p.tamDung, '1'); for (let i = 0; i < 20; i++) { const x = tienTrinh().filter((y) => y.ten === 'node.exe'); if (!x.length) break; for (const y of x) try { process.kill(y.id, 'SIGKILL'); } catch { /* đã chết */ } await cho(300); }
  await mc.dong(); rmSync(T, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
console.log(JSON.stringify(kq, null, 1)); if (!hong && (Object.values(kq.sauGo).some(Boolean) || kq.cuaSoHienRa.length)) { console.log('SAI: còn sót hoặc có cửa sổ'); process.exitCode = 1; }
if (hong) process.exitCode = 1;
