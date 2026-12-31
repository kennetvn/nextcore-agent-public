// Hội thoại, tin, khách tiềm năng và cấu hình trên một tệp SQLite. Một doanh nghiệp mỗi máy chủ.
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const LUOC_DO = `
PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS hoi_thoai (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kenh TEXT NOT NULL, account_id INTEGER, thread_id TEXT, bam_token TEXT UNIQUE, ten_khach TEXT,
  che_do TEXT NOT NULL DEFAULT 'AUTO' CHECK (che_do IN ('AUTO', 'HUMAN', 'PAUSED')), epoch INTEGER NOT NULL DEFAULT 0, da_xu_ly INTEGER NOT NULL DEFAULT 0,
  cho_luc TEXT, cho_ly_do TEXT, cho_da_bao INTEGER NOT NULL DEFAULT 0, the TEXT NOT NULL DEFAULT '[]', tao_luc INTEGER NOT NULL, tin_cuoi INTEGER NOT NULL,
  UNIQUE (account_id, thread_id));
CREATE INDEX IF NOT EXISTS hoi_thoai_moi ON hoi_thoai (tin_cuoi);
CREATE TABLE IF NOT EXISTS tin (
  id INTEGER PRIMARY KEY AUTOINCREMENT, hoi_thoai_id INTEGER NOT NULL REFERENCES hoi_thoai (id) ON DELETE CASCADE, huong TEXT NOT NULL CHECK (huong IN ('IN', 'OUT')),
  nguon TEXT NOT NULL CHECK (nguon IN ('KHACH', 'AGENT', 'NGUOI')), chu TEXT NOT NULL, dinh_kem TEXT, ngoai_id TEXT, luc INTEGER NOT NULL, UNIQUE (hoi_thoai_id, ngoai_id));
CREATE INDEX IF NOT EXISTS tin_theo_hoi_thoai ON tin (hoi_thoai_id, id);
CREATE TABLE IF NOT EXISTS khach_tiem_nang (id INTEGER PRIMARY KEY AUTOINCREMENT, hoi_thoai_id INTEGER NOT NULL REFERENCES hoi_thoai (id) ON DELETE CASCADE, ten TEXT, sdt TEXT, email TEXT, nhu_cau TEXT NOT NULL, luc INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS cau_hinh (khoa TEXT PRIMARY KEY, gia_tri TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS the (id INTEGER PRIMARY KEY AUTOINCREMENT, ten TEXT NOT NULL UNIQUE, mau TEXT NOT NULL DEFAULT 'info');
CREATE TABLE IF NOT EXISTS nhat_ky (id INTEGER PRIMARY KEY AUTOINCREMENT, hoi_thoai_id INTEGER NOT NULL REFERENCES hoi_thoai (id) ON DELETE CASCADE, loai TEXT NOT NULL, nguoi INTEGER NOT NULL DEFAULT 0, chi_tiet TEXT, luc INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS nhat_ky_hoi_thoai ON nhat_ky (hoi_thoai_id, id);
CREATE TABLE IF NOT EXISTS luat_ban (so INTEGER PRIMARY KEY AUTOINCREMENT, luat TEXT NOT NULL, ghi_chu TEXT, nguoi INTEGER NOT NULL DEFAULT 0, luc INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS quy_trinh (hoi_thoai_id INTEGER PRIMARY KEY REFERENCES hoi_thoai (id) ON DELETE CASCADE, tt TEXT NOT NULL);
`;
const CO = 'INTEGER NOT NULL DEFAULT 0';
// moc_cho: tới tin này thì khách không còn tính là đang chờ
const COT_HOI_THOAI = { trang_thai: "TEXT NOT NULL DEFAULT 'OPEN'", an_den: 'INTEGER', chua_doc: CO, nhan: CO, moc_cho: CO };
// noi_bo: ghi chú của nhân viên, không bao giờ tới khách hay mô hình
const COT_TIN = { noi_bo: CO, tra_loi: 'INTEGER', ghim: CO, danh_dau: CO, an: CO, vet: 'TEXT' };
const TIN_MOI_NHAT = 'coalesce((SELECT max(id) FROM tin WHERE hoi_thoai_id = hoi_thoai.id), 0)';
const HET_CHO = 'cho_luc = NULL, cho_ly_do = NULL, cho_da_bao = 0';
const bam = (s) => createHash('sha256').update(s).digest('hex');

/** Thêm cột mà tệp dữ liệu của bản cũ chưa có. */
export function themCot(db, bang, cot) {
  const co = new Set(db.prepare(`PRAGMA table_info(${bang})`).all().map((c) => c.name));
  for (const [ten, kieu] of Object.entries(cot)) if (!co.has(ten)) db.exec(`ALTER TABLE ${bang} ADD COLUMN ${ten} ${kieu}`);
}
/** Luật chưa có mã thì lấy số kế tiếp, không dùng lại mã của luật khác. */
export function danhMa(ds) { let n = Math.max(0, ...ds.map((l) => l.id ?? 0)); return ds.map((l) => ({ ...l, id: l.id ?? ++n })); }

/** khiDoi(loai, hoiThoaiId): TIN khi có tin, HOI_THOAI khi trạng thái, thẻ hoặc quyền đổi. */
export function moKho(duong, { now = Date.now, khiDoi = () => {} } = {}) {
  const db = new DatabaseSync(duong); db.exec(LUOC_DO); themCot(db, 'hoi_thoai', COT_HOI_THOAI); themCot(db, 'tin', COT_TIN);
  db.exec('INSERT OR IGNORE INTO the (ten) SELECT DISTINCT j.value FROM hoi_thoai h, json_each(h.the) j');
  const dem = new Map(); const cau = (sql) => { let c = dem.get(sql); if (!c) { c = db.prepare(sql); dem.set(sql, c); } return c; };
  const gd = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const raHt = (c) => (c ? {
    id: c.id, kenh: c.kenh, accountId: c.account_id, threadId: c.thread_id, tenKhach: c.ten_khach, cheDo: c.che_do, epoch: c.epoch, daXuLy: c.da_xu_ly,
    cho: c.cho_luc ? { luc: c.cho_luc, lyDo: c.cho_ly_do, daBao: !!c.cho_da_bao } : null, the: JSON.parse(c.the), taoLuc: c.tao_luc, tinCuoi: c.tin_cuoi,
    trangThai: c.trang_thai, anDen: c.an_den, chuaDoc: c.chua_doc, nhan: !!c.nhan,
  } : null);
  const raTin = (t) => ({ id: t.id, huong: t.huong, nguon: t.nguon, chu: t.chu, dinhKem: t.dinh_kem ? JSON.parse(t.dinh_kem) : null, luc: t.luc });
  const doc = (id) => raHt(cau('SELECT * FROM hoi_thoai WHERE id = ?').get(id));
  const ghiTin = ({ id, huong, nguon, chu, dinhKem = null, ngoaiId = null, noiBo = false, traLoi = null, vet = null }) => {
    const r = cau('INSERT OR IGNORE INTO tin (hoi_thoai_id, huong, nguon, chu, dinh_kem, ngoai_id, luc, noi_bo, tra_loi, vet) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, huong, nguon, chu, dinhKem ? JSON.stringify(dinhKem) : null, ngoaiId, now(), noiBo ? 1 : 0, traLoi, vet ? JSON.stringify(vet) : null);
    if (!r.changes) return null;
    if (!noiBo) cau('UPDATE hoi_thoai SET tin_cuoi = ? WHERE id = ?').run(now(), id);
    khiDoi('TIN', id);
    return Number(r.lastInsertRowid);
  };
  /** nguoi = nhân viên làm; false = Agent hoặc máy chủ làm. */
  const ghiNhatKy = (id, loai, chiTiet = null, nguoi = false) => {
    cau('INSERT INTO nhat_ky (hoi_thoai_id, loai, nguoi, chi_tiet, luc) VALUES (?, ?, ?, ?, ?)').run(id, loai, nguoi ? 1 : 0, chiTiet ? JSON.stringify(chiTiet) : null, now());
    khiDoi('HOI_THOAI', id);
  };
  const datTrangThai = (id, trangThai, { anDen = null, nguoi = false } = {}) => {
    cau(`UPDATE hoi_thoai SET trang_thai = ?, an_den = ?${trangThai === 'CLOSED' ? `, moc_cho = ${TIN_MOI_NHAT}` : ''} WHERE id = ?`).run(trangThai, anDen, id);
    ghiNhatKy(id, 'trang-thai', { den: trangThai, ...(anDen ? { den_luc: new Date(anDen).toISOString() } : {}) }, nguoi);
  };
  const datCauHinh = (khoa, v) => { cau('INSERT INTO cau_hinh (khoa, gia_tri) VALUES (?, ?) ON CONFLICT (khoa) DO UPDATE SET gia_tri = excluded.gia_tri').run(khoa, JSON.stringify(v)); };
  /** Mỗi lần lưu bộ luật là một phiên bản, quay lại được. Trả số phiên bản. */
  const ghiLuat = (luat, { ghiChu = null, nguoi = false } = {}) => {
    const { lastInsertRowid } = cau('INSERT INTO luat_ban (luat, ghi_chu, nguoi, luc) VALUES (?, ?, ?, ?)').run(JSON.stringify(luat), ghiChu, nguoi ? 1 : 0, now());
    datCauHinh('luat', luat); return Number(lastInsertRowid);
  };
  const docCauHinh = (khoa, macDinh = null) => { const r = cau('SELECT gia_tri FROM cau_hinh WHERE khoa = ?').get(khoa); return r ? JSON.parse(r.gia_tri) : macDinh; };
  const soLuat = () => cau('SELECT max(so) AS so FROM luat_ban').get().so;
  if (soLuat() === null && docCauHinh('luat')) ghiLuat(docCauHinh('luat'));

  return {
    db, cau, gd, doc, raHt, raTin, ghiTin, ghiNhatKy, datTrangThai, ghiLuat, soLuat, docCauHinh,
    dong: () => db.close(),
    taoPhienWeb(tenKhach = null) {
      const token = randomBytes(24).toString('base64url');
      const r = cau("INSERT INTO hoi_thoai (kenh, bam_token, ten_khach, tao_luc, tin_cuoi) VALUES ('WEB_CHAT', ?, ?, ?, ?)").run(bam(token), tenKhach, now(), now());
      return { id: Number(r.lastInsertRowid), token };
    },
    theoToken: (token) => raHt(cau('SELECT * FROM hoi_thoai WHERE bam_token = ?').get(bam(String(token)))),
    theoKenh({ kenh, accountId, threadId, tenKhach = null }) {
      cau('INSERT OR IGNORE INTO hoi_thoai (kenh, account_id, thread_id, ten_khach, tao_luc, tin_cuoi) VALUES (?, ?, ?, ?, ?, ?)').run(kenh, accountId, threadId, tenKhach, now(), now());
      return raHt(cau('SELECT * FROM hoi_thoai WHERE account_id = ? AND thread_id = ?').get(accountId, threadId));
    },
    /** Khách nhắn lại thì hội thoại đã đóng hoặc đang tạm ẩn được mở ra. */
    tinVao: ({ id, chu, dinhKem, ngoaiId }) => gd(() => {
      const ma = ghiTin({ id, huong: 'IN', nguon: 'KHACH', chu, dinhKem, ngoaiId }); if (!ma) return null;
      cau('UPDATE hoi_thoai SET chua_doc = chua_doc + 1 WHERE id = ?').run(id); if (doc(id).trangThai !== 'OPEN') datTrangThai(id, 'OPEN');
      return ma;
    }),
    /** Agent chỉ ghi được khi hội thoại còn AUTO và chưa ai đổi chế độ kể từ lúc lượt bắt đầu. Trả mã tin, hoặc null khi đã mất quyền. */
    tinAgent: ({ id, epoch, chu, denTin, daBao = false, vet = null }) => gd(() => {
      const c = doc(id); if (!c || c.cheDo !== 'AUTO' || c.epoch !== epoch) return null;
      cau('UPDATE hoi_thoai SET da_xu_ly = max(da_xu_ly, ?), cho_da_bao = CASE WHEN ? THEN 1 ELSE cho_da_bao END WHERE id = ?').run(denTin, daBao ? 1 : 0, id);
      return ghiTin({ id, huong: 'OUT', nguon: 'AGENT', chu, vet });
    }),
    /** Người gửi tin thì Agent dừng ở hội thoại đó cho tới khi có người trả lại quyền. */
    tinNguoi: ({ id, chu, ngoaiId, traLoi }) => gd(() => {
      const truoc = doc(id)?.cheDo; const ma = ghiTin({ id, huong: 'OUT', nguon: 'NGUOI', chu, ngoaiId, traLoi }); if (!ma) return null;
      cau(`UPDATE hoi_thoai SET che_do = 'HUMAN', epoch = epoch + 1, ${HET_CHO}, chua_doc = 0, nhan = 1 WHERE id = ?`).run(id);
      if (truoc === 'HUMAN') ghiNhatKy(id, 'tra-loi', null, true); else ghiNhatKy(id, 'agent-che-do', { den: 'HUMAN' }, true);
      return ma;
    }),
    /** Trả lại cho Agent thì tin cũ coi như đã xong: Agent chỉ trả lời tin tới sau đó. */
    datCheDo: (id, cheDo) => gd(() => {
      const r = cau(`UPDATE hoi_thoai SET che_do = ?, epoch = epoch + 1, ${HET_CHO}, da_xu_ly = ${TIN_MOI_NHAT}${cheDo === 'AUTO' ? `, nhan = 0, moc_cho = ${TIN_MOI_NHAT}` : ''} WHERE id = ?`).run(cheDo, id);
      if (r.changes) ghiNhatKy(id, 'agent-che-do', { den: cheDo }, true); return r.changes === 1;
    }),
    xongLuot: (id, denTin) => { cau('UPDATE hoi_thoai SET da_xu_ly = max(da_xu_ly, ?) WHERE id = ?').run(denTin, id); },
    choNguoi: (id, lyDo, { daBao = false } = {}) => gd(() => {
      const c = doc(id); if (c?.cheDo !== 'AUTO') return; if (!c.cho) ghiNhatKy(id, 'tro-ly', { congCu: ['chuyen_nhan_vien'], daGui: true });
      cau('UPDATE hoi_thoai SET cho_ly_do = coalesce(cho_ly_do, ?), cho_da_bao = CASE WHEN cho_luc IS NULL THEN ? ELSE cho_da_bao END, cho_luc = coalesce(cho_luc, ?) WHERE id = ?').run(lyDo, daBao ? 1 : 0, new Date(now()).toISOString(), id);
    }),
    ganThe: (id, ten, { nguoi = false } = {}) => gd(() => {
      const c = doc(id); if (!c) return; const the = [...new Set([...c.the, ...ten])].slice(0, 20); const moi = the.filter((t) => !c.the.includes(t)); if (!moi.length) return;
      cau('UPDATE hoi_thoai SET the = ? WHERE id = ?').run(JSON.stringify(the), id);
      for (const t of moi) { cau('INSERT OR IGNORE INTO the (ten) VALUES (?)').run(t); ghiNhatKy(id, 'tag-add', { tagId: cau('SELECT id FROM the WHERE ten = ?').get(t).id }, nguoi); }
    }),
    khachTiemNang: ({ id, ten = null, sdt = null, email = null, nhuCau }) => { cau('INSERT INTO khach_tiem_nang (hoi_thoai_id, ten, sdt, email, nhu_cau, luc) VALUES (?, ?, ?, ?, ?, ?)').run(id, ten, sdt, email, nhuCau, now()); khiDoi('HOI_THOAI', id); },
    dsKhach: () => cau('SELECT id, hoi_thoai_id AS hoiThoaiId, ten, sdt, email, nhu_cau AS nhuCau, luc FROM khach_tiem_nang ORDER BY id DESC LIMIT 200').all().map((x) => ({ ...x })),
    docQuyTrinh: (id) => { const r = cau('SELECT tt FROM quy_trinh WHERE hoi_thoai_id = ?').get(id); return r ? JSON.parse(r.tt) : null; },
    ghiQuyTrinh: (id, tt) => { cau('INSERT INTO quy_trinh (hoi_thoai_id, tt) VALUES (?, ?) ON CONFLICT (hoi_thoai_id) DO UPDATE SET tt = excluded.tt').run(id, JSON.stringify(tt)); },
    boQuyTrinh: (id) => { cau('DELETE FROM quy_trinh WHERE hoi_thoai_id = ?').run(id); },

    dsTin: (id, { sau = 0, cuoi = 200 } = {}) => cau('SELECT * FROM (SELECT * FROM tin WHERE hoi_thoai_id = ? AND id > ? AND noi_bo = 0 ORDER BY id DESC LIMIT ?) ORDER BY id').all(id, sau, cuoi).map(raTin),
    dsHoiThoai: () => cau('SELECT * FROM hoi_thoai ORDER BY (cho_luc IS NULL), tin_cuoi DESC LIMIT 200').all().map(raHt),
    dangDo: () => cau("SELECT id FROM hoi_thoai h WHERE che_do = 'AUTO' AND EXISTS (SELECT 1 FROM tin t WHERE t.hoi_thoai_id = h.id AND t.huong = 'IN' AND t.id > h.da_xu_ly)").all().map((x) => x.id),
    tinAgentChuaGiao: (id) => cau("SELECT id FROM tin WHERE hoi_thoai_id = ? AND nguon = 'AGENT' ORDER BY id DESC LIMIT 20").all(id).map((x) => x.id),
    ghiCauHinh: (khoa, v, o) => { if (khoa === 'luat') ghiLuat(v, o); else datCauHinh(khoa, v); },
  };
}
