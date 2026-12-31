// Truy vấn cho hộp thư: danh sách, trang tin, ghi chú, trạng thái, thẻ, việc hẹn, nhật ký, mẫu trả lời.
import { boDau } from './tri-thuc.mjs';

export const QUAN_TRI = { id: 'quan-tri', ten: 'Quản trị' };
/** Web chat không có dòng trong bảng tài khoản kênh. */
export const KENH_WEB = -1;
export const TRANG_THAI = ['OPEN', 'PENDING', 'CLOSED', 'SNOOZED'];
const TEN_KENH = { WEB_CHAT: 'Web chat', ZALO_PERSONAL: 'Zalo cá nhân' };
const CO_TIN = { DANH_DAU: 'danh_dau', GHIM: 'ghim', AN: 'an' };
const LUOC_DO = `
CREATE TABLE IF NOT EXISTS viec (id INTEGER PRIMARY KEY AUTOINCREMENT, hoi_thoai_id INTEGER NOT NULL REFERENCES hoi_thoai (id) ON DELETE CASCADE, noi_dung TEXT NOT NULL, trang_thai TEXT NOT NULL DEFAULT 'MOI', han_luc INTEGER, tao_luc INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS viec_hoi_thoai ON viec (hoi_thoai_id);
`;
// tin đầu tiên của khách sau lần cuối nhân viên trả lời
const CHO_TU = `(SELECT min(t.luc) FROM tin t WHERE t.hoi_thoai_id = h.id AND t.huong = 'IN'
  AND t.id > max(h.moc_cho, coalesce((SELECT max(n.id) FROM tin n WHERE n.hoi_thoai_id = h.id AND n.nguon = 'NGUOI' AND n.noi_bo = 0), 0)))`;
const AGENT_GIU = "(h.che_do = 'AUTO' AND h.cho_luc IS NULL)";
const DANG_MO = "h.trang_thai IN ('OPEN', 'PENDING')";
const CO_NHAN = "EXISTS (SELECT 1 FROM tin t WHERE t.hoi_thoai_id = h.id)";
const CHO_NGUOI = `(${DANG_MO} AND NOT ${AGENT_GIU} AND ${CHO_TU} IS NOT NULL)`;
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
const gon = (s, n = 160) => { const c = Array.from(String(s ?? '').replace(/\s+/g, ' ').trim()); return c.length > n ? `${c.slice(0, n).join('')}…` : c.join(''); };

export function taoKhoHopThu(kho, { now = Date.now, choLauPhut = 15 } = {}) {
  const { db, cau, gd } = kho; db.exec(LUOC_DO); db.function('bo_dau', { deterministic: true }, boDau);
  const dsThe = () => cau('SELECT id, ten AS name, mau AS color FROM the ORDER BY ten').all().map((x) => ({ ...x }));
  const tenKhach = (h) => h.ten_khach || h.ten_de_lai || (h.kenh === 'WEB_CHAT' ? `Khách web ${h.id}` : `Khách ${h.id}`);
  const kenh = (h) => ({ id: h.account_id ?? KENH_WEB, type: h.kenh, displayName: h.ten_tk || TEN_KENH[h.kenh] || h.kenh });
  const theCua = (h, ds) => JSON.parse(h.the).map((t) => ds.get(t)).filter(Boolean);
  const theTheoTen = () => new Map(dsThe().map((t) => [t.name, t]));
  const COT = `h.*, tk.ten AS ten_tk, (SELECT k.ten FROM khach_tiem_nang k WHERE k.hoi_thoai_id = h.id AND k.ten IS NOT NULL ORDER BY k.id DESC LIMIT 1) AS ten_de_lai`;
  const TU = 'FROM hoi_thoai h LEFT JOIN cn_tai_khoan tk ON tk.id = h.account_id';
  const moTa = (t) => gon(t.chu) || (t.dinh_kem ? '[Tệp đính kèm]' : '');
  const raGhim = (t, ten) => ({ id: String(t.id), ten: t.huong === 'IN' ? ten : t.nguon === 'AGENT' ? 'Trợ lý' : QUAN_TRI.ten, tomTat: moTa(t) });

  function dieuKien({ nhan, chuaDoc, trangThai, canXuLy, cho, kenhId, theId, nhom, q }) {
    const w = [CO_NHAN]; const a = [];
    if (nhan === true) w.push('h.nhan = 1'); if (nhan === false) w.push('h.nhan = 0');
    if (chuaDoc) w.push('h.chua_doc > 0'); if (trangThai) { w.push('h.trang_thai = ?'); a.push(trangThai); } else if (canXuLy) w.push(DANG_MO);
    if (cho) w.push(CHO_NGUOI); if (kenhId != null) { w.push(`coalesce(h.account_id, ${KENH_WEB}) = ?`); a.push(kenhId); }
    if (theId != null) { w.push('EXISTS (SELECT 1 FROM json_each(h.the) j JOIN the x ON x.ten = j.value WHERE x.id = ?)'); a.push(theId); }
    if (nhom) w.push('0');
    if (q) {
      const s = `%${boDau(q).replace(/[\\%_]/g, '\\$&')}%`;
      w.push(`(bo_dau(h.ten_khach) LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM khach_tiem_nang k WHERE k.hoi_thoai_id = h.id AND (bo_dau(k.ten) LIKE ? ESCAPE '\\' OR k.sdt LIKE ? ESCAPE '\\' OR k.email LIKE ? ESCAPE '\\'))
        OR EXISTS (SELECT 1 FROM tin t WHERE t.hoi_thoai_id = h.id AND t.an = 0 AND bo_dau(t.chu) LIKE ? ESCAPE '\\'))`);
      a.push(s, s, s, s, s);
    }
    return { w: w.join(' AND '), a };
  }

  return {
    dsThe,
    /** loc: xem dieuKien. truoc = «tin_cuoi.id» của dòng cuối trang trước. */
    ds(loc, { truoc = null, cuoi = 30 } = {}) {
      const { w, a } = dieuKien(loc); const m = /^(\d+)\.(\d+)$/.exec(truoc ?? '');
      const hang = db.prepare(`SELECT ${COT}, ${CHO_TU} AS cho_tu, ${AGENT_GIU} AS agent_giu ${TU} WHERE ${w}${m ? ' AND (h.tin_cuoi, h.id) < (?, ?)' : ''} ORDER BY h.tin_cuoi DESC, h.id DESC LIMIT ?`)
        .all(...a, ...(m ? [Number(m[1]), Number(m[2])] : []), cuoi + 1);
      const con = hang.length > cuoi; if (con) hang.pop(); const the = theTheoTen();
      const items = hang.map((h) => {
        const t = cau('SELECT * FROM tin WHERE hoi_thoai_id = ? AND noi_bo = 0 AND an = 0 ORDER BY id DESC LIMIT 1').get(h.id);
        const khop = loc.q ? cau("SELECT chu FROM tin WHERE hoi_thoai_id = ? AND an = 0 AND instr(bo_dau(chu), ?) ORDER BY id DESC LIMIT 1").get(h.id, boDau(loc.q)) : null;
        return {
          id: h.id, status: h.trang_thai, snoozedUntil: iso(h.an_den), unreadCount: h.chua_doc, assignedAgentId: h.nhan ? QUAN_TRI.id : null, contactName: tenKhach(h), contactAvatar: null, nhom: false,
          lastMessageAt: iso(h.tin_cuoi), updatedAt: iso(h.tin_cuoi), channel: kenh(h), giaiDoan: null, lastMessage: t ? { direction: t.huong, moTa: moTa(t) } : null, tags: theCua(h, the),
          choTuLuc: h.agent_giu ? null : iso(h.cho_tu), choLauLuc: h.agent_giu || h.cho_tu == null ? null : iso(h.cho_tu + choLauPhut * 60_000), goiNhoLuc: null, troLyGiu: !!h.agent_giu,
          ...(khop ? { khop: gon(khop.chu) } : {}),
        };
      });
      const d = cau(`SELECT count(*) AS moi, coalesce(sum(${DANG_MO}), 0) AS canXuLy, coalesce(sum(h.nhan), 0) AS toi, coalesce(sum(h.nhan = 0), 0) AS chuaGiao, coalesce(sum(h.chua_doc > 0), 0) AS chuaDoc, coalesce(sum(${CHO_NGUOI}), 0) AS khachCho FROM hoi_thoai h WHERE ${CO_NHAN}`).get();
      const { tong } = db.prepare(`SELECT count(*) AS tong FROM hoi_thoai h WHERE ${w}`).get(...a); const c = hang.at(-1);
      return { items, nextCursor: con ? `${c.tin_cuoi}.${c.id}` : null, total: tong, dem: { all: d.moi, canXuLy: d.canXuLy, me: d.toi, unassigned: d.chuaGiao, unread: d.chuaDoc, khachCho: d.khachCho } };
    },
    /** Một trang tin, cũ trước mới sau. truoc = mã tin, chỉ lấy tin cũ hơn. */
    trang(id, { truoc = null, cuoi = 50 } = {}) {
      const h = cau(`SELECT ${COT} ${TU} WHERE h.id = ?`).get(id); if (!h) return null;
      const hang = cau('SELECT t.*, v.trang_thai AS giao FROM tin t LEFT JOIN cn_viec v ON v.khoa = \'tin-\' || t.id WHERE t.hoi_thoai_id = ? AND t.an = 0 AND t.id < ? ORDER BY t.id DESC LIMIT ?').all(id, truoc ?? Number.MAX_SAFE_INTEGER, cuoi + 1);
      const coThem = hang.length > cuoi; if (coThem) hang.pop(); const ten = tenKhach(h);
      const k = cau('SELECT max(sdt) AS sdt, max(email) AS email FROM (SELECT sdt, email FROM khach_tiem_nang WHERE hoi_thoai_id = ? ORDER BY id DESC LIMIT 1)').get(id);
      const nhuCau = cau('SELECT nhu_cau FROM khach_tiem_nang WHERE hoi_thoai_id = ? ORDER BY id DESC LIMIT 1').get(id)?.nhu_cau ?? null;
      const trich = (ma) => { const t = ma && cau('SELECT * FROM tin WHERE id = ? AND hoi_thoai_id = ?').get(ma, id); return t ? { id: String(t.id), direction: t.huong, tomTat: moTa(t) } : null; };
      return {
        coThem,
        items: hang.reverse().map((t) => ({
          id: String(t.id), direction: t.huong, agentId: t.nguon === 'NGUOI' ? QUAN_TRI.id : null, agentName: t.nguon === 'NGUOI' ? QUAN_TRI.ten : null, agentAvatar: null, text: t.chu,
          attachments: t.dinh_kem ? JSON.parse(t.dinh_kem) : [], isBot: t.nguon === 'AGENT', isInternal: !!t.noi_bo, deliveryStatus: ['FAILED', 'EXPIRED'].includes(t.giao) ? 'FAILED' : 'SENT',
          sentAt: iso(t.luc), traLoi: trich(t.tra_loi), danhDau: !!t.danh_dau, ghim: !!t.ghim,
        })),
        ghim: cau('SELECT * FROM tin WHERE hoi_thoai_id = ? AND ghim = 1 AND an = 0 ORDER BY id DESC LIMIT 20').all(id).map((t) => raGhim(t, ten)),
        hoiThoai: {
          id, tenantId: 1, contactName: ten, contactAvatar: null, status: h.trang_thai, snoozedUntil: iso(h.an_den), unreadCount: h.chua_doc, agentMode: h.che_do, assignedAgentId: h.nhan ? QUAN_TRI.id : null, nhom: false,
          channel: kenh(h), lastInboundAt: iso(cau("SELECT max(luc) AS luc FROM tin WHERE hoi_thoai_id = ? AND huong = 'IN'").get(id).luc), tags: theCua(h, theTheoTen()),
          hoSo: { contactId: id, giaiDoan: null, phone: k?.sdt ?? null, email: k?.email ?? null, note: nhuCau },
        },
      };
    },
    coTin: (id, ma) => !!cau('SELECT 1 AS co FROM tin WHERE id = ? AND hoi_thoai_id = ? AND noi_bo = 0').get(ma, id),
    theoMaGui: (id, ma) => cau('SELECT id FROM tin WHERE hoi_thoai_id = ? AND ngoai_id = ?').get(id, ma)?.id ?? null,
    vetCuaTin(ma) { const t = cau("SELECT vet FROM tin WHERE id = ? AND nguon = 'AGENT'").get(ma); return t?.vet ? JSON.parse(t.vet) : null; },
    ghiChu: ({ id, chu, ngoaiId }) => gd(() => { const ma = kho.ghiTin({ id, huong: 'OUT', nguon: 'NGUOI', chu, ngoaiId, noiBo: true }); if (ma) kho.ghiNhatKy(id, 'ghi-chu', null, true); return ma; }),
    giao: (id, nhan) => gd(() => { if (kho.doc(id).nhan === nhan) return; cau('UPDATE hoi_thoai SET nhan = ? WHERE id = ?').run(nhan ? 1 : 0, id); kho.ghiNhatKy(id, 'gan', nhan ? { den: QUAN_TRI.id, tenDen: QUAN_TRI.ten } : {}, true); }),
    trangThai: (id, tt, anDen = null) => gd(() => kho.datTrangThai(id, tt, { anDen, nguoi: true })),
    /** Hội thoại tạm ẩn đã tới giờ thì mở lại. */
    danhThuc: () => gd(() => { for (const { id } of cau("SELECT id FROM hoi_thoai WHERE trang_thai = 'SNOOZED' AND an_den <= ?").all(now())) { cau("UPDATE hoi_thoai SET trang_thai = 'OPEN', an_den = NULL WHERE id = ?").run(id); kho.ghiNhatKy(id, 'danh-thuc'); } }),
    /** Trả true khi có tin chưa đọc thật để đánh dấu. */
    daDoc: (id) => cau('UPDATE hoi_thoai SET chua_doc = 0 WHERE id = ? AND chua_doc > 0').run(id).changes === 1,
    datCo: (id, loai, bat, ds) => gd(() => { for (const ma of ds) cau(`UPDATE tin SET ${CO_TIN[loai]} = ? WHERE id = ? AND hoi_thoai_id = ?`).run(bat ? 1 : 0, ma, id); }),
    laCo: (loai) => Object.hasOwn(CO_TIN, loai),
    taoThe: (ten, mau) => { cau('INSERT OR IGNORE INTO the (ten, mau) VALUES (?, ?)').run(ten, mau); return cau('SELECT id FROM the WHERE ten = ?').get(ten).id; },
    tenThe: (theId) => cau('SELECT ten FROM the WHERE id = ?').get(theId)?.ten ?? null,
    goThe: (id, ten, theId) => gd(() => { const c = kho.doc(id); if (!c.the.includes(ten)) return; cau('UPDATE hoi_thoai SET the = ? WHERE id = ?').run(JSON.stringify(c.the.filter((t) => t !== ten)), id); kho.ghiNhatKy(id, 'tag-remove', { tagId: theId }, true); }),
    nhatKy: (id) => cau('SELECT * FROM nhat_ky WHERE hoi_thoai_id = ? ORDER BY id DESC LIMIT 200').all(id).map((x) => ({ id: String(x.id), loai: x.loai, luc: iso(x.luc), nguoi: x.nguoi ? QUAN_TRI : null, chiTiet: x.chi_tiet ? JSON.parse(x.chi_tiet) : null })),
    dsViec: (id) => cau('SELECT * FROM viec WHERE hoi_thoai_id = ? ORDER BY (trang_thai = \'XONG\'), han_luc').all(id).map(raViec),
    docViec: (ma) => raViec(cau('SELECT * FROM viec WHERE id = ?').get(ma)),
    taoViec: ({ id, noiDung, hanLuc }) => raViec(cau('SELECT * FROM viec WHERE id = ?').get(cau('INSERT INTO viec (hoi_thoai_id, noi_dung, han_luc, tao_luc) VALUES (?, ?, ?, ?)').run(id, noiDung, hanLuc, now()).lastInsertRowid)),
    suaViec: (ma, tt) => { cau('UPDATE viec SET trang_thai = ? WHERE id = ?').run(tt, ma); },
    /** Hội thoại trong bảy ngày và tin khách gần nhất của từng kênh. */
    theoKenh: () => new Map(cau(`SELECT coalesce(h.account_id, ${KENH_WEB}) AS kenh, sum(h.tin_cuoi > ?) AS so, max((SELECT max(t.luc) FROM tin t WHERE t.hoi_thoai_id = h.id AND t.huong = 'IN')) AS cuoi FROM hoi_thoai h WHERE ${CO_NHAN} GROUP BY 1`).all(now() - 7 * 86_400_000).map((x) => [x.kenh, { so: x.so, cuoi: iso(x.cuoi) }])),
  };

  function raViec(v) { return v ? { id: v.id, noiDung: v.noi_dung, trangThai: v.trang_thai, hanLuc: iso(v.han_luc), quaHan: v.trang_thai !== 'XONG' && v.han_luc != null && v.han_luc < now(), nguoiPhuTrach: QUAN_TRI } : null; }
}
