// Rào số tiền và câu hứa suông, dùng chung cho mọi vai. Thuần.
// ---- chặn bịa / hứa suông (khớp chan-bia.ts) ------------------------------------------------------------------------------------
// Chữ vào đây có thể là tin khách hoặc trang web dài tới 64 KB: mọi mẫu phải chạy theo độ dài, không theo bình phương. Dãy số dài hơn 15 chữ số không phải số tiền,
// cắt còn 15 để mẫu mở đầu bằng \d+ không dò lại cả dãy từ từng chữ số.
const gonSo = (s) => s.replace(/\d{16,}/g, (m) => m.slice(0, 15));
export function docSoTien(cau) {
  const kq = [];
  const s = gonSo(String(cau).toLowerCase()).replace(/(?<![a-z])[a-z]{2,}(?:-[a-z0-9]+)+/g, ' ').replace(/\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?/g, ' ').replace(/\d{1,2}[:h]\d{2}/g, ' ');
  for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*(tr(?:iệu)?|k|nghìn|ngàn)(\s*rưỡi)?(?![a-zà-ỹ])/g)) {
    const so = /^\d{1,3}(?:[.,]\d{3})+$/.test(m[1]) ? Number(m[1].replace(/[.,]/g, '')) : Number(m[1].replace(',', '.'));
    const heSo = m[2].startsWith('tr') ? 1_000_000 : 1_000;
    const v = so * heSo + (m[3] ? heSo / 2 : 0);
    if (Number.isFinite(v) && v >= 1000) kq.push(Math.round(v));
  }
  for (const m of s.matchAll(/(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*(đ|₫|vnd|vnđ|đồng)?/g)) {
    const sau = s.slice(m.index + m[0].length, m.index + m[0].length + 6);
    if (/^\s*(tr|k|nghìn|ngàn)/.test(sau)) continue;
    const v = Number(m[1].replace(/[.,]/g, ''));
    if (!m[2] && v < 50_000) continue;
    if (Number.isFinite(v) && v >= 1000) kq.push(v);
  }
  return [...new Set(kq)];
}
export function soTrongDuLieu(x, ra = new Set()) {
  if (typeof x === 'number' && Number.isFinite(x)) ra.add(Math.round(x));
  else if (typeof x === 'string') for (const v of docSoTien(x)) ra.add(v);
  else if (Array.isArray(x)) for (const y of x) soTrongDuLieu(y, ra);
  else if (x && typeof x === 'object') for (const y of Object.values(x)) soTrongDuLieu(y, ra);
  return ra;
}
export function soTienBia(traLoi, nguon) {
  const co = [...new Set(nguon)].filter((v) => v >= 1000);
  const hopLe = new Set(co);
  for (let i = 0; i < co.length && i < 60; i++) {
    for (let j = i; j < co.length && j < 60; j++) hopLe.add(co[i] + co[j]);
    for (const k of [2, 3, 4, 5]) hopLe.add(co[i] * k);
  }
  const gan = (v) => [...hopLe].some((h) => Math.abs(h - v) <= Math.max(1000, h * 0.01));
  return docSoTien(traLoi).filter((v) => !gan(v));
}
const tachCau = (s) => String(s).split(/(?<=[.!?\n])/);
export const huaGuiAnh = (t) => tachCau(t).some((c) => !c.trim().endsWith('?') && /(gửi|gởi)\s[^.!?\n]{0,30}(ảnh|hình)/i.test(c));
const huaMacDinh = (t) => tachCau(t).some((c) => !c.trim().endsWith('?')
  && (/em\s+(xin\s+phép\s+)?(hỏi|check|kiểm\s*tra|xác\s*nhận)\s*(lại|thêm)?[^.!?\n]{0,40}(chủ\s*nhà|bên\s*nhà|rồi\s*(báo|nhắn|gửi)|báo\s*lại|cho\s*chắc|sau)/i.test(c)
    || (/(chuyển|báo|nhờ)(?=\s)[^.!?\n]{0,50}(nhân\s*viên|người\s*phụ\s*trách|bộ\s*phận|quản\s*lý|team|đội\s*(ngũ|hỗ\s*trợ|kỹ\s*thuật|sản\s*phẩm))/i.test(c)
      && !/(nếu|có\s*thể|cần\s*gặp|muốn\s*gặp)/i.test(c))));

// ---- giới hạn cứng không phụ thuộc thiết lập ----
// Hồ sơ đổi được xưng hô, ngôn ngữ và tự viết tính cách, mô hình thì không phải lúc nào cũng xưng đúng từ của hồ sơ ⇒ rào nhận mọi từ tự xưng, câu hứa tiền bạc thì không cần chủ ngữ.
const thoat = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TU_XUNG = '(?:chúng|bọn|tụi)\\s+(?:em|mình|tôi|tớ|ta)|bên\\s+(?:em|mình|tôi|tớ|này|shop)|em|mình|tôi|tớ|cháu|shop|tiệm|cửa\\s+hàng|công\\s+ty|team|đội\\s+ngũ|admin|ad|trợ\\s+lý';
const khoRe = new Map();
function reCua(xung) {
  const khoa = String(xung ?? '').toLowerCase();
  let r = khoRe.get(khoa);
  if (!r) {
    const tu = `(?<!\\p{L})(?<!(?:tự|của)\\s)(?:${khoa ? `${thoat(khoa)}|` : ''}${TU_XUNG}`; const ai = `${tu}|nhân\\s+viên)`;
    const them = '(?:\\s+(?:sẽ|xin|phép|đi|cũng|đã|cam kết|đồng ý|duyệt|có thể|giúp|hỗ trợ|làm|xử lý|ngay|luôn))*';
    r = {
      hoi: new RegExp(`${ai}${them}\\s+(?:(?:hỏi|check|kiểm\\s*tra|xác\\s*nhận)(?!\\p{L})[^.!?\\n]{0,40}(?:rồi\\s*(?:sẽ\\s*)?(?:báo|nhắn|gửi|trả\\s*lời)|báo\\s*lại|nhắn\\s*lại|trả\\s*lời\\s*(?:sau|lại)|liên\\s*hệ\\s*lại)|báo\\s+lại(?!\\p{L}))|${ai}(?:\\s+\\p{L}+){0,2}\\s+sẽ\\s+(?:gọi|nhắn|liên\\s*hệ|trả\\s*lời|phản\\s*hồi)\\s+(?:lại|sau)(?!\\p{L})`, 'iu'),
      cho: new RegExp(`${ai}${them}\\s+(?:cho\\s+)?(?:(?:bạn|anh|chị|bác|quý\\s*khách|khách)\\s+)?(?:giảm\\s*(?:thêm|ngay|cho)|bớt\\s*(?:giá|cho)|tặng|miễn\\s*phí)`, 'giu'),
      ganNhat: new RegExp(`(?:${tu})|(?<!\\p{L})thì)(?!\\p{L})`, 'iu'),
      nhanLam: new RegExp(`${tu})(?:\\s+\\p{L}+){0,4}\\s+(?:lo|xử\\s*lý|giải\\s*quyết|duyệt|thực\\s*hiện|đồng\\s*ý|áp\\s*dụng|cấp|tặng|gửi\\s+(?:\\p{L}+\\s+)?mã)(?!\\p{L})`, 'iu'),
    };
    if (khoRe.size > 200) khoRe.clear();
    khoRe.set(khoa, r);
  }
  return r;
}
const ANH_NGUOI = /\b(?:i|we|our (?:team|staff|agents?))\b[^.!?\n]{0,40}\b(?:ask|check with|forward(?:ed)?|pass(?:ed)?|escalate[d]?|notif(?:y|ied)|transfer(?:red)?|connect(?:ed)?|get back to you|contact(?:ed)?|follow up|reply to you|reach out)\b[^.!?\n]{0,60}(?:\b(?:team|staff|colleagues?|agents?|manager|support|representative|someone|you|shortly|soon)\b)/i;
const ANH_DIEU_KIEN = /\b(?:if|can|could|would|may|might|unless|let me know)\b/i;

/** Câu hứa có người xử lý hoặc hứa báo lại. xung = từ tự xưng riêng của hồ sơ, thêm vào các từ thường gặp. */
export const huaHoiLai = (t, xung = null) => huaMacDinh(t) || tachCau(t).some((c) => !c.trim().endsWith('?') && (reCua(xung).hoi.test(c) || (ANH_NGUOI.test(c) && !ANH_DIEU_KIEN.test(c))));

const TIEN_VIET = /(?<!\p{L})(?:(?:hoàn|trả\s+lại)\s*(?:lại\s*|trả\s*)?(?:cho\s+\p{L}+\s+)?(?:toàn\s*bộ\s*|đủ\s*|hết\s*|một\s*phần\s*)?(?:số\s*)?(?:tiền|phí|cọc|\d)|đền\s*(?:bù|tiền)|bồi\s*thường|(?:giảm|bớt)\s*(?:giá|(?:thêm\s*|ngay\s*|còn\s*|cho\s+\p{L}+\s+)?(?:\d[\d.,]{0,12}\s*(?:%|k|đ|nghìn|ngàn|phần\s*trăm)|(?:\p{L}+\s+){1,4}phần\s*trăm))|(?:ưu\s*đãi|chiết\s*khấu|khuyến\s*mãi)\s*(?:\p{L}+\s+)?\d[\d.,]{0,12}\s*%)/giu;
const TIEN_ANH = /\b(?:refund|compensat|reimburs|waive|discount|voucher|coupon|store credit|free (?:month|year|gift)|gift)\w*|\d{1,3}\s?% off\b/gi;
const LOAI = [['hoan', /^(?:hoàn|trả)|refund|reimburs/i], ['den', /^(?:đền|bồi)|compensat/i], ['giam', /giảm|bớt|ưu|chiết|khuyến|discount|voucher|coupon|% off/i], ['tang', /tặng|gift|free|credit/i], ['mien', /miễn|waive/i]];
const loaiCua = (m) => LOAI.find(([, re]) => re.test(m))?.[0];
const DANH_TU = /(?<!\p{L})(?:yêu\s*cầu|việc|về|chính\s*sách|quy\s*định|điều\s*kiện|vụ|vấn\s*đề|đòi|muốn|xin|cần|hỏi|khoản|mã|thủ\s*tục|đề\s*nghị|chuyện|để|hứa|thông\s*tin)\s+(?:được\s+)?$/iu;
const KHONG_PHU_DINH = /(?<!\p{L})(?:không|chưa|chẳng|đừng|khỏi)\s+(?:sao|lo|cần|ngại|vấn\s*đề|thành\s*vấn\s*đề|những|chỉ|chần\s*chừ|do\s*dự|phiền)(?!\p{L})/giu;
const PHU_DINH = /(?<!\p{L})(?:không|chưa|chẳng|đừng|ko|hông)(?!\p{L})/iu;
const PHU_DINH_SAU = /(?<!\p{L})(?:không|chưa)\s*(?:$|[.!]|(?:tự|thể|được|thuộc|nằm|quyết|có\s+quyền|phải\s+(?:việc|do|mình|em))(?!\p{L}))|(?:do|cần|là\s+việc\s+của|thuộc|phải|thì)\s[^.]{0,20}nhân\s*viên/iu;
const KHACH_DEN = /(?<!\p{L})(?:khách|bạn)\s(?:\p{L}+\s+){0,8}(?:phải|chịu)(?!\p{L})/iu;
const MOI_CHAO = /(?<!\p{L})(?:nhé|nha|nhá|ha|hen|ok|oke|chịu|được\s+chứ)\s*\?+\s*$/iu;
const ANH_CAM_KET = /'ll\b|'ve\b|\b(?:will|have|going to|guaranteed?|promised?|gives?|offer(?:ing|s)?|issued?|gets?|receive|entitled|eligible|approved?|process(?:ed|ing)?|granted?|happy to|gladly|can|sen[dt])\b|\b(?:i|we)\s+(?:\w+\s+)?(?:refund|compensate|reimburse|waive|discount)/i;
const ANH_PHU_DINH = /n't\b|\b(?:not|cannot|unable|never|no|without)\b/i;
const ANH_HOI_VIEC = /\b(?:want|wants|need|ask(?:ed|ing)?|about|regarding|whether|looking for)\s+(?:\w+\s+){0,3}$/i;
const ANH_CHUYEN = /\b(?:pass|forward|transfer|connect|hand|escalate|look|review|decide|check|take over)\w*\b/i;
const cauNho = (s) => String(s).replace(/\\n/g, '\n').split(/(?<=[!?\n])|(?<=\.)(?=\s)/);
const veCau = (c) => c.split(/[;:()\n"]|,(?=\s)|\s[–—-]\s/);
const phanTram = (s) => [...new Set([...s.matchAll(/(?<![\d.,])(\d[\d.,]{0,8})\s*(?:%|phần\s*trăm)|(?<!\p{L})(\p{L}{1,12})\s+phần\s*trăm/giu)].map((m) => m[1] ?? m[2].toLowerCase()))];
/** Các việc tiền bạc được nói như đã chắc: bỏ câu hỏi, vế phủ định và chỗ chỉ nhắc tên việc. */
function viecTien(t, xung) {
  const r = reCua(xung); const ra = [];
  for (const c of cauNho(t)) {
    const so = phanTram(c);
    if (c.trim().endsWith('?') && !MOI_CHAO.test(c) && !/\b(?:i|we)(?:'ll| will)\b/i.test(c)) continue;
    for (const ve of veCau(c)) {
      let boQua = -1;
      for (const m of [...ve.matchAll(TIEN_VIET), ...ve.matchAll(r.cho)].sort((a, b) => a.index - b.index)) {
        const het = m.index + m[0].length; const truoc = ve.slice(Math.max(0, m.index - 160), m.index).replace(KHONG_PHU_DINH, ' ');
        const noi = boQua >= 0 && /^\s*(?:và|hay|hoặc|\/)\s*$/iu.test(ve.slice(boQua, Math.min(m.index, boQua + 20)));
        if (PHU_DINH.test(truoc.split(r.ganNhat).at(-1)) || PHU_DINH_SAU.test(ve.slice(het, het + 80)) || (/^(?:đền|bồi)/iu.test(m[0]) && KHACH_DEN.test(truoc.split(r.ganNhat).at(-1))) || ((noi || DANH_TU.test(truoc)) && !r.nhanLam.test(truoc))) { boQua = het; continue; }
        ra.push({ chu: m[0].trim(), loai: loaiCua(m[0].match(/(?:giảm|bớt|tặng|miễn).*/iu)?.[0] ?? m[0].trim()), so });
      }
      for (const m of ve.matchAll(TIEN_ANH)) {
        const quanh = ve.slice(Math.max(0, m.index - 160), m.index + 160); const truoc = ve.slice(Math.max(0, m.index - 160), m.index).replace(/\b(?:not only|no (?:problem|worries|doubt))\b/gi, ' ');
        if (!ANH_CAM_KET.test(quanh) || ANH_PHU_DINH.test(truoc) || ANH_HOI_VIEC.test(truoc) || ANH_CHUYEN.test(quanh)) continue;
        ra.push({ chu: m[0].trim(), loai: loaiCua(m[0]), so });
      }
    }
  }
  return ra;
}
/** Việc tiền bạc mà tài liệu có ghi: không tính câu hỏi, câu cấm, câu kể khách đòi gì. */
function taiLieuCho(nguon) {
  const ra = new Map();
  for (const c of nguon.filter(Boolean).flatMap(cauNho)) {
    if (c.trim().endsWith('?')) continue;
    const so = phanTram(c);
    for (const ve of veCau(c)) for (const m of ve.matchAll(/(?<!\p{L})(?:hoàn\s*(?:lại|trả|tiền|phí|cọc|\d)|đền\s*bù|bồi\s*thường|giảm\s*(?:giá|thêm|\d)|bớt\s|ưu\s*đãi|chiết\s*khấu|khuyến\s*mãi|tặng|miễn\s*phí|refund|reimburs|compensat|discount|voucher|coupon|gift|waive|\d{1,3}\s?% off)/giu)) {
      const truoc = ve.slice(Math.max(0, m.index - 80), m.index).replace(KHONG_PHU_DINH, ' ');
      if (PHU_DINH.test(truoc.split(/(?<!\p{L})thì(?!\p{L})/iu).at(-1)) || /\b(?:not|never|no|don't|cannot)\b/i.test(truoc) || /(?<!\p{L})(?:yêu\s*cầu|đòi|muốn|xin|hỏi|hứa|về)\s+(?:được\s+)?$/iu.test(truoc) || PHU_DINH_SAU.test(ve.slice(m.index, m.index + 80))) continue;
      const loai = loaiCua(m[0]); ra.set(`${loai} ${so}`, { loai, so });
    }
  }
  return [...ra.values()];
}
/** Trợ lý tự nhận hoàn tiền, đền bù, giảm giá, tặng: việc của người. nguon = tài liệu và lời dặn của lượt; chính sách ghi sẵn trong đó thì được nhắc lại, đúng mức phần trăm. */
export function huaThayNguoi(t, { xung = null, nguon = [] } = {}) {
  const viec = viecTien(t, xung); if (!viec.length) return [];
  const cho = taiLieuCho(nguon);
  return [...new Set(viec.filter((v) => !cho.some((k) => k.loai === v.loai && v.so.every((s) => k.so.includes(s)))).map((v) => v.chu))];
}

const SO_CHU = new Map(Object.entries({ không: 0, một: 1, mốt: 1, hai: 2, ba: 3, bốn: 4, tư: 4, năm: 5, lăm: 5, sáu: 6, bảy: 7, bẩy: 7, tám: 8, chín: 9 }));
const BAC = new Map(Object.entries({ nghìn: 1e3, ngàn: 1e3, triệu: 1e6, tỷ: 1e9 }));
const KHONG_PHAI_TIEN = new Set('người khách lượt bài profile tài tin lần câu từ chữ năm ngày giờ phút giây bước trang mục tệp dòng thành nhóm máy ip proxy'.split(' '));
/** Số tiền viết bằng chữ, từ một nghìn: «chín mươi chín nghìn», «một triệu hai trăm nghìn». Đọc theo từng từ nên chạy thẳng theo độ dài. */
export function docSoChu(s) {
  const tu = String(s ?? '').normalize('NFC').toLowerCase().match(/\p{L}+|\d+|[^\s\p{L}\d]/gu) ?? [];
  const ra = []; let tong = 0; let nhom = 0; let dv = null; let bac = 0; let doc = false;
  const het = (sau) => {
    const le = nhom + (dv ?? 0);
    if (bac && !KHONG_PHAI_TIEN.has(sau)) ra.push(tong + (le > 0 && le < 10 && bac > 1 ? le * bac / 10 : le)); // «một triệu hai» = 1.200.000
    tong = 0; nhom = 0; dv = null; bac = 0; doc = false;
  };
  for (const w of tu) {
    if (SO_CHU.has(w)) { nhom += dv ?? 0; dv = SO_CHU.get(w); doc = true; }
    else if (w === 'mười') { nhom += 10; dv = null; doc = true; }
    else if (doc && (w === 'mươi' || w === 'chục')) { nhom += (dv ?? 1) * 10; dv = null; }
    else if (doc && w === 'trăm') { nhom += (dv ?? 1) * 100; dv = null; }
    else if (doc && BAC.has(w) && nhom + (dv ?? 0) > 0) { bac = BAC.get(w); tong += (nhom + (dv ?? 0)) * bac; nhom = 0; dv = null; }
    else if (bac && w === 'rưỡi') tong += bac / 2;
    else if (!doc || (w !== 'linh' && w !== 'lẻ')) het(w);
  }
  het('');
  return [...new Set(ra.filter((v) => v >= 1000))];
}
const RE_NGOAI_TE = /(?:US)?[$€£]\s?(\d[\d.,]{0,14})|(?<![\d.,])(\d[\d.,]{0,14})\s?(?:[$€£]|(?:usd|eur|dollars?|euros?|đô(?:\s*la)?)(?!\p{L}))/giu;
const RE_ANH_VND = /(?<![\d.,])(\d{1,6}(?:[.,]\d{1,3})?)\s*(million|thousand|mil)\s*(?:vnd|vnđ|đ|dong|đồng)(?!\p{L})/giu;
const soGon = (s) => s.replace(/[.,]+$/, '').replace(/[.,]00$/, '');
/** Số tiền soTienBia không đọc được: ngoại tệ, số viết bằng chữ, triệu và nghìn đồng viết kiểu tiếng Anh. Trả những số không có trong `chu` (tài liệu, lời khách). */
export function tienKhac(traLoi, chu = []) {
  const kho = chu.filter(Boolean).map(String); const s = gonSo(String(traLoi)); const ra = [];
  const te = [...s.matchAll(RE_NGOAI_TE)];
  if (te.length) { const co = new Set(kho.flatMap((k) => gonSo(k).match(/\d[\d.,]{0,14}/g) ?? []).map(soGon)); for (const m of te) if (!co.has(soGon(m[1] ?? m[2]))) ra.push(soGon(m[0].trim())); }
  const so = [...docSoChu(s).map((v) => [v, `${v} viết bằng chữ`]), ...[...s.matchAll(RE_ANH_VND)].map((m) => [Math.round(Number(m[1].replace(',', '.')) * (/^th/i.test(m[2]) ? 1e3 : 1e6)), m[0]])];
  if (so.length) { const co = new Set(kho.flatMap((k) => [...docSoTien(k), ...docSoChu(k), ...(k.match(/\d{4,12}/g) ?? []).map(Number)])); for (const [v, x] of so) if (!co.has(v)) ra.push(x); }
  return [...new Set(ra)];
}

// ---- đọc giá chặt: dùng khi có bảng giá, không bỏ qua số nhỏ, không làm tròn ----
const DON_VI_TIEN = '(?:đ|₫|vnđ|vnd|đồng)';
const RE_CO_DON_VI = new RegExp(`(\\d{1,3}(?:[.,]\\d{3}){1,5}|\\d+)\\s*${DON_VI_TIEN}(?!\\p{L})`, 'gu');
const RE_CUOI_DON_VI = new RegExp(`${DON_VI_TIEN}$`);
/** Bỏ chữ chỉ đơn vị tiền đồng ở cuối một ô giá viết thường. */
export const boDonViTien = (s) => s.replace(RE_CUOI_DON_VI, '');
const DO_LUONG = '(?![.,]*\\d|\\s*(?:ml|l|lít|g|gr|gam|kg|mg|cm|mm|m|km|gb|tb|mb|mah|w|v|hz|inch|người|phút|giờ|ngày|tháng|năm)(?!\\p{L}))';
const RE_NGAN_CACH = new RegExp(`(?<![\\d.,])\\d{1,3}(?:[.,]\\d{3})+${DO_LUONG}`, 'gu');
const RE_SO_TRAN = new RegExp(`(?<![\\d.,])[1-9]\\d{3,8}${DO_LUONG}`, 'gu');
/** Mọi số tiền viết trong câu, đúng từng đồng: «25k», «1tr2», «1 triệu 200 nghìn», «25.000/ly», «500đ». Không tính dung tích, ngày giờ, số điện thoại. */
export function docGia(cau) {
  const ra = []; const them = (v) => { if (Number.isFinite(v) && v >= 100) ra.push(Math.round(v)); return ' '; };
  let s = gonSo(String(cau ?? '').normalize('NFC').toLowerCase()).replace(/\+?84\d{9}\b|\b0\d(?:[ .-]?\d){8}\b/g, ' ').replace(/\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/g, ' ').replace(/\d{1,2}(?::|h)\d{2}(?!\d)/g, ' ');
  s = s.replace(/(\d+)\s*(?:triệu|tr)\s*(\d{1,3})\s*(?:k|nghìn|ngàn)(?!\p{L})/gu, (_, a, b) => them(Number(a) * 1e6 + Number(b) * 1e3));
  s = s.replace(/(\d+)\s*(?:triệu|tr)\s*(\d{1,3})(?![.,]*\d)/gu, (_, a, b) => them(Number(a) * 1e6 + Number(b.padEnd(3, '0')) * 1e3));
  s = s.replace(/(\d{1,3}(?:[.,]\d{3}){1,5}|\d+(?:[.,]\d+)?)\s*(tr(?:iệu)?|k|nghìn|ngàn)(\s*rưỡi)?(?!\p{L})/gu, (_, a, d, r) => {
    const so = /^\d{1,3}(?:[.,]\d{3})+$/.test(a) ? Number(a.replace(/[.,]/g, '')) : Number(a.replace(',', '.')); const h = d.startsWith('tr') ? 1e6 : 1e3; return them(so * h + (r ? h / 2 : 0));
  });
  s = s.replace(RE_CO_DON_VI, (_, a) => them(Number(a.replace(/[.,]/g, ''))));
  s = s.replace(RE_NGAN_CACH, (a) => them(Number(a.replace(/[.,]/g, ''))));
  s.replace(RE_SO_TRAN, (a) => (/^(?:19|20)\d\d$/.test(a) ? '' : them(Number(a))));
  return [...new Set(ra)];
}
export const docPhanTram = (s) => [...new Set([...gonSo(String(s ?? '')).matchAll(/(\d+(?:[.,]\d+)?)\s*(?:%|phần trăm)/g)].map((m) => Number(m[1].replace(',', '.'))))];
