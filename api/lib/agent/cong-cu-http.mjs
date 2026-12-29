// Công cụ HTTP của doanh nghiệp cho Agent: kiểm khai báo, dựng địa chỉ, gọi ra ngoài an toàn. Không chạm CSDL.
//   · Địa chỉ do doanh nghiệp khai; mô hình chỉ điền giá trị tham số, không đổi được tên miền hay đường dẫn.
//   · Mỗi bước chuyển hướng kiểm lại địa chỉ và phân giải lại DNS; khoá chỉ đi tới đúng tên miền đã khai.
//   · Phản hồi là dữ liệu: che khoá, bỏ link và tên miền khác miền đã khai, bỏ số điện thoại (trừ khi chủ cho phép), cắt ngắn, rồi mới tới mô hình.
//   · Mặc định coi là trả dữ liệu cá nhân: phải có tham số xác minh do khách tự gõ, và trần số giá trị khác nhau (do nơi gọi giữ).
//     Lớp này không biết đơn là của ai: hệ thống của doanh nghiệp phải trả rỗng khi giá trị tra và giá trị xác minh không cùng một khách.
//   · Chỉ GET: lệnh ghi cần luật cho phép, bộ luật chưa có hành động đó.
import { readFileSync } from 'node:fs';
import https from 'node:https';
import { networkInterfaces } from 'node:os';
import zlib from 'node:zlib';
import { traDns } from '../tra-dns.mjs';
import { kiemUrl, lookupCongKhai } from '../tri-thuc-trich.mjs';
import { docSoTien } from './chan-bia.mjs';
import { chuSo, lamSach, laSoDt, LINK, SO_DT } from './rao-noi-dung.mjs';

export const TRAN_BYTE = 64 * 1024;
export const HAN_MS = 8_000;
export const TRAN_CONG_CU = 10;
export const TRAN_GOI_MOI_LUOT = 3;
const TRAN_CHU = 6_000;
const TRAN_CHUYEN = 3;
const TEN_DANH_RIENG = new Set(['tra_tri_thuc', 'tra_san_pham', 'tao_lead', 'chuyen_nhan_vien', 'dat_lich']);
const KIEU = new Set(['chuoi', 'so', 'dung_sai']);
const HEADER_CAM = /^(host|connection|content-.*|transfer-encoding|upgrade|te|trailer|expect|cookie|proxy-.*|x-forwarded-.*|forwarded|x-real-ip)$/i;
const TU_KHOA = /^(?:key|apikey|token|secret|sig|signature|auth|authorization|password|passwd|pwd|bearer|jwt|hmac|credentials?)$/;
/** Tên truy vấn trông như chỗ đặt khoá: key, api_key, accessToken, client-secret, sig. «keyword», «monkey» thì không. */
const laTenKhoa = (ten) => ten.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).some((x) => TU_KHOA.test(x) || /^(?:api|access|auth|secret|private|client|app|user|session|refresh)(?:key|token|secret)$/.test(x));
const CHO = /\{([a-z][a-z0-9_]{0,30})\}/g;
const chu = (v, min, max) => { const s = typeof v === 'string' ? v.trim() : ''; return s.length >= min && s.length <= max ? s : null; };
const sai = (loi) => ({ ok: false, loi });

/** https, tên miền công khai, cổng 443, không {tham số} ở tên miền. */
export function kiemDiaChi(raw) {
  const s = chu(raw, 10, 500);
  if (!s) return sai('Địa chỉ dài 10 đến 500 ký tự');
  const k = kiemUrl(s.replace(CHO, 'x'));
  if (!k.ok) return sai(k.lyDo);
  if (k.url.port) return sai('Chỉ nhận cổng 443');
  if (/[{}]/.test(/^https:\/\/([^/?#]*)/i.exec(s)?.[1] ?? '{')) return sai('Tên miền không được chứa tham số');
  if (k.url.hash) return sai('Địa chỉ không được chứa dấu #');
  const tenKhoa = [...k.url.searchParams.keys()].find(laTenKhoa);
  if (tenKhoa) return sai(`Không đặt khoá trong địa chỉ («${tenKhoa.slice(0, 40)}»): nhân viên đọc được địa chỉ. Chọn kieuKhoa QUERY rồi nhập khoá vào ô khoá`);
  return { ok: true, diaChi: s, mien: k.url.hostname };
}

/** Kiểm một khai báo. khoa vắng ⇒ giữ khoá cũ (nơi gọi quyết). Trả { ok, cc } hoặc { ok:false, loi }. */
export function kiemCongCu(b) {
  const ten = typeof b.ten === 'string' && /^[a-z][a-z0-9_]{2,39}$/.test(b.ten) ? b.ten : null;
  if (!ten) return sai('Tên gồm 3 đến 40 ký tự a-z, 0-9, dấu gạch dưới, mở đầu bằng chữ');
  if (TEN_DANH_RIENG.has(ten)) return sai('Tên này đã dùng cho công cụ có sẵn');
  const moTa = chu(b.moTa, 10, 300); if (!moTa) return sai('Mô tả dài 10 đến 300 ký tự');
  if ((b.phuongThuc ?? 'GET') !== 'GET' || b.choGhi) return sai('Mới nhận GET. Lệnh ghi cần luật cho phép, bộ luật chưa có hành động này');
  const d = kiemDiaChi(b.diaChi); if (!d.ok) return d;
  if (b.thamSo != null && !Array.isArray(b.thamSo)) return sai('thamSo phải là danh sách');
  const thamSo = []; const da = new Set();
  for (const t of b.thamSo ?? []) {
    const tt = typeof t?.ten === 'string' && /^[a-z][a-z0-9_]{0,30}$/.test(t.ten) ? t.ten : null; const mt = chu(t?.moTa, 3, 200);
    if (!tt || da.has(tt) || !mt || !KIEU.has(t.kieu ?? 'chuoi')) return sai(`Tham số «${String(t?.ten ?? '').slice(0, 40)}» sai tên, trùng tên, thiếu mô tả hoặc sai kiểu (chuoi, so, dung_sai)`);
    da.add(tt); thamSo.push({ ten: tt, moTa: mt, kieu: t.kieu ?? 'chuoi', batBuoc: t.batBuoc === true });
  }
  if (thamSo.length > 8) return sai('Tối đa 8 tham số');
  const trongDuong = [...d.diaChi.matchAll(CHO)].map((m) => m[1]);
  for (const t of trongDuong) if (!thamSo.find((x) => x.ten === t && x.batBuoc)) return sai(`{${t}} trong địa chỉ phải có tham số cùng tên và bắt buộc`);
  if (/[{}]/.test(d.diaChi.replace(CHO, ''))) return sai('Địa chỉ có dấu ngoặc nhọn không đúng dạng {ten_tham_so}');
  for (const c of ['duLieuCaNhan', 'choSdt']) if (b[c] !== undefined && typeof b[c] !== 'boolean') return sai(`${c} phải là true hoặc false`);
  const caNhan = b.duLieuCaNhan !== false; const thamSoXacMinh = caNhan ? b.thamSoXacMinh ?? null : null;
  if (caNhan) {
    const xm = thamSo.find((t) => t.ten === thamSoXacMinh);
    if (!xm?.batBuoc || xm.kieu !== 'chuoi' || !thamSo.some((t) => t !== xm && t.batBuoc && t.kieu !== 'dung_sai')) return sai('Công cụ trả dữ liệu cá nhân cần hai tham số bắt buộc: giá trị để tra, và thamSoXacMinh kiểu chuoi mà chỉ chủ dữ liệu biết (ví dụ số điện thoại đặt hàng). Dữ liệu ai xem cũng được thì đặt duLieuCaNhan là false');
  }
  const kieuKhoa = b.kieuKhoa ?? 'KHONG';
  if (!['KHONG', 'BEARER', 'HEADER', 'QUERY'].includes(kieuKhoa)) return sai('kieuKhoa phải là KHONG, BEARER, HEADER hoặc QUERY');
  const tenKhoa = ['HEADER', 'QUERY'].includes(kieuKhoa) ? chu(b.tenKhoa, kieuKhoa === 'QUERY' ? 1 : 2, 64) : null;
  if (kieuKhoa === 'HEADER' && (!tenKhoa || !/^[A-Za-z0-9-]+$/.test(tenKhoa) || HEADER_CAM.test(tenKhoa))) return sai('Tên header không hợp lệ');
  if (kieuKhoa === 'QUERY' && (!tenKhoa || !/^[A-Za-z0-9_.-]+$/.test(tenKhoa) || [...da, ...new URL(d.diaChi.replace(CHO, 'x')).searchParams.keys()].some((x) => x.toLowerCase() === tenKhoa.toLowerCase()))) return sai('Tên truy vấn chứa khoá không hợp lệ hoặc trùng tên đã dùng trong địa chỉ, tham số');
  let khoa;
  if (b.khoa !== undefined && b.khoa !== null && b.khoa !== '') {
    if (kieuKhoa === 'KHONG') return sai('Có khoá thì chọn kieuKhoa BEARER, HEADER hoặc QUERY');
    khoa = typeof b.khoa === 'string' && /^[\x21-\x7e]{8,2000}$/.test(b.khoa) ? b.khoa : null;
    if (!khoa) return sai('Khoá dài 8 đến 2000 ký tự, không dấu cách, không dấu tiếng Việt');
  }
  if (b.bat !== undefined && typeof b.bat !== 'boolean') return sai('bat phải là true hoặc false');
  return { ok: true, cc: { ten, moTa, diaChi: d.diaChi, mien: d.mien, thamSo, kieuKhoa, tenKhoa, khoa, bat: b.bat === true, caNhan, thamSoXacMinh, choSdt: b.choSdt === true } };
}

/** Khai báo công cụ đưa cho mô hình. */
export const khaiChoMoHinh = (cc) => ({
  description: `${cc.moTa} (dữ liệu lấy từ hệ thống của doanh nghiệp)`,
  parameters: {
    type: 'object',
    properties: Object.fromEntries(cc.thamSo.map((t) => [t.ten, { type: { chuoi: 'string', so: 'number', dung_sai: 'boolean' }[t.kieu], description: cc.caNhan && t.ten === cc.thamSoXacMinh ? `${t.moTa} (để xác minh: đúng như khách tự gõ trong hội thoại, chưa có thì hỏi khách)` : t.moTa }])),
    required: cc.thamSo.filter((t) => t.batBuoc).map((t) => t.ten),
  },
});

/**
 * Khách đã tự gõ giá trị này trong hội thoại chưa. So theo từng tiếng, bỏ dấu cách và gạch: «0912 345 678» khớp «0912345678», +84 khớp 0.
 * Một mẩu của số dài hơn không tính: gõ 0912345678 không phải là đã gõ 5678.
 */
export function khachDaGo(khachNoi, v) {
  const tach = (s) => String(s ?? '').normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const can = tach(v).join(''); if (can.length < TOI_THIEU_XAC_MINH) return false;
  const ds = [can, ...(/^0\d{8,10}$/.test(can) ? [`84${can.slice(1)}`] : /^84\d{8,10}$/.test(can) ? [`0${can.slice(2)}`] : [])];
  return khachNoi.some((s) => {
    const t = tach(s);
    return t.some((_, i) => ds.some((c) => { let j = i; let vt = 0; while (j < t.length && vt < c.length && c.startsWith(t[j], vt)) vt += t[j++].length; return vt === c.length; }));
  });
}
const TOI_THIEU_XAC_MINH = 4;

/** Điền tham số vào địa chỉ. Tham số lạ bị bỏ; giá trị nằm ở đường dẫn không được có / \\ % hay là «..». */
export function dungDiaChi(cc, args) {
  const gt = {};
  for (const t of cc.thamSo) {
    const v = args?.[t.ten];
    if (v == null || v === '') { if (t.batBuoc) return sai(`Thiếu ${t.ten}`); continue; }
    if (t.kieu === 'so' ? !Number.isFinite(Number(v)) || typeof v === 'object' : t.kieu === 'dung_sai' ? typeof v !== 'boolean' : !['string', 'number'].includes(typeof v)) return sai(`${t.ten} sai kiểu`);
    const s = String(t.kieu === 'so' ? Number(v) : v).trim();
    if (!s || s.length > 200 || /[\u0000-\u001f\u007f]/.test(s)) return sai(`${t.ten} dài 1 đến 200 ký tự, một dòng`);
    gt[t.ten] = s;
  }
  const trongDuong = new Set([...cc.diaChi.matchAll(CHO)].map((m) => m[1])); const phanDuong = cc.diaChi.split('?')[0];
  // nhiều máy chủ giải mã %2F rồi mới tách đường dẫn; NFKC để dấu gạch chéo toàn góc không lọt
  for (const t of trongDuong) if (phanDuong.includes(`{${t}}`) && /[/\\%\u0080-\u009f\u2028\u2029]|^\.{1,2}(?:;|$)/.test(gt[t].normalize('NFKC'))) return sai(`${t} không được có dấu / \\ %`);
  let raw; try { raw = cc.diaChi.replace(CHO, (_, k) => encodeURIComponent(gt[k])); } catch { return sai('Tham số có ký tự không hợp lệ'); }
  const u = new URL(raw); const duong = /^https:\/\/[^/?#]*([^?#]*)/i.exec(raw)[1] || '/';
  const manh = duong.split('/').map((x) => { try { return decodeURIComponent(x); } catch { return '..'; } });
  if (manh.some((x) => x === '..' || x === '.') || u.pathname.split('/').length !== duong.split('/').length) return sai('Tham số làm đổi đường dẫn');
  for (const [k, v] of Object.entries(gt)) if (!trongDuong.has(k)) u.searchParams.set(k, v);
  return { ok: true, url: u.toString() };
}

/** Địa chỉ của chính máy này. Hộp cát systemd không mở AF_NETLINK thì networkInterfaces ném lỗi 97 ⇒ đọc từ /proc/net. Không đọc được cả hai ⇒ ném. */
export function diaChiMay(cucBo = networkInterfaces, doc = (t) => readFileSync(t, 'utf8')) {
  try { return new Set(Object.values(cucBo()).flat().map((x) => x.address.toLowerCase())); } catch { /* đọc /proc/net */ }
  const v4 = [...doc('/proc/net/fib_trie').matchAll(/\|-- (\S+)((?:\n\s+\/\d+ .*)+)/g)].filter((m) => m[2].includes('/32 host LOCAL')).map((m) => m[1]);
  if (!v4.length) throw new Error('Không đọc được địa chỉ của máy');
  let v6 = ''; try { v6 = doc('/proc/net/if_inet6'); } catch { /* máy tắt IPv6 */ }
  return new Set([...v4, ...[...v6.matchAll(/^([0-9a-f]{32}) /gm)].map((m) => new URL(`http://[${m[1].match(/.{4}/g).join(':')}]`).hostname.slice(1, -1))]);
}

/** Như lookupCongKhai, thêm: chặn chính máy này. Không biết địa chỉ của máy ⇒ không nối. */
export function lookupNgoai(host, opts, cb, dns = traDns, cucBo = networkInterfaces, doc = undefined) {
  let cuaMay; try { cuaMay = diaChiMay(cucBo, doc); } catch (e) { return void queueMicrotask(() => cb(e)); }
  lookupCongKhai(host, opts, cb, (h, o, xong) => dns(h, o, (err, ds) => {
    if (!err && ds.some((d) => cuaMay.has(d.address.toLowerCase()))) return xong(Object.assign(new Error('Địa chỉ nội bộ không được phép'), { code: 'EBLOCKED' }));
    return xong(err, ds);
  }));
}

function motBuoc(u, { headers, req, hanLuc, tranByte }) {
  return new Promise((resolve) => {
    let xong = false; let r = null;
    const ra = (v) => { if (xong) return; xong = true; clearTimeout(hen); resolve(v); r?.destroy(); };
    const hen = setTimeout(() => ra(sai('Quá thời gian chờ')), Math.max(1, hanLuc - Date.now()));
    r = req(u, { method: 'GET', agent: false, lookup: lookupNgoai, headers }, (res) => {
      const st = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(st) && res.headers.location) return ra({ chuyen: String(res.headers.location) });
      if (st < 200 || st >= 300) return ra({ ...sai(`Hệ thống của doanh nghiệp trả mã ${st}`), status: st });
      const loai = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!/^(application\/([\w.+-]+\+)?json|text\/plain)$/.test(loai)) return ra({ ...sai('Phản hồi không phải JSON hay chữ thường'), status: st });
      const nen = String(res.headers['content-encoding'] || '').toLowerCase();
      if (nen && !['gzip', 'deflate', 'identity'].includes(nen)) return ra({ ...sai('Kiểu nén không hỗ trợ'), status: st });
      const mo = nen === 'gzip' ? zlib.createGunzip() : nen === 'deflate' ? zlib.createInflate() : null;
      const dong = mo ? res.pipe(mo) : res; const cuc = []; let tong = 0;
      dong.on('data', (c) => { tong += c.length; if (tong > tranByte) { mo?.destroy(); ra({ ...sai('Phản hồi quá lớn'), status: st }); } else cuc.push(c); });
      dong.on('end', () => ra({ ok: true, status: st, json: loai !== 'text/plain', chu: Buffer.concat(cuc).toString('utf8') }));
      dong.on('error', () => ra({ ...sai('Phản hồi hỏng'), status: st }));
      res.on('aborted', () => ra({ ...sai('Kết nối bị cắt giữa chừng'), status: st }));
    });
    r.on('error', (e) => ra(sai(e.code === 'EBLOCKED' ? 'Địa chỉ nội bộ không được phép' : 'Không kết nối được hệ thống của doanh nghiệp')));
    r.end();
  });
}

const cheKhoa = (s, khoa) => (khoa ? [khoa, encodeURIComponent(khoa), new URLSearchParams({ k: khoa }).toString().slice(2), JSON.stringify(khoa).slice(1, -1), Buffer.from(khoa).toString('base64')].reduce((x, k) => x.split(k).join('***'), s) : s);
/** Link và tên miền trong phản hồi chỉ giữ khi cùng tên miền đã khai: phản hồi có thể chứa chữ do người lạ viết. LINK là mẫu rào câu trả lời đang dùng; hai mẫu kia bắt link có gạch chéo thoát và tên miền đuôi lạ có đường dẫn. */
const MAU_LINK = [/https?:\\?\/\\?\/[^\s"'<>«»]+/gi, LINK, /(?<![@\w.-])(?:[a-z0-9-]+\.)+[a-z]{2,24}\/[^\s<>"'«»]+/gi];
function boLinkLa(s, mien) {
  const giu = (l) => { try { const x = l.replace(/\\\//g, '/'); return new URL(/^https?:/i.test(x) ? x : `https://${x}`).hostname.toLowerCase() === mien; } catch { return false; } };
  return MAU_LINK.reduce((x, m) => x.replace(m, (l) => (giu(l) ? l : '(link đã ẩn)')), s);
}
/** 19.000.000 và 19000000 cùng dạng với số tổng đài 1900…: số tròn 500 hoặc viết theo nhóm nghìn là tiền. */
const laSdt = (chu1) => { const n = chuSo(chu1); return laSoDt(n) && !(n[0] === '1' && (/^\d{1,3}(?:[.,]\d{3})+$/.test(chu1) || (/^\d+$/.test(chu1) && Number(n) % 500 === 0))); };
const AN_SDT = '(số điện thoại đã ẩn)';
const boSdt = (s) => s.replace(SO_DT, (m) => (laSdt(m) ? AN_SDT : m));
/** Lọc từng chuỗi, từng số, từng tên trường của phản hồi JSON. Lồng quá 30 tầng thì bỏ phần trong. */
function locCay(x, loc, choSdt, tang = 0) {
  if (typeof x === 'string') return loc(x);
  if (typeof x === 'number') return !choSdt && laSdt(String(x)) ? AN_SDT : x;
  if (!x || typeof x !== 'object') return x;
  if (tang >= 30) return '…';
  return Array.isArray(x) ? x.map((y) => locCay(y, loc, choSdt, tang + 1)) : Object.fromEntries(Object.entries(x).map(([k, v]) => [loc(k), locCay(v, loc, choSdt, tang + 1)]));
}
/** Cắt còn TRAN_CHU ký tự, bỏ luôn con số đang viết dở ở chỗ cắt. */
const catChu = (s) => (s.length > TRAN_CHU ? `${s.slice(0, TRAN_CHU).replace(/(?<![\d.,+-])[\d.,+-]+$/, '')}… (đã cắt)` : s);
/** Các số trong đoạn JSON đã cắt: số trần lấy nguyên, trong chuỗi thì đọc như tiền. Chỉ đọc phần mô hình thấy. */
function soTrongJson(s) {
  const ra = new Set();
  for (const [m] of s.matchAll(/"(?:[^"\\]|\\.)*"?|-?\d[\d.eE+-]*/g)) { if (m[0] === '"') docSoTien(m).forEach((v) => ra.add(v)); else if (Number.isFinite(Number(m))) ra.add(Math.round(Number(m))); }
  return [...ra].filter((v) => v >= 1000).slice(0, 200);
}

/**
 * Gọi một công cụ. cc = { diaChi, mien, thamSo, kieuKhoa, tenKhoa, choSdt }, khoa = khoá đã giải mã hoặc null.
 * Trả { ok, status, duLieu, so } | { ok:false, loi, status? }. so = các số trong phần JSON đã đưa cho mô hình, để rào giá nhận ra số tiền viết trần. Lỗi không chứa địa chỉ hay khoá nên ghi log được.
 */
export async function goiCongCu(cc, args, { khoa = null, req = https.request, hanMs = HAN_MS, tranByte = TRAN_BYTE } = {}) {
  const d = dungDiaChi(cc, args); if (!d.ok) return d;
  if (cc.kieuKhoa !== 'KHONG' && !khoa) return sai('Công cụ chưa có khoá');
  const hanLuc = Date.now() + hanMs; let cur = d.url;
  for (let i = 0; i <= TRAN_CHUYEN; i++) {
    const k = kiemUrl(cur);
    if (!k.ok || k.url.port) return sai(k.ok ? 'Chỉ nhận cổng 443' : k.lyDo);
    const headers = { 'user-agent': 'NextCoreAgent/1.0', accept: 'application/json, text/plain', 'accept-encoding': 'gzip, deflate' };
    if (khoa && k.url.hostname === cc.mien) { if (cc.kieuKhoa === 'BEARER') headers.authorization = `Bearer ${khoa}`; else if (cc.kieuKhoa === 'HEADER') headers[cc.tenKhoa] = khoa; else if (cc.kieuKhoa === 'QUERY') k.url.searchParams.set(cc.tenKhoa, khoa); }
    const r = await motBuoc(k.url, { headers, req, hanLuc, tranByte });
    if (r.chuyen) {
      let toi; try { toi = new URL(r.chuyen, k.url); } catch { return sai('Chuyển hướng tới địa chỉ hỏng'); }
      if (khoa && toi.hostname !== cc.mien && cheKhoa(toi.toString(), khoa) !== toi.toString()) return sai('Chuyển hướng mang khoá sang tên miền khác'); // máy chủ chép lại truy vấn vào Location
      cur = toi.toString(); continue;
    }
    if (!r.ok) return r;
    const loc = (s) => { const x = boLinkLa(lamSach(cheKhoa(s, khoa)), cc.mien); return cc.choSdt ? x : boSdt(x); };
    if (!r.json) return { ok: true, status: r.status, so: [], duLieu: catChu(loc(r.chu)) };
    let cay; try { cay = JSON.parse(r.chu); } catch { return { ...sai('Phản hồi không phải JSON hợp lệ'), status: r.status }; }
    const duLieu = catChu(JSON.stringify(locCay(cay, loc, cc.choSdt)));
    return { ok: true, status: r.status, so: soTrongJson(duLieu), duLieu };
  }
  return sai('Chuyển hướng quá nhiều');
}
