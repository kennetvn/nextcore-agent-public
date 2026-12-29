// Gói cập nhật: một tệp JSON { than, chuKy }. than là base64 của { ban, nodeToiThieu, tep: [{ duong, nd }] }, chuKy là Ed25519 trên «nhãn + than».
// Chữ ký được kiểm trước khi đọc nội dung; đường dẫn chỉ nhận tệp .mjs và ban.json nên không ghi ra ngoài thư mục bản mới.
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { benBi } from './chung.mjs';

const NHAN = 'nc-connector-goi-v1\n';
/** Nhãn ký riêng: gói bộ nối không dùng làm bản cập nhật của lõi được, và ngược lại. */
export const NHAN_BO_NOI = 'nc-connector-bo-noi-v1\n';
export const GOI_TOI_DA = 8 * 1024 * 1024;
export const RE_BAN = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/;
const RE_DUONG = /^(?:ban\.json|(?:[a-z0-9-]+\/)+[a-z0-9-]+\.mjs)$/;

export function soBan(a, b) {
  const [x, y] = [a, b].map((v) => { if (!RE_BAN.test(v ?? '')) throw new Error(`BAN: «${v}» không phải số bản`); return v.split('.').map(Number); });
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export function dongGoi({ ban, nodeToiThieu, tep }, khoaRieng, nhan = NHAN) {
  const than = Buffer.from(JSON.stringify({ ban, nodeToiThieu, tep: Object.entries(tep).map(([duong, nd]) => ({ duong, nd })) })).toString('base64');
  const goi = JSON.stringify({ than, chuKy: sign(null, Buffer.from(nhan + than), createPrivateKey(khoaRieng)).toString('base64') });
  moGoi(goi, createPublicKey(khoaRieng).export({ type: 'spki', format: 'pem' }), nhan);
  return goi;
}

/** Trả { ban, nodeToiThieu, tep } hoặc ném GOI_HONG / GOI_SAI_CHU_KY. */
export function moGoi(chu, khoaCong, nhan = NHAN) {
  let v; let g;
  if (chu.length > GOI_TOI_DA) throw new Error('GOI_HONG: quá lớn');
  try { v = JSON.parse(chu); } catch { throw new Error('GOI_HONG: không đọc được'); }
  if (typeof v?.than !== 'string' || typeof v.chuKy !== 'string') throw new Error('GOI_HONG: thiếu chữ ký');
  if (!verify(null, Buffer.from(nhan + v.than), createPublicKey(khoaCong), Buffer.from(v.chuKy, 'base64'))) throw new Error('GOI_SAI_CHU_KY: gói bị sửa hoặc không phải của NextCore');
  try { g = JSON.parse(Buffer.from(v.than, 'base64')); } catch { throw new Error('GOI_HONG: nội dung không đọc được'); }
  if (!RE_BAN.test(g.ban) || !RE_BAN.test(g.nodeToiThieu) || !Array.isArray(g.tep) || !g.tep.length) throw new Error('GOI_HONG: thiếu số bản');
  if (g.tep.some((t) => !RE_DUONG.test(t?.duong) || typeof t.nd !== 'string') || new Set(g.tep.map((t) => t.duong)).size !== g.tep.length) throw new Error('GOI_HONG: đường dẫn không hợp lệ');
  const co = g.tep.find((t) => t.duong === 'ban.json');
  if (!co || JSON.parse(co.nd).ban !== g.ban) throw new Error('GOI_HONG: ban.json không khớp số bản');
  return g;
}

/** Xả vào thư mục tạm rồi đổi tên: hỏng giữa chừng thì không có thư mục bản mới nửa vời. */
export function xaRa(goi, dich) {
  const tam = `${dich}.tam`;
  rmSync(tam, { recursive: true, force: true, maxRetries: 5 });
  for (const t of goi.tep) { const f = join(tam, t.duong); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t.nd, { flush: true }); }
  rmSync(dich, { recursive: true, force: true, maxRetries: 5 });
  benBi(() => renameSync(tam, dich));
}
