// Bộ nối CSDL chỉ đọc cho Connector (MySQL/MariaDB, PostgreSQL). Cài riêng, tắt sẵn.
// Thông tin đăng nhập chỉ nhập và giữ trong `kho` mã hoá AES-256-GCM trên máy khách, KHÔNG gửi lên máy chủ, KHÔNG ghi log.
// Chỉ chạy truy vấn đọc (SELECT) do chính bộ nối tự dựng từ tên bảng/cột đã đối chiếu information_schema, trong phiên READ ONLY.
// KHÔNG nhận SQL từ máy chủ; mọi lệnh ghi hoặc trường sql/query/statement đều bị từ chối bằng LoiChuaGui('CHI_DOC_TU_CHOI').
//   tao({ accountId, nhan, log, kho: { doc(), ghi(v) } }) → { mo(), dong(), lam(loai, payload, { signal }), trangThai() }
import { createHash, randomBytes } from 'node:crypto';

export const NEN_TANG = 'DATABASE';
export const CANH_BAO = 'Bộ nối CSDL chỉ đọc: hãy dùng tài khoản CSDL CHỈ CÓ QUYỀN ĐỌC (SELECT). Mật khẩu chỉ lưu mã hoá trên máy này, không gửi lên máy chủ CRM.';
export const LOAI_CSDL = new Set(['mysql', 'postgres']);
export const TRUONG_SP = ['ten', 'gia', 'ma', 'tenKhac', 'nhom', 'donVi', 'conHang', 'moTa', 'anh', 'trangThai'];
export const LO_DONG = 200;
export const TRAN_DONG = 2000;
export const TRAN_BANG = 200;
export const TRAN_COT = 200;
export const HAN = {
  ketNoiMs: 10_000,
  truyVanMs: 15_000,
  lichMacDinhPhut: 15,
  lichToiThieuPhut: 1,
  lichToiDaPhut: 1440,
};

const RE_DINH_DANH = /^[\p{L}_][\p{L}\p{N}_$]{0,63}$/u;
const RE_TEN_DB = /^[\p{L}\p{N}_.-]{1,128}$/u;
const RE_URI = /(?:mysql|mariadb|postgres|postgresql):\/\/[^\s'"]+/gi;
const KHOA_CAM_LENH = /^(?:sql|query|statement|command|exec|script|raw|expr|expression|password|passwd|pass|secret|token|dsn|connection_?string|mat_?khau|user|username|host)$/i;
const LENH_CHO_PHEP = new Set(['db.schema.list', 'db.mapping.set', 'db.sync.start']);
const MAX_CHU = { ten: 200, ma: 64, tenKhac: 500, nhom: 120, donVi: 40, moTa: 1000, anh: 500 };

export class LoiChuaGui extends Error { chuaGui = true; }

/** Xoá mật khẩu, tên đăng nhập và URI kết nối khỏi thông báo lỗi trước khi ghi log hoặc báo trạng thái. */
export function anBiMat(msg, ch = null) {
  let s = String(msg ?? '').replace(RE_URI, '[da-an]');
  if (ch?.password && String(ch.password).length > 0) {
    const p = String(ch.password);
    s = s.replaceAll(p, '[da-an]').replaceAll(encodeURIComponent(p), '[da-an]');
  }
  if (ch?.user && String(ch.user).length >= 2) s = s.replaceAll(String(ch.user), '[da-an]');
  return s.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300);
}

const laObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const kiemTenDinhDanh = (v) => typeof v === 'string' && RE_DINH_DANH.test(v);
const khoaTen = (ten) => String(ten ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
const chuO = (v, max) => {
  if (v == null) return null;
  const s = String(v).replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};

/** Kiểm khoá cấm (SQL/mật khẩu/thông tin kết nối) trong payload máy chủ gửi xuống. */
export function kiemKhongCoKhoaCam(obj) {
  if (!laObj(obj)) return null;
  for (const [k, v] of Object.entries(obj)) {
    if (KHOA_CAM_LENH.test(k)) return k;
    if (laObj(v)) {
      const con = kiemKhongCoKhoaCam(v);
      if (con) return con;
    }
  }
  return null;
}

/** Chuẩn hoá và kiểm cấu hình kết nối CSDL lưu trên máy khách. */
export function kiemCauHinh(ch) {
  if (!laObj(ch)) throw new LoiChuaGui('CAU_HINH_SAI: cần đối tượng cấu hình');
  const cam = ['sql', 'query', 'statement', 'command', 'exec', 'script'].find((k) => k in ch);
  if (cam) throw new LoiChuaGui('CHI_DOC_TU_CHOI: không chấp nhận trường SQL');
  const loai = String(ch.loai ?? '').toLowerCase();
  if (!LOAI_CSDL.has(loai)) throw new LoiChuaGui('CAU_HINH_SAI: loai phải là mysql hoặc postgres');
  const host = typeof ch.host === 'string' ? ch.host.trim() : '';
  if (!host || host.length > 255 || /\s/.test(host)) throw new LoiChuaGui('CAU_HINH_SAI: host không hợp lệ');
  const port = ch.port == null ? (loai === 'postgres' ? 5432 : 3306) : Number(ch.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new LoiChuaGui('CAU_HINH_SAI: port không hợp lệ');
  const user = typeof ch.user === 'string' ? ch.user.trim() : '';
  if (!user || user.length > 128) throw new LoiChuaGui('CAU_HINH_SAI: thiếu user');
  const password = ch.password == null ? '' : String(ch.password);
  if (password.length > 512) throw new LoiChuaGui('CAU_HINH_SAI: mật khẩu quá dài');
  const database = typeof ch.database === 'string' ? ch.database.trim() : '';
  if (!database || !RE_TEN_DB.test(database)) throw new LoiChuaGui('CAU_HINH_SAI: tên database không hợp lệ');
  const schema = ch.schema == null || ch.schema === '' ? (loai === 'postgres' ? 'public' : database) : String(ch.schema).trim();
  if (loai === 'postgres' && !kiemTenDinhDanh(schema)) throw new LoiChuaGui('CAU_HINH_SAI: schema không hợp lệ');
  if (loai === 'mysql' && !RE_TEN_DB.test(schema)) throw new LoiChuaGui('CAU_HINH_SAI: schema không hợp lệ');
  const bang = ch.bang == null || ch.bang === '' ? null : String(ch.bang).trim();
  if (bang && !kiemTenDinhDanh(bang)) throw new LoiChuaGui('CAU_HINH_SAI: tên bảng không hợp lệ');
  const ghepCot = ch.ghepCot == null ? null : kiemGhepCotSoBo(ch.ghepCot);
  if (bang && ghepCot && !ghepCot.ten) throw new LoiChuaGui('CAU_HINH_SAI: ghép cột cần có trường ten');
  const lichPhut = ch.lichPhut == null ? HAN.lichMacDinhPhut : Number(ch.lichPhut);
  if (!Number.isInteger(lichPhut) || lichPhut < HAN.lichToiThieuPhut || lichPhut > HAN.lichToiDaPhut) {
    throw new LoiChuaGui('CAU_HINH_SAI: lichPhut phải từ 1 đến 1440');
  }
  const gioiHan = ch.gioiHan == null ? TRAN_DONG : Number(ch.gioiHan);
  if (!Number.isInteger(gioiHan) || gioiHan < 1 || gioiHan > TRAN_DONG) {
    throw new LoiChuaGui(`CAU_HINH_SAI: gioiHan phải từ 1 đến ${TRAN_DONG}`);
  }
  const khoaSapXep = ch.khoaSapXep == null || ch.khoaSapXep === '' ? null : String(ch.khoaSapXep).trim();
  if (khoaSapXep && !kiemTenDinhDanh(khoaSapXep)) throw new LoiChuaGui('CAU_HINH_SAI: khoaSapXep không hợp lệ');
  return { loai, host, port, user, password, database, ssl: ch.ssl === true, schema, bang, ghepCot, lichPhut, gioiHan, khoaSapXep };
}

/** Kiểm sơ bộ cấu trúc ghepCot (chưa đối chiếu CSDL thật). */
export function kiemGhepCotSoBo(ghepCot) {
  if (!laObj(ghepCot)) throw new LoiChuaGui('GHEP_COT_SAI: ghepCot phải là đối tượng');
  const ra = {};
  for (const [truong, cot] of Object.entries(ghepCot)) {
    if (!TRUONG_SP.includes(truong)) throw new LoiChuaGui(`GHEP_COT_SAI: trường «${truong}» không được hỗ trợ`);
    if (cot == null || cot === '') continue;
    if (!kiemTenDinhDanh(cot)) throw new LoiChuaGui(`TEN_COT_KHONG_HOP_LE: «${String(cot).slice(0, 40)}»`);
    ra[truong] = cot;
  }
  if (!ra.ten) throw new LoiChuaGui('GHEP_COT_SAI: thiếu cột «ten»');
  return ra;
}

/** Đối chiếu bảng và mọi cột đã ghép với danh sách từ information_schema. */
export function kiemBangVaCot(bang, ghepCot, dsBang) {
  const thongTin = dsBang.find((b) => b.name === bang);
  if (!thongTin) throw new LoiChuaGui(`BANG_KHONG_CO: không thấy bảng «${bang}»`);
  const cotHopLe = new Set(thongTin.columns.map((c) => c.name));
  for (const [truong, cot] of Object.entries(ghepCot)) {
    if (!cotHopLe.has(cot)) throw new LoiChuaGui(`COT_KHONG_CO: cột «${cot}» (trường ${truong}) không có trong bảng «${bang}»`);
  }
  return cotHopLe;
}

const boc = (loai, ten) => {
  if (!kiemTenDinhDanh(ten)) throw new LoiChuaGui('CHI_DOC_TU_CHOI: định danh không hợp lệ');
  return loai === 'postgres' ? `"${ten}"` : `\`${ten}\``;
};

/** Dựng câu SELECT đọc danh sách bảng và cột từ information_schema. */
export function dungCauLietKeBang(loai, database, schema) {
  if (loai === 'postgres') {
    return {
      sql: 'SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = $1 ORDER BY table_name, ordinal_position',
      params: [schema || 'public'],
    };
  }
  return {
    sql: 'SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type, IS_NULLABLE AS is_nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION',
    params: [database],
  };
}

/** Dựng câu SELECT chỉ đọc sản phẩm. Mọi định danh đều phải nằm trong cotHopLe. */
export function dungCauDocSanPham({ loai, schema, bang, cotDung, offset = 0, limit = LO_DONG, orderBy, cotHopLe }) {
  if (!kiemTenDinhDanh(bang)) throw new LoiChuaGui('CHI_DOC_TU_CHOI: tên bảng không hợp lệ');
  const dsCot = [...new Set(cotDung)];
  if (!dsCot.length || dsCot.some((c) => !cotHopLe.has(c))) throw new LoiChuaGui('CHI_DOC_TU_CHOI: có cột ngoài danh sách cho phép');
  const sap = [...new Set((Array.isArray(orderBy) ? orderBy : [orderBy]).filter(Boolean))];
  if (!sap.length || sap.some((c) => !cotHopLe.has(c))) throw new LoiChuaGui('CHI_DOC_TU_CHOI: cột sắp xếp không hợp lệ');
  const nLimit = Math.max(1, Math.min(LO_DONG, Math.floor(Number(limit))));
  const nOffset = Math.max(0, Math.floor(Number(offset)));
  const tuBang = loai === 'postgres'
    ? `${boc('postgres', schema || 'public')}.${boc('postgres', bang)}`
    : `${schema ? `\`${schema.replaceAll('`', '')}\`.` : ''}${boc('mysql', bang)}`;
  const selectCols = dsCot.map((c) => boc(loai, c)).join(', ');
  const orderCols = sap.map((c) => boc(loai, c)).join(', ');
  if (loai === 'postgres') {
    return {
      sql: `SELECT ${selectCols} FROM ${tuBang} ORDER BY ${orderCols} LIMIT $1 OFFSET $2`,
      params: [nLimit, nOffset],
    };
  }
  return {
    sql: `SELECT ${selectCols} FROM ${tuBang} ORDER BY ${orderCols} LIMIT ? OFFSET ?`,
    params: [nLimit, nOffset],
  };
}

/** Đọc giá từ CSDL về số nguyên VND hoặc null. Hỗ trợ decimal Postgres ("25000.00"), số, và chuỗi tiếng Việt ("25.000đ", "25k"). */
export function docGiaCsdl(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return null;
    const g = Math.round(v);
    return g >= 100 && g <= 999_999_999_999 ? g : null;
  }
  const s = String(v).toLowerCase().trim();
  if (/^(?:liên hệ|lien he|lh|chưa có|-|—|\/)?$/i.test(s)) return null;
  const gon = s.replace(/(?:vn[dđ]|đ|đồng|dong|\s)+$/gi, '').replace(/\s+/g, '');
  let g = null; let m;
  if ((m = /^(\d+)(?:tr|triệu)(\d{1,3})$/.exec(gon))) g = Number(m[1]) * 1e6 + Number(m[2].padEnd(3, '0')) * 1e3;
  else if ((m = /^(\d+(?:[.,]\d{1,2})?)(k|nghìn|ngàn|tr|triệu)$/.exec(gon))) g = Number(m[1].replace(',', '.')) * (m[2].startsWith('t') ? 1e6 : 1e3);
  else if ((m = /^(\d+)\.(\d{1,2})$/.exec(gon))) g = Number(m[1]) + Number(`0.${m[2]}`); // decimal chuẩn SQL: 25000.00
  else if ((m = /^(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]00?)?$/.exec(gon))) g = Number(m[1].replace(/[.,]/g, ''));
  if (g == null || !Number.isFinite(g)) return null;
  g = Math.round(g);
  return g >= 100 && g <= 999_999_999_999 ? g : null;
}

function docConHangCsdl(v) {
  if (v == null || v === '') return true;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v > 0;
  const s = khoaTen(v);
  if (/^-?\d+([.,]\d+)?$/.test(s)) return Number(s.replace(',', '.')) > 0;
  if (['có', 'co', 'còn', 'con', 'còn hàng', 'con hang', 'x', 'yes', 'true', '1', 'in_stock'].includes(s)) return true;
  if (['không', 'khong', 'hết', 'het', 'hết hàng', 'het hang', 'tạm hết', 'no', 'false', '0', 'out_of_stock'].includes(s)) return false;
  return true;
}

function docTrangThaiCsdl(v) {
  if (v == null || v === '') return 'BAN';
  if (typeof v === 'boolean') return v ? 'BAN' : 'NGUNG';
  if (typeof v === 'number') return v > 0 ? 'BAN' : 'NGUNG';
  const s = khoaTen(v);
  if (['ngung', 'ngừng', 'ngừng bán', 'inactive', 'disabled', 'archived', 'stop', 'stopped', '0', 'false', 'no'].includes(s)) return 'NGUNG';
  return 'BAN';
}

/** Chuyển một hàng từ CSDL khách thành đối tượng sản phẩm chuẩn, kèm khoa và hash. */
export function chuanDong(hang, ghepCot) {
  if (!laObj(hang)) return null;
  const ten = chuO(hang[ghepCot.ten], MAX_CHU.ten);
  if (!ten) return null;
  const sp = { ten };
  if (ghepCot.ma) sp.ma = chuO(hang[ghepCot.ma], MAX_CHU.ma);
  if (ghepCot.tenKhac) sp.tenKhac = chuO(hang[ghepCot.tenKhac], MAX_CHU.tenKhac);
  if (ghepCot.nhom) sp.nhom = chuO(hang[ghepCot.nhom], MAX_CHU.nhom);
  if (ghepCot.donVi) sp.donVi = chuO(hang[ghepCot.donVi], MAX_CHU.donVi);
  if (ghepCot.moTa) sp.moTa = chuO(hang[ghepCot.moTa], MAX_CHU.moTa);
  if (ghepCot.anh) {
    const anh = chuO(hang[ghepCot.anh], MAX_CHU.anh);
    sp.anh = anh && /^https:\/\/[^\s"'<>]+$/.test(anh) ? anh : null;
  }
  if (ghepCot.gia) sp.gia = docGiaCsdl(hang[ghepCot.gia]);
  if (ghepCot.conHang) sp.conHang = docConHangCsdl(hang[ghepCot.conHang]);
  if (ghepCot.trangThai) sp.trangThai = docTrangThaiCsdl(hang[ghepCot.trangThai]);
  const khoa = sp.ma ? `m:${sp.ma.toLowerCase()}` : `t:${khoaTen(sp.ten)}`;
  const hash = createHash('sha256').update(JSON.stringify(TRUONG_SP.map((k) => [k, sp[k] === undefined ? '__' : sp[k]]))).digest('hex').slice(0, 32);
  return { khoa, sp, hash };
}

/** Gom các dòng từ information_schema thành [{ name, columns: [{ name, type, nullable }] }]. */
export function gomBang(rows) {
  const map = new Map();
  for (const r of rows ?? []) {
    const bang = String(r.table_name ?? r.TABLE_NAME ?? '');
    const cot = String(r.column_name ?? r.COLUMN_NAME ?? '');
    if (!kiemTenDinhDanh(bang) || !kiemTenDinhDanh(cot)) continue;
    if (!map.has(bang)) {
      if (map.size >= TRAN_BANG) break;
      map.set(bang, { name: bang, columns: [] });
    }
    const b = map.get(bang);
    if (b.columns.length < TRAN_COT) {
      b.columns.push({
        name: cot,
        type: String(r.data_type ?? r.DATA_TYPE ?? '').slice(0, 64),
        nullable: String(r.is_nullable ?? r.IS_NULLABLE ?? '').toUpperCase() !== 'NO',
      });
    }
  }
  return [...map.values()];
}

/**
 * Tạo lớp bọc kết nối CSDL CHỈ ĐỌC thống nhất cho mysql và postgres.
 * driver trả về { mo(), doc(sql, params) → rows[], dong() }.
 */
export async function moPhienChiDoc(ch, { taoMysql, taoPg, han = HAN }) {
  const sslOpt = ch.ssl ? { rejectUnauthorized: true } : undefined;
  let dongFn = null;
  let docFn = null;
  if (ch.loai === 'mysql') {
    if (typeof taoMysql !== 'function') throw new LoiChuaGui('THIEU_DRIVER_MYSQL');
    const conn = await taoMysql({
      host: ch.host, port: ch.port, user: ch.user, password: ch.password, database: ch.database,
      ssl: sslOpt, connectTimeout: han.ketNoiMs, multipleStatements: false, decimalNumbers: false,
    });
    dongFn = () => conn.end();
    docFn = async (sql, params = []) => {
      const [rows] = await conn.query({ sql, timeout: han.truyVanMs }, params);
      return Array.isArray(rows) ? rows : [];
    };
    try {
      await conn.query({ sql: 'SET SESSION TRANSACTION READ ONLY', timeout: han.truyVanMs });
      await conn.query({ sql: 'START TRANSACTION READ ONLY', timeout: han.truyVanMs });
    } catch (e) {
      await conn.end().catch(() => {});
      throw e;
    }
  } else {
    if (typeof taoPg !== 'function') throw new LoiChuaGui('THIEU_DRIVER_POSTGRES');
    const client = await taoPg({
      host: ch.host, port: ch.port, user: ch.user, password: ch.password, database: ch.database,
      ssl: sslOpt, connectionTimeoutMillis: han.ketNoiMs, query_timeout: han.truyVanMs,
    });
    dongFn = () => client.end();
    docFn = async (sql, params = []) => {
      const r = await client.query(sql, params);
      return Array.isArray(r?.rows) ? r.rows : [];
    };
    try {
      await client.connect?.();
      await client.query('BEGIN READ ONLY');
    } catch (e) {
      await client.end().catch(() => {});
      throw e;
    }
  }
  return {
    doc: (sql, params = []) => docFn(sql, params),
    async dong() {
      try { await docFn('ROLLBACK'); } catch { /* kết nối đã đứt */ }
      try { await dongFn(); } catch { /* đã đóng */ }
    },
  };
}

/** Chỉ trả siêu dữ liệu không nhạy cảm để ghi trạng thái/log. */
export function tomTatCauHinh(ch) {
  if (!ch) return null;
  return {
    loai: ch.loai,
    database: ch.database,
    schema: ch.schema ?? null,
    bang: ch.bang ?? null,
    ghepCot: ch.ghepCot ?? null,
    lichPhut: ch.lichPhut ?? HAN.lichMacDinhPhut,
    gioiHan: ch.gioiHan ?? TRAN_DONG,
    coMatKhau: !!ch.password,
  };
}

export function taoBoNoiCsdl({ taoMysql = null, taoPg = null, now = Date.now, han: hanVao = {} } = {}) {
  const han = { ...HAN, ...hanVao };

  return function tao({ accountId, nhan, log = () => {}, kho }) {
    let nho = kho.doc() ?? {};
    let dung = false;
    let henLich = null;
    let dangDongBo = null;
    let tt = nho.tt ?? { ma: 'OFFLINE', lyDo: null, luc: null };

    const ghiNho = (them) => { nho = { ...nho, ...them }; kho.ghi(nho); };
    const docCauHinh = () => (nho.cauHinh ? kiemCauHinh(nho.cauHinh) : null);
    const baoTrangThai = async (ma, lyDo = null, code = null) => {
      const luc = now();
      tt = { ma, lyDo: lyDo ? anBiMat(lyDo, nho.cauHinh) : null, code, luc };
      ghiNho({ tt });
      if (!dung) {
        try {
          await nhan({ type: 'account.status', luc, data: { status: ma, reason: tt.lyDo, code, since: nho.tu ?? null, name: nho.cauHinh?.bang ?? null } });
        } catch (e) {
          log('loi', 'csdl-bao-tt', { nick: accountId, loi: anBiMat(e.message, nho.cauHinh) });
        }
      }
    };

    const datLich = () => {
      clearInterval(henLich); henLich = null;
      const ch = docCauHinhSafe();
      if (dung || !ch?.bang || !ch?.ghepCot) return;
      const ms = han.lichMs ?? ch.lichPhut * 60_000;
      henLich = setInterval(() => {
        if (!dung && !dangDongBo) void dongBo({ full: false }).catch(() => {});
      }, ms);
      henLich.unref?.();
    };
    const docCauHinhSafe = () => { try { return docCauHinh(); } catch { return null; } };

    async function voiPhien(lamFn) {
      const ch = docCauHinh();
      if (!ch) throw new LoiChuaGui('CHUA_CAU_HINH_CSDL');
      let ph;
      try {
        ph = await moPhienChiDoc(ch, { taoMysql, taoPg, han });
      } catch (e) {
        const loi = anBiMat(e?.message || e?.code || 'LOI_KET_NOI', ch);
        await baoTrangThai('OFFLINE', `Không nối được CSDL: ${loi}`, e?.code ? String(e.code).slice(0, 40) : 'DB_CONNECT');
        throw new LoiChuaGui(`DB_CONNECT: ${loi}`);
      }
      try {
        return await lamFn(ph, ch);
      } finally {
        await ph.dong();
      }
    }

    async function lietKeBang() {
      return voiPhien(async (ph, ch) => {
        const q = dungCauLietKeBang(ch.loai, ch.database, ch.schema);
        const rows = await ph.doc(q.sql, q.params);
        const tables = gomBang(rows);
        if (tt.ma !== 'ONLINE') await baoTrangThai('ONLINE', null, null);
        await nhan({ type: 'db.schema', luc: now(), data: { engine: ch.loai, schema: ch.schema, tables } });
        log('tin', 'csdl-schema', { nick: accountId, loai: ch.loai, soBang: tables.length });
        return { tables };
      });
    }

    async function capNhatGhepCot(payload) {
      const bang = typeof payload?.bang === 'string' ? payload.bang.trim() : '';
      if (!kiemTenDinhDanh(bang)) throw new LoiChuaGui('CAU_HINH_SAI: tên bảng không hợp lệ');
      const ghepCot = kiemGhepCotSoBo(payload?.ghepCot);
      const lichPhut = payload?.lichPhut == null ? undefined : Number(payload.lichPhut);
      const gioiHan = payload?.gioiHan == null ? undefined : Number(payload.gioiHan);
      const khoaSapXep = payload?.khoaSapXep == null || payload.khoaSapXep === '' ? undefined : String(payload.khoaSapXep).trim();
      const chCu = docCauHinh();
      if (!chCu) throw new LoiChuaGui('CHUA_CAU_HINH_CSDL');
      const schema = payload?.schema == null || payload.schema === '' ? chCu.schema : String(payload.schema).trim();
      const chMoi = kiemCauHinh({
        ...chCu, bang, schema, ghepCot,
        ...(lichPhut !== undefined ? { lichPhut } : {}),
        ...(gioiHan !== undefined ? { gioiHan } : {}),
        ...(khoaSapXep !== undefined ? { khoaSapXep } : {}),
      });
      await voiPhien(async (ph, ch) => {
        const q = dungCauLietKeBang(ch.loai, ch.database, chMoi.schema);
        const dsBang = gomBang(await ph.doc(q.sql, q.params));
        kiemBangVaCot(bang, ghepCot, dsBang);
      });
      const doiBang = chCu.bang !== chMoi.bang || JSON.stringify(chCu.ghepCot) !== JSON.stringify(chMoi.ghepCot);
      ghiNho({ cauHinh: chMoi, ...(doiBang ? { anhDaGui: {} } : {}) });
      datLich();
      log('tin', 'csdl-ghep-cot', { nick: accountId, bang, soCot: Object.keys(ghepCot).length });
      return { id: null };
    }

    async function chayDongBo({ full = false, syncId = null, signal = null } = {}) {
      const maDongBo = typeof syncId === 'string' && /^[A-Za-z0-9_-]{4,48}$/.test(syncId)
        ? syncId
        : `sync_${now()}_${randomBytes(4).toString('hex')}`;
      return voiPhien(async (ph, ch) => {
        if (!ch.bang || !ch.ghepCot) throw new LoiChuaGui('CHUA_GHEP_COT');
        const qBang = dungCauLietKeBang(ch.loai, ch.database, ch.schema);
        const dsBang = gomBang(await ph.doc(qBang.sql, qBang.params));
        const cotHopLe = kiemBangVaCot(ch.bang, ch.ghepCot, dsBang);
        const cotDung = [...new Set(Object.values(ch.ghepCot))];
        const orderBy = [ch.khoaSapXep && cotHopLe.has(ch.khoaSapXep) ? ch.khoaSapXep : (ch.ghepCot.ma ?? ch.ghepCot.ten), ch.ghepCot.ten];

        // Đọc trọn toàn bộ các trang trong cùng một giao dịch READ ONLY; hỏng giữa chừng ⇒ ném lỗi, KHÔNG cập nhật ảnh chụp.
        const daDoc = new Map();
        const gioiHan = Math.min(TRAN_DONG, ch.gioiHan ?? TRAN_DONG);
        for (let offset = 0; offset < gioiHan; offset += LO_DONG) {
          if (dung || signal?.aborted) throw new LoiChuaGui('DA_HUY');
          const limit = Math.min(LO_DONG, gioiHan - offset);
          const q = dungCauDocSanPham({ loai: ch.loai, schema: ch.schema, bang: ch.bang, cotDung, offset, limit, orderBy, cotHopLe });
          let rows;
          try {
            rows = await ph.doc(q.sql, q.params);
          } catch (e) {
            const loi = anBiMat(e?.message || e?.code || 'DB_READ_ERROR', ch);
            await baoTrangThai('OFFLINE', `Lỗi đọc CSDL: ${loi}`, e?.code ? String(e.code).slice(0, 40) : 'DB_READ');
            throw new LoiChuaGui(`DB_READ: ${loi}`);
          }
          for (const h of rows) {
            const d = chuanDong(h, ch.ghepCot);
            if (!d) continue;
            daDoc.set(d.khoa, { hash: d.hash, sp: d.sp });
          }
          if (rows.length < limit) break;
        }

        const anhCu = nho.anhDaGui && typeof nho.anhDaGui === 'object' ? nho.anhDaGui : {};
        const upserts = [];
        const removed = [];
        const anhMoi = {};
        for (const [k, { hash, sp }] of daDoc) {
          anhMoi[k] = { hash, ma: sp.ma ?? null, ten: sp.ten };
          if (full || anhCu[k]?.hash !== hash) upserts.push(sp);
        }
        for (const [k, cu] of Object.entries(anhCu)) {
          if (!daDoc.has(k) && cu?.ten) removed.push({ ...(cu.ma ? { ma: cu.ma } : {}), ten: cu.ten });
        }

        const muc = [
          ...upserts.map((x) => ({ loai: 'u', v: x })),
          ...removed.map((x) => ({ loai: 'r', v: x })),
        ];
        const tongLo = Math.ceil(muc.length / LO_DONG);
        if (tongLo > 0 && tt.ma !== 'ONLINE') await baoTrangThai('ONLINE', null, null);
        for (let i = 0; i < tongLo; i++) {
          const slice = muc.slice(i * LO_DONG, (i + 1) * LO_DONG);
          const loUp = slice.filter((x) => x.loai === 'u').map((x) => x.v);
          const loRm = slice.filter((x) => x.loai === 'r').map((x) => x.v);
          await nhan({
            type: 'db.products.batch',
            luc: now(),
            data: {
              sync_id: maDongBo,
              batch_id: `${maDongBo}-${i}`,
              batch_index: i,
              batch_total: tongLo,
              full: full === true,
              upserts: loUp,
              removed: loRm,
            },
          });
        }

        // Chỉ cập nhật ảnh chụp hash sau khi TẤT CẢ lô đã nằm bền trên đĩa SQLite.
        ghiNho({ anhDaGui: anhMoi, lastSyncAt: now(), lastSyncCount: daDoc.size, tu: nho.tu ?? now() });
        log('tin', 'csdl-dong-bo', { nick: accountId, loai: ch.loai, syncId: maDongBo, tong: daDoc.size, gui: upserts.length, ngung: removed.length, lo: tongLo });
        if (tongLo === 0 && tt.ma !== 'ONLINE') await baoTrangThai('ONLINE', null, null);
        return { syncId: maDongBo, total: daDoc.size, upserts: upserts.length, removed: removed.length, batches: tongLo };
      });
    }

    function dongBo(opts) {
      if (dangDongBo) return dangDongBo;
      dangDongBo = chayDongBo(opts).finally(() => { dangDongBo = null; });
      return dangDongBo;
    }

    return {
      async mo() {
        dung = false;
        const ch = docCauHinhSafe();
        if (!ch) {
          await baoTrangThai('LOGGED_OUT', 'Chưa cấu hình kết nối CSDL trên máy này', 'CHUA_CAU_HINH');
          return;
        }
        await baoTrangThai('ONLINE', null, null);
        datLich();
        if (ch.bang && ch.ghepCot && !han.khongDongBoKhiMo) {
          void dongBo({ full: false }).catch((e) => log('canh-bao', 'csdl-dong-bo-dau', { nick: accountId, loi: anBiMat(e.message, ch) }));
        }
      },
      async dong() {
        dung = true;
        clearInterval(henLich); henLich = null;
        if (dangDongBo) await dangDongBo.catch(() => {});
      },
      async lam(loai, payload = {}, { signal } = {}) {
        if (!LENH_CHO_PHEP.has(loai)) {
          log('canh-bao', 'csdl-tu-choi-lenh', { nick: accountId, loai: String(loai).slice(0, 40) });
          throw new LoiChuaGui('CHI_DOC_TU_CHOI');
        }
        const cam = kiemKhongCoKhoaCam(payload);
        if (cam) {
          log('canh-bao', 'csdl-tu-choi-khoa', { nick: accountId, loai, khoa: cam });
          throw new LoiChuaGui('CHI_DOC_TU_CHOI');
        }
        if (loai === 'db.schema.list') {
          const r = await lietKeBang();
          return { id: `schema-${r.tables.length}` };
        }
        if (loai === 'db.mapping.set') return capNhatGhepCot(payload);
        const r = await dongBo({ full: payload?.full === true, syncId: payload?.sync_id, signal });
        return { id: r.syncId };
      },
      trangThai: () => ({
        ma: tt.ma,
        tu: nho.tu ?? null,
        luc: tt.luc ?? null,
        lastSyncAt: nho.lastSyncAt ?? null,
        lastSyncCount: nho.lastSyncCount ?? 0,
        ...(nho.cauHinh ? { loai: nho.cauHinh.loai, bang: nho.cauHinh.bang ?? null } : {}),
      }),
    };
  };
}
