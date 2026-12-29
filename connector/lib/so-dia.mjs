// Sổ trên đĩa của Connector (SQLite, WAL, synchronous=FULL: giao dịch xong là đã xuống đĩa).
// Khoá độc quyền cả vòng đời: hai tiến trình không dùng chung một sổ được, nên không gửi đôi.
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { taoHop } from './bi-mat.mjs';
import { bam } from '../../api/lib/connector/giao-thuc.mjs';

const GIU_VIEC_MS = 7 * 24 * 3600_000;
const LUOC_DO = `
CREATE TABLE IF NOT EXISTS cau_hinh (k TEXT PRIMARY KEY, v BLOB NOT NULL) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS nick (account_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL, den INTEGER NOT NULL, seq INTEGER NOT NULL DEFAULT 0) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS su_kien (id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, account_id TEXT NOT NULL, epoch INTEGER NOT NULL, seq INTEGER NOT NULL,
  luc INTEGER NOT NULL, loai TEXT NOT NULL, tre INTEGER NOT NULL DEFAULT 0, co INTEGER NOT NULL, than BLOB NOT NULL, hong TEXT) STRICT;
CREATE TABLE IF NOT EXISTS viec (command_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, epoch INTEGER NOT NULL, loai TEXT NOT NULL, than BLOB, het_han INTEGER NOT NULL,
  trang_thai TEXT NOT NULL, ma_tin TEXT, loi TEXT, da_bao INTEGER NOT NULL DEFAULT 0, thu_tu INTEGER NOT NULL, luc INTEGER NOT NULL) STRICT, WITHOUT ROWID;`;

export function moSo({ duong, biMat, now = Date.now }) {
  const db = new DatabaseSync(duong, { timeout: 0 });
  try {
    db.exec('PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON;');
    db.exec(`BEGIN IMMEDIATE; ${LUOC_DO} COMMIT;`);
  } catch (e) {
    db.close();
    if (/locked|busy/i.test(e.message)) throw new Error('DANG_CHAY: một Connector khác đang dùng thư mục dữ liệu này');
    throw e;
  }
  const cau = new Map();
  const c = (sql) => { let s = cau.get(sql); if (!s) { s = db.prepare(sql); cau.set(sql, s); } return s; };
  const gd = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* đã lùi */ } throw e; }
  };
  const doc = (k) => c('SELECT v FROM cau_hinh WHERE k = ?').get(k)?.v ?? null;
  const ghi = (k, v) => c('INSERT INTO cau_hinh (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v').run(k, v);

  let muoi = doc('muoi');
  if (!muoi) { muoi = randomBytes(16); ghi('muoi', muoi); }
  const hop = taoHop(biMat, muoi);
  const thu = doc('kiem');
  if (!thu) ghi('kiem', hop.dong('ok', 'kiem'));
  else { try { hop.mo(thu, 'kiem'); } catch { db.close(); throw new Error('SAI_KHOA: khoá không mở được dữ liệu trong thư mục này'); } }

  return {
    docMay() { const v = doc('may'); return v ? JSON.parse(hop.mo(v, 'may')) : null; },
    ghiMay(m) { ghi('may', hop.dong(JSON.stringify(m), 'may')); },
    /** Chỗ bộ nối giữ phiên đăng nhập của một nick, mã hoá như mọi thứ khác. */
    khoNick(accountId) {
      const k = `nick:${accountId}`;
      return { doc() { const v = doc(k); return v ? JSON.parse(hop.mo(v, k)) : null; }, ghi(v) { ghi(k, hop.dong(JSON.stringify(v), k)); } };
    },
    boPhienNick() { c("DELETE FROM cau_hinh WHERE k LIKE 'nick:%'").run(); },

    dsNick: () => c('SELECT account_id, epoch, den FROM nick').all().map((r) => ({ accountId: r.account_id, epoch: r.epoch, den: r.den })),
    ghiQuyen(accountId, epoch, den) {
      c('INSERT INTO nick (account_id, epoch, den) VALUES (?, ?, ?) ON CONFLICT (account_id) DO UPDATE SET epoch = excluded.epoch, den = excluded.den').run(accountId, epoch, Math.round(den));
    },

    /** Trả về nghĩa là đã nằm trên đĩa. Tin nền tảng giao lại cho cùng event_id nên không thành hai. */
    ghiSuKien({ accountId, epoch, loai, luc, data, tre }) {
      const ma = data?.message?.id ?? data?.batch_id;
      const eventId = ma ? bam(`${accountId}|${loai}|${ma}`).slice(0, 40) : randomBytes(20).toString('hex');
      const chu = JSON.stringify(data);
      return gd(() => {
        if (c('SELECT 1 FROM su_kien WHERE event_id = ?').get(eventId)) return { eventId, moi: false };
        const { seq } = c('UPDATE nick SET seq = seq + 1 WHERE account_id = ? RETURNING seq').get(accountId);
        c('INSERT INTO su_kien (event_id, account_id, epoch, seq, luc, loai, tre, co, than) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(eventId, accountId, epoch, seq, Number.isFinite(luc) ? Math.round(luc) : now(), loai, tre ? 1 : 0, Buffer.byteLength(chu), hop.dong(chu, eventId));
        return { eventId, moi: true };
      });
    },
    laySuKien(toiDa, toiDaByte) {
      const ra = []; let co = 0;
      for (const r of c('SELECT * FROM su_kien WHERE hong IS NULL ORDER BY id LIMIT ?').all(toiDa)) {
        co += r.co + 400;
        if (ra.length && co > toiDaByte) break;
        ra.push({
          event_id: r.event_id, account_id: r.account_id, lease_epoch: r.epoch, seq: r.seq, type: r.loai, occurred_at: new Date(r.luc).toISOString(),
          ...(r.tre ? { late: true } : {}), data: JSON.parse(hop.mo(r.than, r.event_id)),
        });
      }
      return ra;
    },
    /** Chỉ gọi khi máy chủ đã trả đúng event_id trong `saved`. */
    xoaSuKien(ids) { gd(() => { for (const id of ids) c('DELETE FROM su_kien WHERE event_id = ?').run(id); }); },
    /** Máy chủ từ chối hẳn: giữ lại trên đĩa để tra, không gửi nữa. */
    hongSuKien(id, ma) { c('UPDATE su_kien SET hong = ? WHERE event_id = ?').run(ma, id); },
    danhDauTre: (accountId) => Number(c('UPDATE su_kien SET tre = 1 WHERE account_id = ? AND tre = 0').run(accountId).changes),

    /** Ghi command_id trước khi làm gì khác. Việc đã từng tới thì trả trạng thái đang có, và báo lại kết quả cũ. */
    nhanViec(v) {
      return gd(() => {
        const co = c('SELECT trang_thai FROM viec WHERE command_id = ?').get(v.command_id);
        if (co) {
          if (['SENT', 'FAILED', 'UNKNOWN'].includes(co.trang_thai)) c('UPDATE viec SET da_bao = 0, epoch = ? WHERE command_id = ?').run(v.lease_epoch, v.command_id);
          return co.trang_thai;
        }
        c("INSERT INTO viec (command_id, account_id, epoch, loai, than, het_han, trang_thai, thu_tu, luc) VALUES (?, ?, ?, ?, ?, ?, 'NHAN', (SELECT COALESCE(MAX(thu_tu), 0) + 1 FROM viec), ?)")
          .run(v.command_id, v.account_id, v.lease_epoch, v.type, hop.dong(JSON.stringify(v.payload), v.command_id), Date.parse(v.expires_at), now());
        return 'MOI';
      });
    },
    viecKe(accountId) {
      const r = c("SELECT * FROM viec WHERE account_id = ? AND trang_thai = 'NHAN' ORDER BY thu_tu LIMIT 1").get(accountId);
      return r ? { id: r.command_id, accountId, epoch: r.epoch, loai: r.loai, payload: JSON.parse(hop.mo(r.than, r.command_id)), hetHan: r.het_han } : null;
    },
    /** Xuống đĩa TRƯỚC khi chạm nền tảng: chết sau mốc này thì lượt sau coi là không rõ, không gửi lại. */
    batDauGui: (id) => Number(c("UPDATE viec SET trang_thai = 'DANG_GUI', luc = ? WHERE command_id = ? AND trang_thai = 'NHAN'").run(now(), id).changes) === 1,
    xongViec: (id, trangThai, { maTin = null, loi = null } = {}) =>
      Number(c("UPDATE viec SET trang_thai = ?, ma_tin = ?, loi = ?, da_bao = 0, than = NULL, luc = ? WHERE command_id = ? AND trang_thai IN ('NHAN', 'DANG_GUI')").run(trangThai, maTin, loi, now(), id).changes) === 1,
    boViec(id, loi) { c("UPDATE viec SET trang_thai = 'BO', loi = ?, da_bao = 1, than = NULL, luc = ? WHERE command_id = ? AND trang_thai = 'NHAN'").run(loi, now(), id); },
    chuaBao: (toiDa) => c("SELECT * FROM viec WHERE da_bao = 0 AND trang_thai IN ('SENT', 'FAILED', 'UNKNOWN') ORDER BY thu_tu LIMIT ?").all(toiDa).map((r) => ({
      command_id: r.command_id, account_id: r.account_id, lease_epoch: r.epoch, status: r.trang_thai, ...(r.ma_tin ? { platform_message_id: r.ma_tin } : {}), ...(r.loi ? { error: r.loi } : {}),
    })),
    daBao(ids) { gd(() => { for (const id of ids) c('UPDATE viec SET da_bao = 1 WHERE command_id = ?').run(id); }); },

    /** Sau khi mở lại: việc đang gửi dở là không rõ kết quả; quyền quá hạn trong lúc tắt thì tin còn lại là tin trễ. */
    khoiPhuc() {
      return gd(() => {
        const khongRo = Number(c("UPDATE viec SET trang_thai = 'UNKNOWN', loi = 'PROCESS_DIED', da_bao = 0, than = NULL WHERE trang_thai = 'DANG_GUI'").run().changes);
        const tre = Number(c('UPDATE su_kien SET tre = 1 WHERE tre = 0 AND account_id IN (SELECT account_id FROM nick WHERE den <= ?)').run(Math.round(now())).changes);
        c('DELETE FROM viec WHERE da_bao = 1 AND luc < ?').run(now() - GIU_VIEC_MS);
        return { khongRo, tre };
      });
    },
    dem() {
      const s = c('SELECT COUNT(*) FILTER (WHERE hong IS NULL) AS cho, COUNT(*) FILTER (WHERE hong IS NOT NULL) AS hong FROM su_kien').get();
      const v = c("SELECT COUNT(*) FILTER (WHERE trang_thai = 'NHAN') AS cho, COUNT(*) FILTER (WHERE trang_thai = 'UNKNOWN') AS khongRo, COUNT(*) FILTER (WHERE da_bao = 0 AND trang_thai <> 'NHAN') AS chuaBao FROM viec").get();
      return { suKienCho: s.cho, suKienHong: s.hong, viecCho: v.cho, viecKhongRo: v.khongRo, viecChuaBao: v.chuaBao };
    },
    dong() { db.close(); },
  };
}
