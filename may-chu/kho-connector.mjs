// Kho SQLite cho giao thức Connector v1, cùng hợp đồng với api/lib/connector/kho-bo-nho.mjs. Mỗi hàm là một giao dịch.
import { CHO_ACK_MS, CHO_XAC_NHAN_MS, CUA_SO_VONG_MS, GIAO_LAI_MS, chuanChu, trangThaiSauAck, vanTay } from '../api/lib/connector/giao-thuc.mjs';
import { GIU_XU_LY_MS, TOI_DA_LAN_THU } from '../api/lib/connector/kho-bo-nho.mjs';
import { themCot } from './kho.mjs';

const GIU_SU_KIEN_MS = 30 * 24 * 3600_000;
const LUOC_DO = `
CREATE TABLE IF NOT EXISTS cn_ma_ghep (id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL, user_id TEXT NOT NULL, bam_ma TEXT NOT NULL, het_han INTEGER NOT NULL, dung_luc INTEGER);
CREATE TABLE IF NOT EXISTS cn_may (id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, khoa_cong_khai TEXT NOT NULL UNIQUE, ten TEXT NOT NULL, os TEXT NOT NULL, phien_ban TEXT NOT NULL, trang_thai TEXT NOT NULL, tao_luc INTEGER NOT NULL, nhip_luc INTEGER, kha_nang TEXT NOT NULL DEFAULT '[]');
CREATE TABLE IF NOT EXISTS cn_nonce (device_id INTEGER NOT NULL, nonce TEXT NOT NULL, het_han INTEGER NOT NULL, PRIMARY KEY (device_id, nonce)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cn_tai_khoan (id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, channel_id INTEGER, nen_tang TEXT NOT NULL, ten TEXT, bat INTEGER NOT NULL DEFAULT 0, device_id INTEGER, epoch INTEGER NOT NULL DEFAULT 0, het_han INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS cn_quyen (account_id INTEGER NOT NULL, epoch INTEGER NOT NULL, device_id INTEGER NOT NULL, PRIMARY KEY (account_id, epoch)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cn_su_kien (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, event_id TEXT NOT NULL, sk TEXT, xong INTEGER NOT NULL DEFAULT 0, lan_thu INTEGER NOT NULL DEFAULT 0, giu_den INTEGER NOT NULL DEFAULT 0, luc INTEGER NOT NULL, loi TEXT, UNIQUE (account_id, event_id));
CREATE INDEX IF NOT EXISTS cn_su_kien_cho ON cn_su_kien (giu_den) WHERE xong = 0;
CREATE TABLE IF NOT EXISTS cn_viec (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, het_han INTEGER NOT NULL, khoa TEXT NOT NULL UNIQUE, trang_thai TEXT NOT NULL DEFAULT 'PENDING', epoch INTEGER, giao_luc INTEGER, lan_dau_luc INTEGER, ma_tin TEXT, loi TEXT);
CREATE INDEX IF NOT EXISTS cn_viec_mo ON cn_viec (account_id, trang_thai, id);
CREATE TABLE IF NOT EXISTS cn_tep (ma TEXT PRIMARY KEY, tenant_id INTEGER NOT NULL, device_id INTEGER NOT NULL, url TEXT NOT NULL, het_han INTEGER NOT NULL) WITHOUT ROWID;
`;

export function taoKhoConnector(db, { giaoLaiMs = GIAO_LAI_MS, tenantHoatDong = () => true } = {}) {
  db.exec(LUOC_DO); themCot(db, 'cn_tai_khoan', { phien: 'TEXT', phien_tt: 'INTEGER NOT NULL DEFAULT 0', qr: 'TEXT', qr_tt: 'INTEGER NOT NULL DEFAULT 0' });
  const dem = new Map();
  const cau = (sql) => { let c = dem.get(sql); if (!c) { c = db.prepare(sql); dem.set(sql, c); } return c; };
  const mot = (sql, ...a) => cau(sql).get(...a); const nhieu = (sql, ...a) => cau(sql).all(...a); const chay = (sql, ...a) => cau(sql).run(...a);
  /** Bọc một hàm đồng bộ thành giao dịch; ném thì trả lại nguyên trạng. */
  const gd = (fn) => async (...a) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(...a); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

  const raMay = (d) => ({ id: d.id, tenantId: d.tenant_id, khoaCongKhai: d.khoa_cong_khai, ten: d.ten, os: d.os, phienBan: d.phien_ban, trangThai: d.trang_thai, taoLuc: d.tao_luc, nhipLuc: d.nhip_luc, khaNang: JSON.parse(d.kha_nang) });
  const raTk = (t) => ({ id: t.id, tenantId: t.tenant_id, channelId: t.channel_id, nenTang: t.nen_tang, ten: t.ten, bat: !!t.bat, deviceId: t.device_id, epoch: t.epoch, hetHan: t.het_han, phien: t.phien ? JSON.parse(t.phien) : null, qr: t.qr ? JSON.parse(t.qr) : null });
  const raViec = (v) => ({ id: v.id, accountId: v.account_id, type: v.type, payload: JSON.parse(v.payload), hetHan: v.het_han, khoa: v.khoa, trangThai: v.trang_thai, epoch: v.epoch, giaoLuc: v.giao_luc, lanDauLuc: v.lan_dau_luc, maTin: v.ma_tin, loi: v.loi });
  const cuaDn = (accountId, tenantId) => { const t = mot('SELECT * FROM cn_tai_khoan WHERE id = ? AND tenant_id = ?', accountId, tenantId); return t ? raTk(t) : null; };
  const dangGiu = (t, deviceId, epoch) => t.deviceId === deviceId && t.epoch === epoch;
  const boQuyen = (accountId) => {
    chay('UPDATE cn_tai_khoan SET device_id = NULL, het_han = 0 WHERE id = ?', accountId);
    chay("UPDATE cn_viec SET trang_thai = 'UNKNOWN' WHERE account_id = ? AND trang_thai = 'DELIVERED'", accountId);
  };
  const mayHoatDong = (id) => mot('SELECT trang_thai FROM cn_may WHERE id = ?', id)?.trang_thai === 'ACTIVE';

  return {
    taoMaGhep: gd(({ tenantId, userId, bamMa, now, hetHan }) => {
      if (mot('SELECT 1 x FROM cn_ma_ghep WHERE bam_ma = ? AND dung_luc IS NULL AND het_han > ?', bamMa, now)) return false;
      chay('UPDATE cn_ma_ghep SET het_han = min(het_han, ?) WHERE tenant_id = ? AND user_id = ? AND dung_luc IS NULL', now, tenantId, userId);
      chay('INSERT INTO cn_ma_ghep (tenant_id, user_id, bam_ma, het_han) VALUES (?, ?, ?, ?)', tenantId, userId, bamMa, hetHan);
      return true;
    }),
    ghepMay: gd(({ bamMa, now, may: m }) => {
      const c = mot('SELECT id, tenant_id FROM cn_ma_ghep WHERE bam_ma = ? AND dung_luc IS NULL AND het_han > ?', bamMa, now);
      if (!c) return { loi: 'BAD_CODE' };
      if (mot('SELECT 1 x FROM cn_may WHERE khoa_cong_khai = ?', m.khoaCongKhai)) return { loi: 'DEVICE_EXISTS' };
      chay('UPDATE cn_ma_ghep SET dung_luc = ? WHERE id = ?', now, c.id);
      const r = chay("INSERT INTO cn_may (tenant_id, khoa_cong_khai, ten, os, phien_ban, trang_thai, tao_luc) VALUES (?, ?, ?, ?, ?, 'PENDING', ?)", c.tenant_id, m.khoaCongKhai, m.ten, m.os, m.phienBan, now);
      return { deviceId: Number(r.lastInsertRowid) };
    }),
    xacNhanMay: gd(({ tenantId, deviceId, vanTay: vt, now }) => {
      const d = mot('SELECT * FROM cn_may WHERE id = ? AND tenant_id = ?', deviceId, tenantId);
      if (!d || d.trang_thai !== 'PENDING' || now - d.tao_luc > CHO_XAC_NHAN_MS || vanTay(d.khoa_cong_khai) !== vt) return false;
      chay("UPDATE cn_may SET trang_thai = 'ACTIVE' WHERE id = ?", deviceId);
      return true;
    }),
    thuHoiMay: gd(({ tenantId, deviceId }) => {
      if (!chay("UPDATE cn_may SET trang_thai = 'REVOKED' WHERE id = ? AND tenant_id = ? AND trang_thai <> 'REVOKED'", deviceId, tenantId).changes) return false;
      for (const t of nhieu('SELECT id FROM cn_tai_khoan WHERE device_id = ?', deviceId)) boQuyen(t.id);
      return true;
    }),
    async dsMay(tenantId) { return nhieu('SELECT * FROM cn_may WHERE tenant_id = ? ORDER BY id', tenantId).map(raMay); },
    async docMay(id) { const d = mot('SELECT * FROM cn_may WHERE id = ?', id); return d ? { ...raMay(d), tenantHoatDong: tenantHoatDong(d.tenant_id) } : null; },
    dungNonce: gd(({ deviceId, nonce, now, hetHan }) => {
      chay('DELETE FROM cn_nonce WHERE device_id = ? AND nonce = ? AND het_han <= ?', deviceId, nonce, now);
      return chay('INSERT OR IGNORE INTO cn_nonce (device_id, nonce, het_han) VALUES (?, ?, ?)', deviceId, nonce, hetHan).changes === 1;
    }),
    async ghiNhip({ deviceId, phienBan, khaNang, now }) { chay('UPDATE cn_may SET phien_ban = ?, kha_nang = ?, nhip_luc = ? WHERE id = ?', phienBan, JSON.stringify(khaNang), now, deviceId); },

    async taoTaiKhoan({ tenantId, channelId = null, nenTang, ten = null }) { return Number(chay('INSERT INTO cn_tai_khoan (tenant_id, channel_id, nen_tang, ten) VALUES (?, ?, ?, ?)', tenantId, channelId, nenTang, ten).lastInsertRowid); },
    datBat: gd(({ tenantId, accountId, bat }) => {
      const t = cuaDn(accountId, tenantId); if (!t) return false;
      if (t.bat && !bat) { boQuyen(t.id); chay('UPDATE cn_tai_khoan SET epoch = epoch + 1 WHERE id = ?', t.id); }
      chay('UPDATE cn_tai_khoan SET bat = ? WHERE id = ?', bat ? 1 : 0, t.id);
      return true;
    }),
    /** Sự kiện tới sai thứ tự thì giữ bản mới hơn. */
    async ghiPhien({ accountId, thuTu, phien }) { chay('UPDATE cn_tai_khoan SET phien = ?, phien_tt = ? WHERE id = ? AND phien_tt < ?', JSON.stringify(phien), thuTu, accountId, thuTu); },
    async ghiQr({ accountId, thuTu, qr }) { chay('UPDATE cn_tai_khoan SET qr = ?, qr_tt = ? WHERE id = ? AND qr_tt < ?', qr && JSON.stringify(qr), thuTu, accountId, thuTu); },
    async choQr({ accountId, luc }) { chay('UPDATE cn_tai_khoan SET qr = ? WHERE id = ?', JSON.stringify({ ma: 'PREPARING', luc }), accountId); },
    async dsTaiKhoan(tenantId) { return nhieu('SELECT * FROM cn_tai_khoan WHERE tenant_id = ? ORDER BY id', tenantId).map(raTk); },
    xinQuyen: gd(({ deviceId, tenantId, accountId, now, hetHan }) => {
      if (!mayHoatDong(deviceId)) return { loi: 'DEVICE_REVOKED' };
      const t = cuaDn(accountId, tenantId);
      if (!t) return { loi: 'NOT_FOUND' };
      if (!t.bat) return { loi: 'DISABLED' };
      if (t.deviceId && t.deviceId !== deviceId && t.hetHan > now) return { loi: 'LEASE_HELD', hetHan: t.hetHan };
      let { epoch } = t;
      if (t.deviceId !== deviceId) { boQuyen(t.id); epoch += 1; chay('INSERT INTO cn_quyen (account_id, epoch, device_id) VALUES (?, ?, ?)', t.id, epoch, deviceId); }
      chay('UPDATE cn_tai_khoan SET device_id = ?, epoch = ?, het_han = ? WHERE id = ?', deviceId, epoch, hetHan, t.id);
      return { epoch };
    }),

    luuSuKien: gd(({ deviceId, tenantId, ds, now }) => {
      const mat = new Set(); const la = new Set();
      for (const e of ds) {
        const t = cuaDn(e.accountId, tenantId);
        if (!t) la.add(e.eventId);
        else if (e.late) { if (!mot('SELECT 1 x FROM cn_quyen WHERE account_id = ? AND epoch = ? AND device_id = ?', t.id, e.epoch, deviceId)) la.add(e.eventId); } else if (!dangGiu(t, deviceId, e.epoch)) mat.add(t.id);
      }
      if (mat.size) return { mat: [...mat] };
      const luu = [];
      for (const e of ds) {
        if (la.has(e.eventId)) continue;
        const r = chay('INSERT OR IGNORE INTO cn_su_kien (account_id, event_id, sk, luc) VALUES (?, ?, ?, ?)', e.accountId, e.eventId, JSON.stringify(e), now);
        luu.push({ id: mot('SELECT id FROM cn_su_kien WHERE account_id = ? AND event_id = ?', e.accountId, e.eventId).id, eventId: e.eventId, moi: r.changes === 1 });
      }
      return { luu, la: [...la] };
    }),
    nhanXuLy: gd(({ ids, now }) => {
      const chon = ids ? new Set(ids) : null;
      const ra = nhieu('SELECT * FROM cn_su_kien WHERE xong = 0 AND lan_thu < ? AND giu_den <= ? ORDER BY id', TOI_DA_LAN_THU, now).filter((h) => !chon || chon.has(h.id));
      for (const h of ra) chay('UPDATE cn_su_kien SET giu_den = ?, lan_thu = lan_thu + 1 WHERE id = ?', now + GIU_XU_LY_MS, h.id);
      return ra.map((h) => ({ id: h.id, sk: JSON.parse(h.sk), taiKhoan: raTk(mot('SELECT * FROM cn_tai_khoan WHERE id = ?', h.account_id)) }));
    }),
    // giữ mã sự kiện để khử trùng, bỏ nội dung ngay khi ứng dụng đã nhận
    async xongXuLy(id) { chay('UPDATE cn_su_kien SET xong = 1, sk = NULL, loi = NULL WHERE id = ?', id); },
    async loiXuLy({ id, loi = null, now }) { chay('UPDATE cn_su_kien SET giu_den = ? + 30000 * lan_thu, loi = ? WHERE id = ?', now, loi, id); },

    xepViec: gd(({ tenantId, accountId, type, payload, hetHan, khoa }) => {
      if (!cuaDn(accountId, tenantId)) return null;
      chay('INSERT OR IGNORE INTO cn_viec (account_id, type, payload, het_han, khoa) VALUES (?, ?, ?, ?, ?)', accountId, type, JSON.stringify(payload), hetHan, khoa);
      return mot('SELECT id FROM cn_viec WHERE khoa = ?', khoa).id;
    }),
    async docViec(id) { const v = mot('SELECT * FROM cn_viec WHERE id = ?', id); return v ? raViec(v) : null; },
    layViec: gd(({ deviceId, tenantId, now, toiDa }) => {
      if (!mayHoatDong(deviceId)) return { thuHoi: true, viec: [] };
      const ds = nhieu(`SELECT v.*, t.epoch AS epoch_moi FROM cn_viec v JOIN cn_tai_khoan t ON t.id = v.account_id
        WHERE t.tenant_id = ? AND t.device_id = ? AND t.bat = 1 AND t.het_han > ? AND v.het_han > ?
          AND (v.trang_thai = 'PENDING' OR (v.trang_thai = 'DELIVERED' AND v.epoch = t.epoch AND v.giao_luc <= ?)) ORDER BY v.id LIMIT ?`, tenantId, deviceId, now, now, now - giaoLaiMs, toiDa);
      for (const v of ds) chay("UPDATE cn_viec SET trang_thai = 'DELIVERED', epoch = ?, giao_luc = ?, lan_dau_luc = coalesce(lan_dau_luc, ?) WHERE id = ?", v.epoch_moi, now, now, v.id);
      return { viec: ds.map((v) => ({ id: v.id, accountId: v.account_id, epoch: v.epoch_moi, type: v.type, payload: JSON.parse(v.payload), hetHan: v.het_han })) };
    }),
    nhanKetQua: gd(({ deviceId, tenantId, ds }) => {
      const mat = new Set();
      for (const a of ds) { const t = cuaDn(a.accountId, tenantId); if (!t || !dangGiu(t, deviceId, a.epoch)) mat.add(a.accountId); }
      if (mat.size) return { mat: [...mat] };
      return {
        ketQua: ds.map((a) => {
          const v = mot('SELECT * FROM cn_viec WHERE id = ? AND account_id = ? AND epoch = ?', a.commandId, a.accountId, a.epoch);
          if (!v) return { commandId: a.commandId, status: 'NOT_FOUND' };
          const moi = trangThaiSauAck(v.trang_thai, a.status);
          if (moi) chay('UPDATE cn_viec SET trang_thai = ?, ma_tin = coalesce(?, ma_tin), loi = ? WHERE id = ?', moi, a.maTin ?? null, a.loi ?? null, v.id);
          return { commandId: v.id, status: moi || v.trang_thai };
        }),
      };
    }),
    khopVong: gd(({ accountId, commandId, threadId, text, maTin, luc }) => {
      const theoMa = mot("SELECT id FROM cn_viec WHERE account_id = ? AND type = 'message.send' AND ma_tin = ?", accountId, maTin); if (theoMa) return theoMa.id;
      const mo = nhieu("SELECT * FROM cn_viec WHERE account_id = ? AND type = 'message.send' AND trang_thai IN ('DELIVERED', 'UNKNOWN')", accountId).map(raViec); const chu = chuanChu(text);
      const hop = commandId ? mo.filter((v) => v.id === commandId)
        : chu ? mo.filter((v) => v.payload.thread_id === threadId && chuanChu(v.payload.text) === chu && luc >= v.lanDauLuc - 5000 && luc <= v.giaoLuc + CUA_SO_VONG_MS) : [];
      if (hop.length !== 1) return null;
      chay("UPDATE cn_viec SET trang_thai = 'SENT', ma_tin = ? WHERE id = ?", maTin, hop[0].id);
      return hop[0].id;
    }),

    async luuTep(t) { chay('INSERT OR REPLACE INTO cn_tep (ma, tenant_id, device_id, url, het_han) VALUES (?, ?, ?, ?, ?)', t.ma, t.tenantId, t.deviceId, t.url, t.hetHan); },
    async docTep({ ma, tenantId, now }) { return mot('SELECT url FROM cn_tep WHERE ma = ? AND tenant_id = ? AND het_han > ?', ma, tenantId, now)?.url ?? null; },
    don: gd((now) => {
      chay('DELETE FROM cn_nonce WHERE het_han <= ?', now); chay('DELETE FROM cn_tep WHERE het_han <= ?', now); chay('DELETE FROM cn_ma_ghep WHERE het_han <= ?', now - CHO_XAC_NHAN_MS);
      chay('DELETE FROM cn_su_kien WHERE xong = 1 AND luc <= ?', now - GIU_SU_KIEN_MS);
      chay("UPDATE cn_viec SET trang_thai = 'EXPIRED' WHERE trang_thai = 'PENDING' AND het_han <= ?", now);
      chay("UPDATE cn_viec SET trang_thai = 'UNKNOWN' WHERE trang_thai = 'DELIVERED' AND het_han <= ?", now - CHO_ACK_MS);
    }),
    async demSuKien() { return mot('SELECT count(*) n FROM cn_su_kien').n; },
    /** Rút việc chưa giao. Việc đã giao thì không rút được. */
    async rutViec(khoa, loi) { return chay("UPDATE cn_viec SET trang_thai = 'EXPIRED', loi = ? WHERE khoa = ? AND trang_thai = 'PENDING'", loi, khoa).changes === 1; },
  };
}
