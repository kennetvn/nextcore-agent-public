#!/usr/bin/env node
// Dựng gói bộ nối Zalo có chữ ký: npm ci ở thư mục này trước, rồi
//   node connector/bo-noi-zalo/dung.mjs --khoa <tệp khoá riêng> --ra <thư mục>      → <ra>/bo-noi-zalo.ncgoi
// Thư viện Zalo gộp vào một tệp nên máy khách không cần npm. Giấy phép của thư viện nằm trong khối chú thích đầu tệp.
import { createPrivateKey } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { NHAN_BO_NOI, dongGoi } from '../may-khach/goi.mjs';
import { CANH_BAO, NEN_TANG } from './zalo.mjs';
import { kiemKhoaPhatHanh } from '../bo-cai/dong-goi.mjs';

const DAY = import.meta.dirname; const docJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const DAU = "import { createRequire as __nc } from 'node:module'; const require = __nc(process.execPath);";

/** Mã một tệp, chỉ còn import node: (nạp được từ data: URL). */
export async function gopMa() {
  const { build } = await import('esbuild');
  const r = await build({ entryPoints: [join(DAY, 'vao.mjs')], bundle: true, format: 'esm', platform: 'node', target: 'node24', minify: true, keepNames: true, legalComments: 'inline', charset: 'utf8', write: false, metafile: true, banner: { js: DAU }, define: { 'process.env.WS_NO_BUFFER_UTIL': '"1"', 'process.env.WS_NO_UTF_8_VALIDATE': '"1"' }, logLevel: 'error' });
  const la = Object.values(r.metafile.outputs).flatMap((o) => o.imports).filter((i) => i.external && !/^node:/.test(i.path)).map((i) => i.path).filter((p) => !process.getBuiltinModule(p));
  if (la.length) throw new Error(`BO_NOI: còn phụ thuộc ngoài ${[...new Set(la)].join(', ')}`);
  const goi = [...new Set(Object.keys(r.metafile.inputs).map((f) => /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(f)?.[1]).filter(Boolean))].sort();
  const phep = goi.map((g) => { const p = docJson(join(DAY, 'node_modules', g, 'package.json')); if (!/^(MIT|ISC|0BSD|Apache-2.0|BSD-[23]-Clause|\(MIT OR .+\)|\(WTFPL OR MIT\)|\(MIT AND Zlib\))$/.test(p.license ?? '')) throw new Error(`BO_NOI: giấy phép của ${g} là ${p.license}`); return `${g} ${p.version} (${p.license})`; });
  return { ma: `/* Gồm: ${phep.join(', ')} */\n${r.outputFiles[0].text}`, goi: phep };
}

if (existsSync(process.argv[1] ?? '') && import.meta.filename === realpathSync(process.argv[1])) {
  const { values: v } = parseArgs({ options: { khoa: { type: 'string' }, ra: { type: 'string' }, thu: { type: 'boolean' } } });
  if (!v.khoa || !v.ra) { console.error('Dùng: --khoa <tệp khoá riêng> --ra <thư mục> [--thu]'); process.exit(2); }
  if (!v.thu) kiemKhoaPhatHanh(readFileSync(v.khoa));
  const { version: ban } = docJson(join(DAY, 'package.json')); const { ma, goi } = await gopMa(); const { toiThieu } = docJson(join(DAY, '../bo-cai/node.json'));
  const chu = dongGoi({ ban, nodeToiThieu: toiThieu, tep: { 'ban.json': JSON.stringify({ ban, ten: 'zalo', nenTang: NEN_TANG, canhBao: CANH_BAO }), 'bo-noi/zalo.mjs': ma } }, createPrivateKey(readFileSync(v.khoa)).export({ type: 'pkcs8', format: 'pem' }), NHAN_BO_NOI);
  mkdirSync(resolve(v.ra), { recursive: true }); const f = join(resolve(v.ra), 'bo-noi-zalo.ncgoi'); writeFileSync(f, chu);
  console.log(`bộ nối zalo ${ban} · ${(statSync(f).size / 1e6).toFixed(2)} MB · ${goi.length} thư viện: ${goi.join(', ')}\n${f}`);
}
