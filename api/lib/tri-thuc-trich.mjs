// Trích chữ từ nguồn tri thức URL · SITEMAP · GSHEET · CSV. 0 phụ thuộc npm.
// PDF/DOCX/FAQ (cần thư viện giải nén / kho tệp) chưa có ở đây.
// Mọi URL do doanh nghiệp gõ đi qua `taiAnToan`: https + tên miền công khai, DNS được KIỂM LẠI lúc kết nối (chống DNS rebinding),
// chuyển hướng tối đa 3 bước và kiểm lại từng bước; crawl chỉ cùng host, tôn trọng robots.txt.
import https from 'node:https';
import { isIP } from 'node:net';
import zlib from 'node:zlib';
import { traDns } from './tra-dns.mjs';

export const TRAN_TRANG_URL = 20; // URL: trang gốc + link cùng host, tối đa
export const TRAN_TRANG_SITEMAP = 150;
export const TRAN_BYTE_TRANG = 2 * 1024 * 1024;
export const TRAN_BYTE_TEP = 20 * 1024 * 1024;
const DONG_THOI = 4;
const LOAI_HTML = /text\/html|application\/xhtml/i;
const LOAI_XML = /xml|text\/plain/i;
const LOAI_CSV = /text\/csv|text\/plain|application\/csv|application\/vnd\.ms-excel|application\/octet-stream/i;

/* ── Chống SSRF ─────────────────────────────────────────── */

/** Chỉ https, tên miền công khai (không IP, localhost, .local/.internal), không tài khoản trong URL. */
export function kiemUrl(raw) {
  let u;
  try { u = new URL(String(raw ?? '').trim()); } catch { return { ok: false, lyDo: 'Địa chỉ không hợp lệ' }; }
  if (u.protocol !== 'https:') return { ok: false, lyDo: 'Chỉ nhận địa chỉ https://' };
  if (u.username || u.password) return { ok: false, lyDo: 'Địa chỉ không được chứa tài khoản' };
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || h === 'localhost' || /\.(local|internal|localhost|lan|home|corp)$/.test(h)) return { ok: false, lyDo: 'Địa chỉ nội bộ không được phép' };
  return { ok: true, url: u };
}

/** IP riêng/loopback/link-local/CGNAT/multicast ⇒ true. IPv6: chỉ cho global unicast 2000::/3, trừ loại bọc IPv4 (6to4, Teredo). */
export function laIpRieng(ip) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return laIpRieng(v4[1]);
  return !/^[23][0-9a-f]{3}:/i.test(ip) || /^(2002:|2001:0{0,4}:)/i.test(ip);
}

/**
 * `lookup` cho https.request: phân giải rồi từ chối nếu BẤT KỲ địa chỉ nào là IP riêng.
 * Không chặn IP công khai của chính máy này: website của doanh nghiệp có thể nằm cùng máy.
 */
export function lookupCongKhai(host, opts, cb, dns = traDns) {
  dns(host, { all: true }, (err, ds) => {
    if (err) return cb(err);
    if (!ds.length || ds.some((d) => laIpRieng(d.address))) return cb(Object.assign(new Error('Địa chỉ nội bộ không được phép'), { code: 'EBLOCKED' }));
    const d = ds[0];
    return opts?.all ? cb(null, [d]) : cb(null, d.address, d.family);
  });
}

/**
 * Tải một URL: {ok:true,url,buf,status} | {ok:false,lyDo,status?}. `req` thay được trong test (mặc định https.request).
 * Chuyển hướng tự theo ≤ 3 bước, mỗi bước kiểm lại kiemUrl; loại nội dung phải khớp `loai`; vượt `tranByte` ⇒ lỗi.
 */
export async function taiAnToan(url, { loai = /./, tranByte = TRAN_BYTE_TRANG, thoiGianMs = 15_000, req = https.request } = {}) {
  let cur = url;
  for (let buoc = 0; buoc <= 3; buoc++) {
    const k = kiemUrl(cur);
    if (!k.ok) return { ok: false, lyDo: k.lyDo };
    const r = await mot(k.url, { tranByte, thoiGianMs, req, loai });
    if (r.chuyen) { cur = new URL(r.chuyen, k.url).toString(); continue; }
    return r.ok ? { ...r, url: k.url.toString() } : r;
  }
  return { ok: false, lyDo: 'Chuyển hướng quá nhiều' };
}

function mot(u, { tranByte, thoiGianMs, req, loai }) {
  return new Promise((resolve) => {
    let xong = false;
    const ra = (v) => { if (!xong) { xong = true; resolve(v); } };
    const r = req(u, { method: 'GET', lookup: lookupCongKhai, headers: { 'user-agent': 'NextCoreBot/1.0', accept: '*/*', 'accept-encoding': 'gzip, deflate' }, timeout: thoiGianMs }, (res) => {
      const st = res.statusCode || 0;
      if (st >= 300 && st < 400 && res.headers.location) { res.resume(); return ra({ chuyen: String(res.headers.location) }); }
      if (st < 200 || st >= 300) { res.resume(); return ra({ ok: false, status: st, lyDo: `HTTP ${st}` }); }
      const ct = String(res.headers['content-type'] || '');
      if (!loai.test(ct)) { res.resume(); return ra({ ok: false, status: st, lyDo: `Loại nội dung không hợp lệ (${ct.split(';')[0] || 'không rõ'})` }); }
      const ma = String(res.headers['content-encoding'] || '').toLowerCase();
      const dong = ma === 'gzip' ? res.pipe(zlib.createGunzip()) : ma === 'deflate' ? res.pipe(zlib.createInflate()) : res;
      const cuc = []; let tong = 0;
      dong.on('data', (c) => { tong += c.length; if (tong > tranByte) { ra({ ok: false, status: st, lyDo: 'Quá lớn' }); r.destroy(); } else cuc.push(c); });
      dong.on('end', () => ra({ ok: true, status: st, buf: Buffer.concat(cuc) }));
      dong.on('error', (e) => ra({ ok: false, lyDo: String(e.message).slice(0, 120) }));
    });
    r.on('timeout', () => { ra({ ok: false, lyDo: 'Quá thời gian chờ' }); r.destroy(); });
    r.on('error', (e) => ra({ ok: false, lyDo: e.code === 'EBLOCKED' ? 'Địa chỉ nội bộ không được phép' : /^query/.test(e.syscall) ? 'Không phân giải được tên miền' : String(e.message || e.code).slice(0, 120) }));
    r.end();
  });
}

/* ── HTML → chữ ─────────────────────────────────────────── */

export function giaiMaThucThe(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

/** Chữ chính của trang: bỏ script/style/nav/header/footer/form/aside; ưu tiên <main>/<article> nếu có. */
export function htmlSangChu(html) {
  const tieuDeTho = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  const tieuDe = tieuDeTho ? giaiMaThucThe(tieuDeTho.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() || null : null;
  let than = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi, ' ');
  const chinh = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(than)?.[1] ?? /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(than)?.[1];
  if (chinh && chinh.replace(/<[^>]+>/g, '').trim().length > 200) than = chinh;
  than = than.replace(/<(nav|header|footer|form|aside)\b[\s\S]*?<\/\1>/gi, ' ');
  const chu = giaiMaThucThe(
    than.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|section|li|tr|h[1-6]|blockquote|pre|table|ul|ol|dd|dt)>/gi, '\n')
      .replace(/<(td|th)\b[^>]*>/gi, ' | ').replace(/<[^>]+>/g, ' '),
  ).split('\n').map((d) => d.replace(/[ \t\f\v\u00a0]+/g, ' ').trim()).filter(Boolean).join('\n');
  return { tieuDe, noiDung: chu };
}

/** Link cùng host trong trang (bỏ #neo, bỏ tệp tĩnh). */
export function linkCungHost(html, goc) {
  const host = new URL(goc).host;
  const ra = new Set();
  for (const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const href = (m[1] ?? m[2] ?? '').trim();
    if (!href || /^(mailto|tel|javascript):/i.test(href)) continue;
    try {
      const u = new URL(giaiMaThucThe(href), goc);
      u.hash = '';
      if (u.host !== host || !/^https?:$/.test(u.protocol)) continue;
      if (/\.(jpe?g|png|gif|webp|avif|svg|ico|css|js|zip|mp4|mp3|woff2?)$/i.test(u.pathname)) continue;
      ra.add(u.toString());
    } catch { /* href hỏng */ }
  }
  return [...ra];
}

/** Luật `User-agent: *` (hoặc nhóm nhắc tới NextCore): Allow/Disallow theo tiền tố dài nhất. */
export function docRobots(txt) {
  const luat = []; let apDung = false; let vuaGapUA = false;
  for (const dongTho of txt.split(/\r?\n/)) {
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(dongTho.replace(/#.*$/, '').trim());
    if (!m) continue;
    const khoa = m[1].toLowerCase(); const gt = m[2].trim();
    if (khoa === 'user-agent') {
      const khop = gt === '*' || /nextcore/i.test(gt);
      apDung = vuaGapUA ? apDung || khop : khop; vuaGapUA = true; continue;
    }
    vuaGapUA = false;
    if (!apDung) continue;
    if (khoa === 'disallow' && gt) luat.push({ cho: false, tien: gt });
    if (khoa === 'allow' && gt) luat.push({ cho: true, tien: gt });
  }
  return (duongDan) => {
    let tot = null;
    for (const l of luat) {
      const tien = l.tien.replace(/\*.*$/, '').replace(/\$$/, '');
      if (duongDan.startsWith(tien) && (!tot || tien.length > tot.tien.length)) tot = { ...l, tien };
    }
    return tot ? tot.cho : true;
  };
}

/** Bộ tải nguồn; `tai` thay được trong test: (url, {loai, tranByte}) ⇒ {ok,url,buf,status,lyDo}. */
export function taoBoTrich(tai = (url, o) => taiAnToan(url, { thoiGianMs: 15_000, ...o })) {
  const layRobots = async (goc) => {
    const r = await tai(new URL('/robots.txt', goc).toString(), { loai: LOAI_XML, tranByte: 256 * 1024 });
    return r.ok ? docRobots(r.buf.toString('utf8')) : () => true;
  };
  const taiTrang = async (url) => {
    const r = await tai(url, { loai: LOAI_HTML, tranByte: TRAN_BYTE_TRANG });
    return r.ok ? { url: r.url, html: r.buf.toString('utf8') } : { loi: `${url}: ${r.lyDo}` };
  };
  const chayDongThoi = async (ds, f) => {
    const ra = new Array(ds.length); let i = 0;
    await Promise.all(Array.from({ length: Math.min(DONG_THOI, ds.length) }, async () => { while (i < ds.length) { const k = i++; ra[k] = await f(ds[k]); } }));
    return ra;
  };
  const trangThanhTaiLieu = (url, html) => { const { tieuDe, noiDung } = htmlSangChu(html); return noiDung.length >= 40 ? { tieuDe, urlNeo: url, noiDung } : null; };

  async function trichUrl(uri) {
    const choPhep = await layRobots(uri);
    if (!choPhep(new URL(uri).pathname)) throw new Error('robots.txt chặn trang này');
    const dau = await taiTrang(uri);
    if ('loi' in dau) throw new Error(dau.loi);
    const ra = []; const t0 = trangThanhTaiLieu(dau.url, dau.html); if (t0) ra.push(t0);
    const con = linkCungHost(dau.html, dau.url).filter((u) => u !== dau.url && choPhep(new URL(u).pathname)).slice(0, TRAN_TRANG_URL - 1);
    for (const t of await chayDongThoi(con, taiTrang)) if (!('loi' in t)) { const tl = trangThanhTaiLieu(t.url, t.html); if (tl) ra.push(tl); }
    if (ra.length === 0) throw new Error('Trang không có chữ đọc được (có thể trang dựng bằng JavaScript phía trình duyệt)');
    return ra;
  }

  async function trichSitemap(uri) {
    const r = await tai(uri, { loai: LOAI_XML, tranByte: 10 * 1024 * 1024 });
    if (!r.ok) throw new Error(`Sitemap: ${r.lyDo}`);
    // So host theo URL CUỐI sau chuyển hướng (301 sang tên miền mới), không theo URI gốc đã lưu.
    const urlCuoi = r.url || uri;
    const host = new URL(urlCuoi).host;
    const dau = docSitemap(r.buf.toString('utf8'));
    let trang = dau.trang;
    for (const c of dau.con.slice(0, 20)) {
      if (trang.length >= TRAN_TRANG_SITEMAP) break;
      const rc = await tai(c, { loai: LOAI_XML, tranByte: 10 * 1024 * 1024 });
      if (rc.ok) trang = trang.concat(docSitemap(rc.buf.toString('utf8')).trang);
    }
    const choPhep = await layRobots(urlCuoi);
    const ds = [...new Set(trang)].filter((u) => { try { const x = new URL(u); return x.host === host && choPhep(x.pathname); } catch { return false; } }).slice(0, TRAN_TRANG_SITEMAP);
    if (ds.length === 0) throw new Error('Sitemap không có trang nào cùng tên miền');
    const ra = [];
    for (const t of await chayDongThoi(ds, taiTrang)) if (!('loi' in t)) { const tl = trangThanhTaiLieu(t.url, t.html); if (tl) ra.push(tl); }
    if (ra.length === 0) throw new Error(`Đọc ${ds.length} trang trong sitemap, không trang nào có chữ`);
    return ra;
  }

  async function trichCsvUrl(uri) {
    const r = await tai(uri, { loai: LOAI_CSV, tranByte: TRAN_BYTE_TEP });
    if (!r.ok) throw new Error(`CSV: ${r.lyDo}`);
    return csvThanhTaiLieu(r.buf.toString('utf8'), uri);
  }

  async function trichGsheet(uri) {
    const r = await tai(linkXuatSheet(uri), { loai: LOAI_CSV, tranByte: TRAN_BYTE_TEP });
    if (!r.ok) {
      throw new Error(r.status === 401 || r.status === 403 || /html|Loại nội dung/i.test(r.lyDo)
        ? 'Google Sheet chưa mở quyền «Bất kỳ ai có đường liên kết đều xem được»' : `Google Sheet: ${r.lyDo}`);
    }
    return csvThanhTaiLieu(r.buf.toString('utf8'), uri);
  }

  /** Theo loại nguồn; FAQ/FILE chưa hỗ trợ. */
  return {
    trichUrl, trichSitemap, trichCsvUrl, trichGsheet,
    async trichNguon(n) {
      if (!n.uri) throw new Error('Nguồn thiếu địa chỉ');
      switch (n.kind) {
        case 'URL': return trichUrl(n.uri);
        case 'SITEMAP': return trichSitemap(n.uri);
        case 'GSHEET': return trichGsheet(n.uri);
        case 'CSV': return trichCsvUrl(n.uri);
        default: throw new Error(`Loại nguồn ${n.kind} chưa hỗ trợ nạp`);
      }
    },
  };
}

export function docSitemap(xml) {
  const loc = (khoi) => [...khoi.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map((m) => giaiMaThucThe(m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim()));
  return /<sitemapindex\b/i.test(xml) ? { trang: [], con: loc(xml) } : { trang: loc(xml), con: [] };
}

/** RFC 4180: ngoặc kép, "" trong ngoặc, xuống dòng trong ô. Tự nhận dấu phân cách , ; hoặc tab theo dòng đầu. */
export function docCsv(txt) {
  const s = txt.replace(/^\ufeff/, '');
  const dauDong = s.slice(0, s.indexOf('\n') >>> 0);
  const dem = (c) => dauDong.split(c).length;
  const phan = dem('\t') > dem(',') && dem('\t') > dem(';') ? '\t' : dem(';') > dem(',') ? ';' : ',';
  const hang = []; let o = ''; let dong = []; let trongNgoac = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (trongNgoac) {
      if (c === '"' && s[i + 1] === '"') { o += '"'; i++; } else if (c === '"') trongNgoac = false; else o += c;
    } else if (c === '"' && o === '') trongNgoac = true;
    else if (c === phan) { dong.push(o); o = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      dong.push(o); o = '';
      if (dong.some((x) => x.trim())) hang.push(dong);
      dong = [];
    } else o += c;
  }
  dong.push(o);
  if (dong.some((x) => x.trim())) hang.push(dong);
  return hang;
}

/** Mỗi hàng = 1 tài liệu «Cột: giá trị» — giá giữ NGUYÊN VĂN ô. Tiêu đề = ô đầu không rỗng. */
export function csvThanhTaiLieu(txt, urlNeo) {
  const [dau, ...hang] = docCsv(txt);
  if (!dau) return [];
  const cot = dau.map((c, i) => c.trim() || `Cột ${i + 1}`);
  return hang.map((h, i) => {
    const dongs = h.map((v, k) => (v.trim() ? `${cot[k] ?? `Cột ${k + 1}`}: ${v.trim()}` : '')).filter(Boolean);
    return dongs.length ? { tieuDe: h.find((v) => v.trim())?.trim().slice(0, 200) ?? `Hàng ${i + 2}`, urlNeo, noiDung: dongs.join('\n') } : null;
  }).filter(Boolean);
}

/** docs.google.com/spreadsheets/d/<id>/...#gid=N ⇒ link xuất CSV (Sheet phải chia sẻ «ai có link đều xem được»). */
export function linkXuatSheet(uri) {
  const u = new URL(uri);
  const id = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/.exec(u.pathname)?.[1];
  if (u.hostname !== 'docs.google.com' || !id) throw new Error('Không phải link Google Sheet (docs.google.com/spreadsheets/d/…)');
  const gid = u.searchParams.get('gid') ?? /gid=(\d+)/.exec(u.hash)?.[1] ?? '0';
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`;
}

/* ── Cắt đoạn (≈ 512 token, chồng 64) ── */
const TARGET_CHARS = 512 * 4;
const OVERLAP_CHARS = 64 * 4;

export function chunkText(text) {
  const cleaned = text.trim().replace(/\r\n/g, '\n');
  if (!cleaned) return [];
  if (cleaned.length <= TARGET_CHARS) return [{ index: 0, content: cleaned, estimatedTokens: Math.ceil(cleaned.length / 4) }];
  const chunks = []; let cursor = 0; let idx = 0;
  while (cursor < cleaned.length) {
    const end = Math.min(cursor + TARGET_CHARS, cleaned.length);
    let breakAt = end;
    if (end < cleaned.length) {
      const lookback = cleaned.slice(cursor, end);
      const lastPara = lookback.lastIndexOf('\n\n');
      const lastSent = Math.max(lookback.lastIndexOf('. '), lookback.lastIndexOf('? '), lookback.lastIndexOf('! '), lookback.lastIndexOf('.\n'));
      if (lastPara > TARGET_CHARS * 0.5) breakAt = cursor + lastPara + 2;
      else if (lastSent > TARGET_CHARS * 0.5) breakAt = cursor + lastSent + 1;
    }
    const slice = cleaned.slice(cursor, breakAt).trim();
    if (slice) chunks.push({ index: idx++, content: slice, estimatedTokens: Math.ceil(slice.length / 4) });
    if (breakAt >= cleaned.length) break;
    const tiep = breakAt - OVERLAP_CHARS;
    cursor = tiep > cursor ? tiep : breakAt;
  }
  return chunks;
}

/** Mỗi tài liệu cắt riêng; tiêu đề đặt đầu đoạn để FULLTEXT bắt được tên trang. Trả [{thuTu,noiDung,tieuDe,urlNeo,soToken}]. */
export function catDoan(ds) {
  const ra = [];
  for (const tl of ds) {
    for (const c of chunkText(tl.noiDung)) {
      const noiDung = tl.tieuDe && !c.content.startsWith(tl.tieuDe) ? `${tl.tieuDe}\n${c.content}` : c.content;
      ra.push({ thuTu: ra.length, noiDung, tieuDe: tl.tieuDe ? tl.tieuDe.slice(0, 500) : null, urlNeo: tl.urlNeo ? tl.urlNeo.slice(0, 2000) : null, soToken: c.estimatedTokens });
    }
  }
  return ra;
}
