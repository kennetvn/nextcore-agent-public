// Bản cài trên máy người dùng: gói cập nhật ký số, giám sát thật (tiến trình thật, khoá trong tệp thay cho kho của hệ điều hành), mục tự chạy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as cho } from 'node:timers/promises';
import { taoGoi, tepCuaBan, xepNguon } from '../../connector/bo-cai/dong-goi.mjs';
import { docCauHinhCsdl, ghiCauHinhCsdl, kiemMaNick, xemCauHinhCsdl } from '../../connector/lib/csdl-cau-hinh.mjs';
import { CO_NODE, benBi, docJson, duong, ghiJson, ghiTep, giuKhoa } from '../../connector/may-khach/chung.mjs';
import { NHAN_BO_NOI, dongGoi, moGoi, soBan, xaRa } from '../../connector/may-khach/goi.mjs';
import { lenh } from '../../connector/may-khach/lenh.mjs';
import { plist, xmlTacVu } from '../../connector/may-khach/tu-chay.mjs';
import { moMayChuGia } from '../../connector/thu/may-chu-gia.mjs';

// Bản cài đóng kèm Node riêng: hai ca chạy giám sát thật cần đúng mức đó. CI chạy trên Node 24.
const NODE_CAN = docJson(new URL('../../connector/bo-cai/node.json', import.meta.url)).toiThieu;
const THIEU_NODE = soBan(process.versions.node, NODE_CAN) < 0 && `cần Node ${NODE_CAN} trở lên`;
const { privateKey, publicKey } = generateKeyPairSync('ed25519'); const KHOA = privateKey.export({ type: 'pkcs8', format: 'pem' }); const CONG = publicKey.export({ type: 'spki', format: 'pem' });
const goiThu = (ban, chay = (x) => x, tep = {}) => taoGoi(KHOA, { 'connector/chay.mjs': (s) => chay(s.replace(/PHIEN_BAN = '[\d.]+'/, `PHIEN_BAN = '${ban}'`)), ...tep }).goi;
const kyTay = (v) => { const than = Buffer.from(JSON.stringify(v)).toString('base64'); return JSON.stringify({ than, chuKy: sign(null, Buffer.from(`nc-connector-goi-v1\n${than}`), privateKey).toString('base64') }); };

test('gói: mở được gói đúng; sửa nội dung, sửa chữ ký, khoá khác, không phải gói đều bị từ chối', () => {
  const g = goiThu('0.3.0'); const m = moGoi(g, CONG); assert.equal(m.ban, '0.3.0'); assert.ok(m.tep.some((t) => t.duong === 'connector/chay.mjs')); assert.ok(!m.tep.some((t) => /cmd|\/nc-connector$/.test(t.duong)));
  const v = JSON.parse(g); const lat = (s, i) => `${s.slice(0, i)}${s[i] === 'A' ? 'B' : 'A'}${s.slice(i + 1)}`;
  for (const x of [{ ...v, than: lat(v.than, 500) }, { ...v, chuKy: lat(v.chuKy, 5) }, { ...v, chuKy: '' }]) assert.throws(() => moGoi(JSON.stringify(x), CONG), /GOI_SAI_CHU_KY/);
  assert.throws(() => moGoi(g, generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' })), /GOI_SAI_CHU_KY/);
  for (const x of ['', '{}', 'null', '<html>', JSON.stringify({ than: v.than })]) assert.throws(() => moGoi(x, CONG), /GOI_HONG/, x);
});

test('gói đã ký nhưng đường dẫn ra ngoài, trùng, hoặc số bản không khớp thì không nhận', () => {
  const nen = { ban: '1.0.0', nodeToiThieu: '24.0.0' }; const b = { duong: 'ban.json', nd: '{"ban":"1.0.0"}' };
  for (const d of ['../x.mjs', '/etc/x.mjs', 'a/../../x.mjs', 'C:/x.mjs', 'a\\x.mjs', 'x.mjs', 'a/x.exe', 'a/.x.mjs', 'a//x.mjs', 'cau-hinh.json']) assert.throws(() => moGoi(kyTay({ ...nen, tep: [b, { duong: d, nd: '' }] }), CONG), /đường dẫn/, d);
  assert.throws(() => moGoi(kyTay({ ...nen, tep: [b, b] }), CONG), /đường dẫn/); assert.throws(() => moGoi(kyTay({ ...nen, ban: '2.0.0', tep: [b] }), CONG), /không khớp/); assert.throws(() => moGoi(kyTay({ ...nen, ban: '1.0', tep: [b] }), CONG), /số bản/);
  assert.equal(moGoi(kyTay({ ...nen, tep: [b, { duong: 'a/x.mjs', nd: '' }] }), CONG).ban, '1.0.0');
  assert.ok(soBan('0.10.0', '0.9.9') > 0 && soBan('1.0.0', '1.0.0') === 0 && soBan('0.1.0', '0.1.1') < 0); for (const x of ['1', '01.0.0', '1.0.0-b', null]) assert.throws(() => soBan(x, '1.0.0'));
});

test('mã trên máy khách chỉ import node:, tệp cạnh nó và hai tệp giao thức; bản đóng gói chứa đủ mọi tệp được import', () => {
  const { tep } = tepCuaBan(); const ds = Object.keys(tep).filter((f) => f.endsWith('.mjs')); assert.ok(ds.includes('connector/may-khach/giam-sat.mjs'));
  for (const f of ds) for (const [, nguon] of tep[f].matchAll(/(?:from |import |import[(])'([^']+)'/g)) {
    if (nguon.startsWith('node:')) continue;
    const dich = new URL(nguon, `file:///${f}`).pathname.slice(1); assert.ok(ds.includes(dich), `${f} import ${nguon}`);
  }
});

test('số bản trong cai.sh khớp PHIEN_BAN, nếu không thì lệnh cài trên VPS tải image cũ', () => {
  const { ban } = tepCuaBan(); const chu = readFileSync(new URL('../../connector/cai.sh', import.meta.url), 'utf8'); assert.deepEqual([...new Set([...chu.matchAll(/nc-connector:(\d+\.\d+\.\d+)/g)].map((m) => m[1]))], [ban]);
});

test('cấu hình CSDL: nhập sai bị từ chối trước khi mở sổ; ghi xong đọc lại không lộ mật khẩu; đổi bảng thì gửi lại từ đầu', () => {
  for (const [tho, ma] of [['{', /CAU_HINH_SAI/], ['[]', /CAU_HINH_SAI/], ['{"loai":"mysql","sql":"x"}', /CHI_DOC_TU_CHOI/], ['{"loai":"oracle"}', /CAU_HINH_SAI/], ['{"loai":"mysql","host":"h"}', /CAU_HINH_SAI/]]) assert.throws(() => docCauHinhCsdl(tho), ma);
  for (const x of ['', 'ca_0', '12', undefined]) assert.throws(() => kiemMaNick(x), /MA_NICK/);
  let nho = { anhDaGui: { a: 1 } }; const so = { khoNick: () => ({ doc: () => nho, ghi: (v) => { nho = v; } }) }; const mk = randomBytes(9).toString('hex');
  const v = docCauHinhCsdl(`\ufeff${JSON.stringify({ loai: 'MySQL', host: 'h', user: 'nguoi_doc', password: mk, database: 'd', bang: 'b' })}`); assert.equal(v.loai, 'mysql');
  const r = JSON.stringify([ghiCauHinhCsdl(so, 'ca_1', v), xemCauHinhCsdl(so, 'ca_1')]); assert.ok(!r.includes(mk) && !r.includes('nguoi_doc')); assert.deepEqual(nho.anhDaGui, {});
  nho.anhDaGui = { a: 1 }; ghiCauHinhCsdl(so, 'ca_1', { ...v, password: 'khac' }); assert.deepEqual(nho.anhDaGui, { a: 1 }); ghiCauHinhCsdl(so, 'ca_1', { ...v, bang: 'c' }); assert.deepEqual(nho.anhDaGui, {});
});

test('mục tự chạy: đường dẫn có dấu, cách và ký tự đặc biệt được bọc đúng; tác vụ không đòi quyền cao, không giới hạn giờ chạy', () => {
  const x = xmlTacVu({ sid: 'S-1-5-21-1', lenh: 'C:\\Windows\\System32\\conhost.exe', thamSo: '--headless "C:\\Người & Tôi\\node.exe" "a<b"', thuMuc: 'C:\\Người & Tôi' });
  for (const s of ['&quot;C:\\Người &amp; Tôi\\node.exe&quot; &quot;a&lt;b&quot;', '<RunLevel>LeastPrivilege</RunLevel>', '<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>', '<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>', '<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>', '<LogonTrigger>']) assert.ok(x.includes(s), s);
  const m = plist({ nhan: 'nc-connector.x', thamSo: ['/Users/a b/Library/Application Support/X & Y/node', '--k'], thuMuc: '/Users/a b' });
  for (const s of ['<string>/Users/a b/Library/Application Support/X &amp; Y/node</string><string>--k</string>', '<key>RunAtLoad</key><true/>', '<key>SuccessfulExit</key><false/>', '<key>Umask</key><integer>63</integer>']) assert.ok(m.includes(s), s);
});

test('xả gói hỏng giữa chừng không để lại thư mục bản nửa vời; khoá giám sát chỉ một người giữ', () => {
  const T = mkdtempSync(join(tmpdir(), 'nc-goi-'));
  try {
    const dich = join(T, 'ban', '1.0.0'); assert.throws(() => xaRa({ tep: [{ duong: 'a/x.mjs', nd: '1' }, { duong: 'a/x.mjs/y.mjs', nd: '2' }] }, dich)); assert.ok(!existsSync(dich));
    xaRa({ tep: [{ duong: 'a/x.mjs', nd: '1' }] }, dich); assert.equal(readFileSync(join(dich, 'a/x.mjs'), 'utf8'), '1'); assert.deepEqual(readdirSync(join(T, 'ban')), ['1.0.0']);
    const nha = giuKhoa(join(T, 'k.db')); assert.equal(giuKhoa(join(T, 'k.db')), null); nha(); giuKhoa(join(T, 'k.db'))();
  } finally { rmSync(T, { recursive: true, force: true, maxRetries: 10 }); }
});

test('tệp bị chương trình khác giữ trong chớp mắt thì ghi lại; lỗi khác báo ngay, bị giữ mãi thì báo khi hết hạn', () => {
  const loi = (code) => Object.assign(new Error(code), { code }); let n;
  for (const ma of ['EPERM', 'EACCES', 'EBUSY']) { n = 0; assert.equal(benBi(() => { n += 1; if (n < 4) throw loi(ma); return 'xong'; }), 'xong'); assert.equal(n, 4); }
  n = 0; assert.throws(() => benBi(() => { n += 1; throw loi('ENOSPC'); }), /ENOSPC/); assert.equal(n, 1); assert.throws(() => benBi(() => { n += 1; throw loi('EPERM'); }, 100), /EPERM/); assert.ok(n > 2);
});

/** Dựng thư mục cài như bộ cài làm, ghép với máy chủ giả, trả các hàm điều khiển. */
async function dungMay(t) {
  const T = mkdtempSync(join(tmpdir(), 'nc-may-')); const goc = join(T, 'Có dấu và cách'); const p = duong(goc); const mc = await moMayChuGia(); const con = new Set();
  const mo = () => { const c = spawn(process.execPath, [...CO_NODE, p.khoiDong], { stdio: 'ignore', windowsHide: true }); con.add(c); c.het = new Promise((ok) => { c.on('exit', (ma, th) => { con.delete(c); ok(ma ?? th); }); }); return c; };
  t.after(async () => { if (existsSync(p.duLieu)) writeFileSync(p.tamDung, '1'); await Promise.all([...con].map((c) => Promise.race([c.het, cho(15_000).then(() => c.kill('SIGKILL'))]))); await mc.dong(); rmSync(T, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }); });
  const nguon = join(T, 'nguon'); const ban = xepNguon(nguon, KHOA); mkdirSync(p.duLieu, { recursive: true }); cpSync(join(nguon, 'ban'), p.ban(ban), { recursive: true });
  cpSync(join(nguon, 'khoa-cap-nhat.pem'), p.khoaCong); cpSync(join(nguon, 'ban/connector/may-khach/khoi-dong.mjs'), p.khoiDong); writeFileSync(p.khoa, randomBytes(48).toString('base64'));
  const bien = { NC_CHO_HTTP: '1', NC_BO_NOI_GIA: mc.urlNt }; ghiJson(p.cauHinh, { ten: 'thu', mayChu: mc.url, khoKhoa: 'TEP', bien }); ghiJson(p.hienTai, { ban, truoc: null, hong: {} });
  const g = spawn(process.execPath, [...CO_NODE, join(p.ban(ban), 'connector/chay.mjs'), 'ghep', await mc.taoMa(), '--ten', 'thu'], { env: { ...process.env, ...bien, NC_DU_LIEU: p.duLieu, NC_KHOA_TEP: '-', NC_MAY_CHU: mc.url }, windowsHide: true }); let ra = ''; for (const o of [g.stdout, g.stderr]) o.on('data', (d) => { ra += d; }); g.stdin.end(readFileSync(p.khoa));
  assert.equal(await new Promise((ok) => { g.on('exit', ok); }), 0, ra); await mc.batNick(); await mc.xacNhan(ra);
  const tt = () => docJson(p.trangThai); const doi = async (ten, fn, giay = 45) => { const h = Date.now() + giay * 1000; while (!(await fn())) { if (Date.now() > h) throw new Error(`quá hạn ${ten} lúc ${new Date().toISOString()}: ${JSON.stringify([docJson(p.ketQua), docJson(p.hienTai), existsSync(p.choCapNhat)])}\n${readFileSync(p.nhatKy, 'utf8').split('\n').filter((x) => !x.includes('"viec":"cc_')).slice(-10).join('\n')}`); await cho(50); } };
  const loi = () => Number([...readFileSync(p.nhatKy, 'utf8').matchAll(/"viec":"mo-loi".*?"tienTrinh":(\d+)/g)].at(-1)?.[1] ?? 0);
  const capNhat = async (goi) => { const luc = Date.now(); ghiTep(p.choCapNhat, goi); await doi('kết quả cập nhật', () => docJson(p.ketQua)?.luc >= luc, 90); return docJson(p.ketQua); };
  return { p, ban, mc, mo, tt, doi, loi, capNhat, san: (luc) => doi('nối', () => tt()?.trangThai === 'SAN_SANG' && tt().ghiLuc >= luc) };
}
const sach = (d) => assert.deepEqual([d.conCho, d.matTin, d.doiTin, d.guiDoi, d.baoSai], [0, 0, 0, 0, 0], JSON.stringify(d));

test('giám sát: giết lõi thì tự dậy, lên bản mới giữa lúc có hàng đợi, bản chết ngay thì lùi, gói giả bị từ chối; không mất, không đôi', { timeout: 420_000, skip: THIEU_NODE }, async (t) => {
  const m = await dungMay(t); const c = m.mo(); await m.san(0); m.mc.batBom({ nhip: 100 }); await m.doi('có tin', () => m.mc.nhan.length > 20, 90);
  let luc = Date.now(); const cu = m.loi(); process.kill(cu, 'SIGKILL'); await m.san(luc); assert.notEqual(m.loi(), cu);
  assert.equal((await m.capNhat(goiThu('0.3.0'))).ketQua, 'DA_CAP_NHAT'); assert.equal(m.tt().phienBan, '0.3.0'); assert.deepEqual(docJson(m.p.hienTai), { ban: '0.3.0', truoc: m.ban, hong: {} });
  const giu = openSync(m.p.ketQua, 'r'); setTimeout(() => closeSync(giu), 4000); // Windows: tệp kết quả bị chương trình khác giữ lâu hơn hạn thử lại
  const v = JSON.parse(goiThu('0.4.0')); v.than = `${v.than.slice(0, -8)}AAAAAAA=`; assert.match((await m.capNhat(JSON.stringify(v))).loi, /GOI_SAI_CHU_KY/); for (let i = 0; i < 5; i++) assert.match((await m.capNhat(goiThu(m.ban))).loi, /BAN_CU/);
  luc = Date.now(); const r = await m.capNhat(goiThu('0.4.0', (s) => s.replace('async function chay() {', "async function chay() { throw new Error('hong');"))); assert.deepEqual([r.ketQua, r.dangChay], ['DA_LUI', '0.3.0']); await m.san(luc); assert.equal(m.tt().phienBan, '0.3.0');
  assert.deepEqual([docJson(m.p.hienTai).hong, readdirSync(join(m.p.goc, 'ban'))], [{ '0.4.0': 1 }, ['0.3.0']]);
  const c2 = m.mo(); assert.equal(await c2.het, 0, 'giám sát thứ hai tự thôi'); await m.mc.ngungBom(); sach(await m.mc.demHet(40));
  writeFileSync(m.p.tamDung, '1'); assert.equal(await c.het, 0); assert.equal(await m.mo().het, 0, 'đang dừng thì không tự chạy lại');
  const nk = readFileSync(m.p.nhatKy, 'utf8'); assert.doesNotMatch(nk, /tin \d+"|PRIVATE KEY/); assert.ok(!nk.includes(readFileSync(m.p.khoa, 'utf8')));
});

test('lệnh bo-noi trên bản cài đang chạy: bật và tắt đều làm lõi nạp lại, giám sát vẫn là tiến trình cũ; đang dừng thì chỉ lưu', { timeout: 120_000, skip: THIEU_NODE }, async (t) => {
  const m = await dungMay(t); const c = m.mo(); await m.san(0); const { goc } = m.p; const f = join(goc, 'zalo.ncgoi'); const nk = () => readFileSync(m.p.nhatKy, 'utf8').split('"viec":"bo-noi","ten":"zalo"').length - 1;
  writeFileSync(f, dongGoi({ ban: '1.0.0', nodeToiThieu: '22.0.0', tep: { 'ban.json': JSON.stringify({ ban: '1.0.0', ten: 'zalo', nenTang: 'ZALO_PERSONAL', canhBao: 'Có thể bị khoá' }), 'bo-noi/zalo.mjs': 'export const boNoi = () => ({});' } }, KHOA, NHAN_BO_NOI));
  const cu = m.loi(); assert.equal(await lenh(['bo-noi', 'them', f], { goc }), 0); assert.equal(m.loi(), cu, 'cài xong vẫn tắt nên lõi không phải nạp lại'); assert.equal(await lenh(['bo-noi', 'bat', 'zalo'], { goc }), 4); assert.equal(m.loi(), cu);
  assert.equal(await lenh(['bo-noi', 'bat', 'zalo', '--chap-nhan-rui-ro'], { goc }), 0); const moi = m.loi(); assert.notEqual(moi, cu); assert.equal(nk(), 1); assert.equal(c.exitCode, null);
  assert.equal(await lenh(['bo-noi', 'tat', 'zalo'], { goc }), 0); assert.notEqual(m.loi(), moi); assert.equal(nk(), 1); writeFileSync(m.p.tamDung, '1'); assert.equal(await c.het, 0); assert.equal(await lenh(['bo-noi', 'bat', 'zalo', '--chap-nhan-rui-ro'], { goc }), 0); assert.ok(!existsSync(m.p.napLai));
});

test('mất điện giữa lúc thử bản mới: lần mở sau thử tiếp, quá ba lần thì lùi; giám sát của bản mới hỏng thì dùng giám sát bản trước', { timeout: 180_000, skip: THIEU_NODE }, async (t) => {
  const m = await dungMay(t); const hong = goiThu('0.3.0', undefined, { 'connector/may-khach/giam-sat.mjs': () => "throw new Error('hong');" }); xaRa(moGoi(hong, CONG), m.p.ban('0.3.0'));
  ghiJson(m.p.hienTai, { ban: '0.3.0', truoc: m.ban, hong: {}, thu: 1 }); let luc = Date.now(); const c = m.mo(); await m.san(luc); assert.equal(m.tt().phienBan, '0.3.0'); await m.doi('chốt bản', () => !docJson(m.p.hienTai).thu);
  c.kill('SIGKILL'); await c.het; await m.doi('lõi dừng theo giám sát', () => { try { process.kill(m.loi(), 0); return false; } catch { return true; } });
  ghiJson(m.p.hienTai, { ban: '0.3.0', truoc: m.ban, hong: {}, thu: 3 }); luc = Date.now(); m.mo(); await m.san(luc); await m.doi('về bản cũ', () => m.tt().phienBan === m.ban); assert.deepEqual(docJson(m.p.hienTai), { ban: m.ban, truoc: null, hong: { '0.3.0': 3 } });
  assert.match((await m.capNhat(hong)).loi, /BAN_HONG/);
});
