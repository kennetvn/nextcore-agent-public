#!/usr/bin/env node
// Dựng bộ cài và gói cập nhật. Không tải lên đâu.
//   node connector/bo-cai/dong-goi.mjs tao-khoa <tệp khoá riêng>       khoá ký gói cập nhật, giữ ngoài git
//   node connector/bo-cai/dong-goi.mjs <win | mac-arm64 | mac-x64 | goi>… --khoa <tệp khoá riêng> --ra <thư mục> [--kho <thư mục đệm Node>]
// win cần chạy trên Windows (csc của .NET Framework). Node chỉ tải từ nodejs.org, băm phải khớp cả SHASUMS256.txt lẫn node.json trong git.
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { dongGoi } from '../may-khach/goi.mjs';

const GOC = resolve(import.meta.dirname, '../..'); const NODE = JSON.parse(readFileSync(join(import.meta.dirname, 'node.json'), 'utf8'));
const TAR = process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
const docChu = (f) => readFileSync(f, 'utf8').replaceAll('\r\n', '\n');

/** Mọi tệp của một bản: { đường dẫn: nội dung }. thay = { đường dẫn: (chữ) => chữ }, chỉ để dựng gói thử. */
export function tepCuaBan(thay = {}) {
  const ds = ['api/lib/connector/giao-thuc.mjs', 'api/lib/connector/khach.mjs', 'connector/chay.mjs', ...['lib', 'may-khach'].flatMap((d) => readdirSync(join(GOC, 'connector', d)).map((f) => `connector/${d}/${f}`))];
  const tep = Object.fromEntries(ds.map((f) => [f, (thay[f] ?? ((x) => x))(docChu(join(GOC, f)))]));
  const ban = /PHIEN_BAN = '([\d.]+)'/.exec(tep['connector/chay.mjs'])[1];
  return { ban, tep: { ...tep, 'ban.json': JSON.stringify({ ban, nodeToiThieu: NODE.ban }) } };
}
/** Tệp .cmd và nc-connector chỉ bộ cài thay, không nằm trong gói cập nhật. */
export function taoGoi(khoaRieng, thay) {
  const { ban, tep } = tepCuaBan(thay);
  return { ban, goi: dongGoi({ ban, nodeToiThieu: NODE.toiThieu, tep: Object.fromEntries(Object.entries(tep).filter(([f]) => /\.(mjs|json)$/.test(f))) }, khoaRieng) };
}
/** Bản phát hành phải ký bằng đúng khoá có nửa công khai trong git; khác khoá thì máy đã cài không nhận. */
export function kiemKhoaPhatHanh(khoa) {
  const cong = (k) => createPublicKey(k).export({ type: 'spki', format: 'der' }).toString('base64');
  if (cong(khoa) !== cong(readFileSync(join(import.meta.dirname, '../khoa-cap-nhat.pub')))) throw new Error('KHOA: khác connector/khoa-cap-nhat.pub. Dựng thử thì thêm --thu');
}
export function xepNguon(dich, khoaCong, thay) {
  const { ban, tep } = tepCuaBan(thay);
  for (const [f, nd] of Object.entries(tep)) { const d = join(dich, 'ban', f); mkdirSync(dirname(d), { recursive: true }); writeFileSync(d, f.endsWith('.cmd') ? nd.replaceAll('\n', '\r\n') : nd); }
  writeFileSync(join(dich, 'khoa-cap-nhat.pem'), createPublicKey(khoaCong).export({ type: 'spki', format: 'pem' }));
  return ban;
}

export async function layNode(kieu, kho) {
  const { tep, sha256 } = NODE.tep[kieu]; const f = join(kho, `v${NODE.ban}-${tep.replaceAll('/', '-')}`); const bam = (b) => createHash('sha256').update(b).digest('hex');
  if (existsSync(f) && bam(readFileSync(f)) === sha256) return f;
  const goc = `https://nodejs.org/dist/v${NODE.ban}/`; const tai = async (x) => { const r = await fetch(goc + x, { redirect: 'error' }); if (!r.ok) throw new Error(`TAI_NODE: ${x} trả ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
  const dong = (await tai('SHASUMS256.txt')).toString().split('\n').find((d) => d.endsWith(`  ${tep}`))?.split(' ')[0];
  if (dong !== sha256) throw new Error(`TAI_NODE: SHASUMS256.txt ghi ${dong ?? 'không có'} cho ${tep}, node.json ghi ${sha256}`);
  const b = await tai(tep); if (bam(b) !== sha256) throw new Error(`TAI_NODE: ${tep} sai băm`);
  mkdirSync(kho, { recursive: true }); writeFileSync(`${f}.tam`, b); renameSync(`${f}.tam`, f);
  return f;
}

async function dungWin({ ra, kho, khoa, thay }) {
  const T = mkdtempSync(join(tmpdir(), 'nc-dung-win-'));
  try {
    const ban = xepNguon(join(T, 'g'), khoa, thay); cpSync(await layNode('win-x64', kho), join(T, 'g', 'node.exe'));
    execFileSync(TAR, ['-a', '-c', '-f', join(T, 'goi.zip'), '-C', join(T, 'g'), '.'], { windowsHide: true });
    writeFileSync(join(T, 'a.manifest'), '<?xml version="1.0" encoding="UTF-8"?><assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo><application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware></windowsSettings></application></assembly>');
    writeFileSync(join(T, 'ban.cs'), `[assembly: System.Reflection.AssemblyTitle("NextCore Connector")][assembly: System.Reflection.AssemblyCompany("NextCore")][assembly: System.Reflection.AssemblyProduct("NextCore Connector")][assembly: System.Reflection.AssemblyVersion("${ban}.0")]`);
    const f = join(ra, `NextCore-Connector-${ban}-win-x64.exe`);
    execFileSync(join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['/nologo', '/target:exe', '/platform:x64', '/optimize+', '/codepage:65001', `/win32manifest:${join(T, 'a.manifest')}`, `/resource:${join(T, 'goi.zip')},goi.zip`, '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', `/out:${f}`, join(import.meta.dirname, 'CaiDat.cs'), join(T, 'ban.cs')], { windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] });
    return f;
  } finally { rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}

/** nodeThay = tệp node thay cho bản macOS, chỉ để thử vỏ bash trên máy không phải Mac. */
export async function dungMac({ kieu, ra, kho, khoa, thay, nodeThay }) {
  const T = mkdtempSync(join(tmpdir(), 'nc-dung-mac-'));
  try {
    const g = join(T, 'g'); const ban = xepNguon(g, khoa, thay);
    if (nodeThay) cpSync(nodeThay, join(g, 'node'));
    else { const goi = await layNode(`mac-${kieu}`, kho); const trong = NODE.tep[`mac-${kieu}`].tep.replace(/\.tar\.gz$/, ''); execFileSync(TAR, ['-xzf', goi, '-C', T, `${trong}/bin/node`], { windowsHide: true }); renameSync(join(T, trong, 'bin', 'node'), join(g, 'node')); }
    execFileSync(TAR, ['-czf', join(T, 'g.tgz'), '-C', g, '.'], { windowsHide: true, env: { ...process.env, COPYFILE_DISABLE: '1' } });
    let vo = docChu(join(import.meta.dirname, 'cai-mac.sh')).replaceAll('@KIEU@', kieu); vo = vo.replace('@DONG@', String(vo.split('\n').length));
    const f = join(ra, `NextCore-Connector-${ban}-mac-${kieu}.sh`); writeFileSync(f, Buffer.concat([Buffer.from(vo), readFileSync(join(T, 'g.tgz'))]));
    return f;
  } finally { rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}

export async function dung(viec, { khoa, ra, kho = join(tmpdir(), 'nc-connector-kho-node'), thay }) {
  mkdirSync(ra, { recursive: true });
  if (viec === 'goi') { const { ban, goi } = taoGoi(khoa, thay); const f = join(ra, `nc-connector-${ban}.ncgoi`); writeFileSync(f, goi); return f; }
  if (viec === 'win') return dungWin({ ra, kho, khoa, thay });
  if (/^mac-(arm64|x64)$/.test(viec)) return dungMac({ kieu: viec.slice(4), ra, kho, khoa, thay });
  throw new Error(`không biết «${viec}»`);
}

if (existsSync(process.argv[1] ?? '') && import.meta.filename === realpathSync(process.argv[1])) {
  const { positionals, values: v } = parseArgs({ allowPositionals: true, options: { khoa: { type: 'string' }, ra: { type: 'string' }, kho: { type: 'string' }, thu: { type: 'boolean' } } });
  if (positionals[0] === 'tao-khoa' && positionals[1]) {
    writeFileSync(positionals[1], generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 });
    console.log(`Đã tạo ${positionals[1]}. Mất tệp này thì máy đã cài không nhận bản mới được nữa; lộ thì người khác ký được bản giả.`);
  } else if (positionals.length && v.khoa && v.ra) {
    const khoa = createPrivateKey(readFileSync(v.khoa)).export({ type: 'pkcs8', format: 'pem' }); if (!v.thu) kiemKhoaPhatHanh(khoa);
    for (const x of positionals) { const f = await dung(x, { khoa, ra: resolve(v.ra), kho: v.kho && resolve(v.kho) }); console.log(`${(statSync(f).size / 1e6).toFixed(1)} MB  ${createHash('sha256').update(readFileSync(f)).digest('hex')}  ${f}`); }
  } else { console.error('Dùng: tao-khoa <tệp> | <win|mac-arm64|mac-x64|goi>… --khoa <tệp> --ra <thư mục> [--kho <thư mục>] [--thu]'); process.exitCode = 2; }
}
