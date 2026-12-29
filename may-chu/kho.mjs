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
CREATE TABLE IF NOT EXISTS khach_tiem_nang (id INTEGER PRIMARY KEY AUTOINCREMENT, hoi_thoai_id INTEGER NOT NULL REFERENCES hoi_thoai (id) ON DELETE CASCADE, ten TEXT, sdt TEXT, email TEXT, nhu_cau TEXT NOT NULL, luc INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS cau_hinh (khoa TEXT PRIMARY KEY, gia_tri TEXT NOT NULL) WITHOUT ROWID;
`;
const bam = (s) => createHash('sha256').update(s).digest('hex');

export function moKho(duong, { now = Date.now } = {}) {
  const db = new DatabaseSync(duong); db.exec(LUOC_DO);
  const dem = new Map(); const cau = (sql) => { let c = dem.get(sql); if (!c) { c = db.prepare(sql); dem.set(sql, c); } return c; };
  const gd = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const raHt = (c) => (c ? {
    id: c.id, kenh: c.kenh, accountId: c.account_id, threadId: c.thread_id, tenKhach: c.ten_khach, cheDo: c.che_do, epoch: c.epoch, daXuLy: c.da_xu_ly,
    cho: c.cho_luc ? { luc: c.cho_luc, lyDo: c.cho_ly_do, daBao: !!c.cho_da_bao } : null, the: JSON.parse(c.the), taoLuc: c.tao_luc, tinCuoi: c.tin_cuoi,
  } : null);
  const raTin = (t) => ({ id: t.id, huong: t.huong, nguon: t.nguon, chu: t.chu, dinhKem: t.dinh_kem ? JSON.parse(t.dinh_kem) : null, luc: t.luc });
  const doc = (id) => raHt(cau('SELECT * FROM hoi_thoai WHERE id = ?').get(id));
  const ghiTin = ({ id, huong, nguon, chu, dinhKem = null, ngoaiId = null }) => {
    const r = cau('INSERT OR IGNORE INTO tin (hoi_thoai_id, huong, nguon, chu, dinh_kem, ngoai_id, luc) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, huong, nguon, chu, dinhKem ? JSON.stringify(dinhKem) : null, ngoaiId, now());
    if (!r.changes) return null;
    cau('UPDATE hoi_thoai SET tin_cuoi = ? WHERE id = ?').run(now(), id);
    return Number(r.lastInsertRowid);
  };

  return {
    db, doc,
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
    tinVao: ({ id, chu, dinhKem, ngoaiId }) => gd(() => ghiTin({ id, huong: 'IN', nguon: 'KHACH', chu, dinhKem, ngoaiId })),
    /** Agent chỉ ghi được khi hội thoại còn AUTO và chưa ai đổi chế độ kể từ lúc lượt bắt đầu. Trả mã tin, hoặc null khi đã mất quyền. */
    tinAgent: ({ id, epoch, chu, denTin, daBao = false }) => gd(() => {
      const c = doc(id); if (!c || c.cheDo !== 'AUTO' || c.epoch !== epoch) return null;
      cau('UPDATE hoi_thoai SET da_xu_ly = max(da_xu_ly, ?), cho_da_bao = CASE WHEN ? THEN 1 ELSE cho_da_bao END WHERE id = ?').run(denTin, daBao ? 1 : 0, id);
      return ghiTin({ id, huong: 'OUT', nguon: 'AGENT', chu });
    }),
    /** Người gửi tin thì Agent dừng ở hội thoại đó cho tới khi có người trả lại quyền. */
    tinNguoi: ({ id, chu, ngoaiId }) => gd(() => {
      const ma = ghiTin({ id, huong: 'OUT', nguon: 'NGUOI', chu, ngoaiId }); if (ma) cau("UPDATE hoi_thoai SET che_do = 'HUMAN', epoch = epoch + 1, cho_luc = NULL, cho_ly_do = NULL, cho_da_bao = 0 WHERE id = ?").run(id);
      return ma;
    }),
    /** Trả lại cho Agent thì tin cũ coi như đã xong: Agent chỉ trả lời tin tới sau đó. */
    datCheDo: (id, cheDo) => gd(() => cau('UPDATE hoi_thoai SET che_do = ?, epoch = epoch + 1, cho_luc = NULL, cho_ly_do = NULL, cho_da_bao = 0, da_xu_ly = coalesce((SELECT max(id) FROM tin WHERE hoi_thoai_id = hoi_thoai.id), 0) WHERE id = ?').run(cheDo, id).changes === 1),
    xongLuot: (id, denTin) => { cau('UPDATE hoi_thoai SET da_xu_ly = max(da_xu_ly, ?) WHERE id = ?').run(denTin, id); },
    choNguoi: (id, lyDo, { daBao = false } = {}) => { cau('UPDATE hoi_thoai SET cho_ly_do = coalesce(cho_ly_do, ?), cho_da_bao = CASE WHEN cho_luc IS NULL THEN ? ELSE cho_da_bao END, cho_luc = coalesce(cho_luc, ?) WHERE id = ? AND che_do = ?').run(lyDo, daBao ? 1 : 0, new Date(now()).toISOString(), id, 'AUTO'); },
    ganThe: (id, ten) => gd(() => { const c = doc(id); if (c) cau('UPDATE hoi_thoai SET the = ? WHERE id = ?').run(JSON.stringify([...new Set([...c.the, ...ten])].slice(0, 20)), id); }),
    khachTiemNang: ({ id, ten = null, sdt = null, email = null, nhuCau }) => { cau('INSERT INTO khach_tiem_nang (hoi_thoai_id, ten, sdt, email, nhu_cau, luc) VALUES (?, ?, ?, ?, ?, ?)').run(id, ten, sdt, email, nhuCau, now()); },
    dsKhach: () => cau('SELECT id, hoi_thoai_id AS hoiThoaiId, ten, sdt, email, nhu_cau AS nhuCau, luc FROM khach_tiem_nang ORDER BY id DESC LIMIT 200').all().map((x) => ({ ...x })),

    dsTin: (id, { sau = 0, cuoi = 200 } = {}) => cau('SELECT * FROM (SELECT * FROM tin WHERE hoi_thoai_id = ? AND id > ? ORDER BY id DESC LIMIT ?) ORDER BY id').all(id, sau, cuoi).map(raTin),
    dsHoiThoai: () => cau('SELECT * FROM hoi_thoai ORDER BY (cho_luc IS NULL), tin_cuoi DESC LIMIT 200').all().map(raHt),
    dangDo: () => cau("SELECT id FROM hoi_thoai h WHERE che_do = 'AUTO' AND EXISTS (SELECT 1 FROM tin t WHERE t.hoi_thoai_id = h.id AND t.huong = 'IN' AND t.id > h.da_xu_ly)").all().map((x) => x.id),
    tinAgentChuaGiao: (id) => cau("SELECT id FROM tin WHERE hoi_thoai_id = ? AND nguon = 'AGENT' ORDER BY id DESC LIMIT 20").all(id).map((x) => x.id),
    docCauHinh(khoa, macDinh = null) { const r = cau('SELECT gia_tri FROM cau_hinh WHERE khoa = ?').get(khoa); return r ? JSON.parse(r.gia_tri) : macDinh; },
    ghiCauHinh: (khoa, v) => { cau('INSERT INTO cau_hinh (khoa, gia_tri) VALUES (?, ?) ON CONFLICT (khoa) DO UPDATE SET gia_tri = excluded.gia_tri').run(khoa, JSON.stringify(v)); },
  };
}
