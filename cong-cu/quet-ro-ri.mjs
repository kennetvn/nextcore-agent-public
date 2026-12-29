#!/usr/bin/env node
// Quét khoá, mật khẩu, địa chỉ máy, email và đường dẫn cá nhân trong mã. Không gọi mạng, không in nguyên giá trị tìm được.
//   node cong-cu/quet-ro-ri.mjs [thư mục = .]      mã thoát 1 khi có kết quả
// Dòng cố ý chứa giá trị giống khoá (dữ liệu thử) thì thêm «quet-ro-ri: bo-qua» vào cuối dòng.
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { join, posix, resolve } from 'node:path';

const MAU = [
  ['khoá riêng PEM', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g],
  ['token GitHub', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g],
  ['khoá AWS', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['khoá Google', /\bAIza[\w-]{35}/g],
  ['khoá mô hình', /\bsk-(?:ant-|proj-|or-)?[A-Za-z0-9_-]{20,}/g],
  ['khoá thanh toán', /\b[srp]k_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ['token Slack', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['token npm', /\bnpm_[A-Za-z0-9]{30,}/g],
  ['token Telegram', /\b\d{8,10}:AA[\w-]{30,}/g],
  ['JWT', /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g],
  ['chuỗi kết nối có mật khẩu', /\b[a-z][a-z0-9+]{2,15}:\/\/[^\s:/@'"`<>{}$]+:[^\s@'"`<>{}$]+@/gi],
  ['mật khẩu viết thẳng', /\b(?:password|passwd|pwd|secret|api_?key|access_?token|mat_?khau)["']?\s*[:=]\s*["'][^"'\s${}]{8,}["']/gi],
  ['đường dẫn cá nhân', /(?:\b[A-Za-z]:[\\/]{1,2}Users[\\/]{1,2}|\/home\/|\/Users\/)(?!(?:a b|x|ten|user|you)\b)[\w.-]+/g],
];
const EMAIL = /[\w.+-]+@((?:[\w-]+\.)+[a-z]{2,})/gi;
const IP = /(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])/g;
const CHUOI = /["'`]([A-Za-z0-9+/_=-]{32,})["'`]/g;
const TEP_CHU = /\.(?:m?[jt]sx?|json|md|ya?ml|sh|cmd|cs|html|css|csv|txt|env|example|conf|sql|toml)$|(?:^|\/)(?:Dockerfile|LICENSE|NOTICE|nc-connector|\.[a-z]+(?:ignore|attributes))$/;
const BO_THU_MUC = new Set(['.git', 'node_modules']);

const mienThu = (m) => /(?:^|\.)(?:example|test|invalid|localhost)$|(?:^|\.)example\.(?:com|net|org)$/i.test(m);
/** Địa chỉ không chỉ ra máy nào: loopback, mạng riêng, dải dành cho tài liệu, dải đặc biệt. 100.64/10 bị báo vì mạng ảo nội bộ hay dùng dải này. */
const ipVoHai = (ip) => {
  const [a, b, c] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168)
    || (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
};
const doLon = (s) => { const d = new Map(); for (const c of s) d.set(c, (d.get(c) ?? 0) + 1); return -[...d.values()].reduce((t, n) => t + (n / s.length) * Math.log2(n / s.length), 0); };
const che = (s) => `«${s.slice(0, 6)}…» (${s.length} ký tự)`;

/** ds = [{ tep, chu }]. cam = [{ ten, mau: chữ | RegExp }] do nơi gọi thêm. Trả [{ tep, dong, luat, che }]. */
export function quet(ds, { cam = [] } = {}) {
  const ra = [];
  for (const { tep, chu } of ds) {
    for (const { ten, mau } of cam) if (mau instanceof RegExp ? new RegExp(mau.source, mau.flags.replace('g', '')).test(tep) : tep.toLowerCase().includes(mau.toLowerCase())) ra.push({ tep, dong: 0, luat: `${ten} trong tên tệp`, che: che(tep) });
    chu.split('\n').forEach((d, i) => {
      if (d.includes('quet-ro-ri: bo-qua')) return;
      if (/(?:^|\/)package-lock\.json$/.test(tep) && /^\s*"integrity": "sha512-[A-Za-z0-9+/]{86}==",?$/.test(d)) return; // mã băm của gói npm, không phải khoá
      const bao = (luat, s) => ra.push({ tep, dong: i + 1, luat, che: che(s) });
      for (const [ten, re] of MAU) for (const m of d.matchAll(re)) bao(ten, m[0]);
      for (const m of d.matchAll(EMAIL)) if (!mienThu(m[1])) bao('email', m[0]);
      for (const m of d.matchAll(IP)) if (isIPv4(m[1]) && !ipVoHai(m[1])) bao('địa chỉ IP công khai', m[1]);
      for (const m of d.matchAll(CHUOI)) if (/[a-z]/.test(m[1]) && /[A-Z]/.test(m[1]) && /\d/.test(m[1]) && doLon(m[1]) >= 4.2) bao('chuỗi ngẫu nhiên giống khoá', m[1]);
      for (const { ten, mau } of cam) {
        if (mau instanceof RegExp) { for (const m of d.matchAll(new RegExp(mau.source, `${mau.flags.replace('g', '')}g`))) bao(ten, m[0]); } else if (d.toLowerCase().includes(mau.toLowerCase())) bao(ten, mau);
      }
    });
  }
  return ra;
}

export function docCay(goc, tien = '') {
  return readdirSync(join(goc, tien), { withFileTypes: true }).flatMap((e) => {
    const f = posix.join(tien, e.name);
    if (e.isDirectory()) return BO_THU_MUC.has(e.name) ? [] : docCay(goc, f);
    return TEP_CHU.test(f) || /^\.env/.test(e.name) ? [{ tep: f, chu: readFileSync(join(goc, f), 'utf8') }] : [{ tep: f, chu: '' }];
  });
}

if (existsSync(process.argv[1] ?? '') && import.meta.filename === realpathSync(process.argv[1])) {
  const cay = docCay(resolve(process.argv[2] ?? '.')); const kq = quet(cay);
  for (const x of kq) console.error(`${x.tep}:${x.dong} ${x.luat} ${x.che}`);
  console.log(`Quét ${cay.length} tệp: ${kq.length} kết quả`);
  process.exitCode = kq.length ? 1 : 0;
}
