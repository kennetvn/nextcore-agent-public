// Kho tri thức trên SQLite FTS5: nạp tệp .md .txt .csv trong một thư mục hoặc từ địa chỉ web, tìm không phân biệt dấu.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { catDoan, csvThanhTaiLieu, taoBoTrich } from '../api/lib/tri-thuc-trich.mjs';

const HAN_CHO_MS = 12_000; const DIA_CHI = ['URL', 'SITEMAP', 'GSHEET', 'CSV'];
const TU_DEM = new Set('a ad ai anh ban bao cac chi cho co con cua da de den di do duoc em gi hay hoi khong la lam mot minh moi nao nay nhe nhu nhung o roi sao se shop thi toi tu va ve vay voi xin'.split(' '));
export const boDau = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
export const tachTim = (s) => { const tu = [...new Set(boDau(s).match(/[a-z0-9]+/g) ?? [])]; const chinh = tu.filter((t) => !TU_DEM.has(t)); return (chinh.length ? chinh : tu).slice(0, 24); };

export function taoTriThuc(db, { now = Date.now, boTrich = taoBoTrich(), log = () => {} } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS tri_thuc (id INTEGER PRIMARY KEY AUTOINCREMENT, nguon TEXT NOT NULL, tieu_de TEXT, url TEXT, noi_dung TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS tri_thuc_nguon ON tri_thuc (nguon); CREATE VIRTUAL TABLE IF NOT EXISTS tri_thuc_fts USING fts5 (chu);
    CREATE TABLE IF NOT EXISTS nguon_tri_thuc (id INTEGER PRIMARY KEY AUTOINCREMENT, nguon TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, uri TEXT, cau_hoi TEXT, trang_thai TEXT NOT NULL DEFAULT 'DANG_NAP', loi TEXT, bo INTEGER NOT NULL DEFAULT 0, tao_luc INTEGER NOT NULL, nap_luc INTEGER);
    UPDATE nguon_tri_thuc SET trang_thai = 'LOI', loi = 'Máy chủ dừng giữa lúc nạp, bấm Nạp lại' WHERE trang_thai = 'DANG_NAP';
    INSERT OR IGNORE INTO nguon_tri_thuc (nguon, kind, uri, trang_thai, tao_luc) SELECT DISTINCT nguon, CASE WHEN nguon LIKE 'tep:%' THEN 'FILE' ELSE 'URL' END, CASE WHEN nguon LIKE 'tep:%' THEN substr(nguon, 5) ELSE nguon END, 'XONG', 0 FROM tri_thuc;`);
  let thuMuc = null;
  const khaiBao = ({ nguon, kind, uri, cauHoi = null }) => {
    db.prepare("INSERT INTO nguon_tri_thuc (nguon, kind, uri, cau_hoi, tao_luc) VALUES (?, ?, ?, ?, ?) ON CONFLICT (nguon) DO UPDATE SET kind = excluded.kind, bo = 0, trang_thai = 'DANG_NAP', loi = NULL").run(nguon, kind, uri, cauHoi && JSON.stringify(cauHoi), now());
    return db.prepare('SELECT * FROM nguon_tri_thuc WHERE nguon = ?').get(nguon);
  };
  const ketQua = (id, loi) => { db.prepare('UPDATE nguon_tri_thuc SET trang_thai = ?, loi = ?, nap_luc = CASE WHEN ? IS NULL THEN ? ELSE nap_luc END WHERE id = ?').run(loi ? 'LOI' : 'XONG', loi, loi, now(), id); };
  const xoa = (nguon) => { db.prepare('DELETE FROM tri_thuc_fts WHERE rowid IN (SELECT id FROM tri_thuc WHERE nguon = ?)').run(nguon); db.prepare('DELETE FROM tri_thuc WHERE nguon = ?').run(nguon); };
  /** ds = [{ tieuDe, urlNeo, noiDung }]. Nạp lại một nguồn thì thay hết đoạn cũ của nguồn đó. Trả số đoạn. */
  function nap(nguon, ds) {
    const doan = catDoan(ds); db.exec('BEGIN IMMEDIATE');
    try {
      xoa(nguon); const them = db.prepare('INSERT INTO tri_thuc (nguon, tieu_de, url, noi_dung) VALUES (?, ?, ?, ?)'); const chiMuc = db.prepare('INSERT INTO tri_thuc_fts (rowid, chu) VALUES (?, ?)');
      for (const d of doan) chiMuc.run(them.run(nguon, d.tieuDe, d.urlNeo, d.noiDung).lastInsertRowid, boDau(d.noiDung));
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return doan.length;
  }
  const napTep = (f) => { const chu = readFileSync(join(thuMuc, f), 'utf8'); return nap(`tep:${f}`, /\.csv$/i.test(f) ? csvThanhTaiLieu(chu, null) : [{ tieuDe: /^#\s+(.+)$/m.exec(chu)?.[1].trim() ?? f, urlNeo: null, noiDung: chu }]); };
  async function napNguon(n) {
    try {
      let so; if (n.kind === 'FILE') so = napTep(n.uri); else if (n.kind === 'FAQ') so = nap(n.nguon, JSON.parse(n.cau_hoi).map((c) => ({ tieuDe: c.hoi, urlNeo: null, noiDung: `${c.hoi}\n${c.dap}` })));
      else { const ds = await boTrich.trichNguon({ kind: n.kind, uri: n.uri }); if (!daBo(n.id)) so = nap(n.nguon, ds); }
      ketQua(n.id, so === 0 ? 'Nguồn không có chữ nào đọc được' : null);
    } catch (e) { log('tri-thuc-loi', { nguon: n.id, loi: e.message }); ketQua(n.id, String(e.message).slice(0, 200)); }
  }
  const docNguon = (id) => db.prepare('SELECT * FROM nguon_tri_thuc WHERE id = ? AND bo = 0').get(id) ?? null; const daBo = (id) => !docNguon(id);
  /** Nạp xong sớm thì trả kết quả luôn; trang lớn thì chạy tiếp ở nền. */
  const choNap = async (n) => { let hen; await Promise.race([napNguon(n), new Promise((ok) => { hen = setTimeout(ok, HAN_CHO_MS); })]); clearTimeout(hen); return raNguon(docNguon(n.id) ?? n); };
  const gio = (ms) => (ms ? new Date(ms).toISOString() : null);
  const raNguon = (n) => { const d = db.prepare('SELECT count(*) AS so, coalesce(sum(length(CAST(noi_dung AS BLOB))), 0) AS byte FROM tri_thuc WHERE nguon = ?').get(n.nguon); return { id: n.id, kind: n.kind, uri: n.uri, trangThai: n.trang_thai, loi: n.loi, lichDongBo: null, soDoan: d.so, kichThuocByte: d.byte, napLuc: gio(n.nap_luc), createdAt: gio(n.tao_luc) }; };
  return {
    nap, xoa, docNguon, laDiaChi: (kind) => DIA_CHI.includes(kind),
    ds: () => db.prepare('SELECT * FROM nguon_tri_thuc WHERE bo = 0 ORDER BY id DESC').all().map(raNguon),
    themDiaChi: ({ kind, uri }) => choNap(khaiBao({ nguon: uri, kind, uri })),
    themHoiDap: ({ ten, cauHoi }) => choNap(khaiBao({ nguon: `hoi-dap:${ten}`, kind: 'FAQ', uri: ten, cauHoi })),
    napLai(id) { const n = docNguon(id); if (!n) return null; db.prepare("UPDATE nguon_tri_thuc SET trang_thai = 'DANG_NAP', loi = NULL WHERE id = ?").run(id); return choNap(n); },
    /** Tệp trong thư mục tri thức đã xoá ở đây thì lần khởi động sau không nạp lại. */
    boNguon(id) { const n = docNguon(id); if (!n) return false; xoa(n.nguon); if (n.kind === 'FILE') db.prepare('UPDATE nguon_tri_thuc SET bo = 1 WHERE id = ?').run(id); else db.prepare('DELETE FROM nguon_tri_thuc WHERE id = ?').run(id); return true; },
    doan: (id) => { const n = docNguon(id); return n && db.prepare('SELECT tieu_de, url, noi_dung FROM tri_thuc WHERE nguon = ? ORDER BY id LIMIT 200').all(n.nguon).map((d, i) => ({ thuTu: i + 1, tieuDe: d.tieu_de, urlNeo: d.url, noiDung: d.noi_dung })); },
    dsNguon: () => db.prepare('SELECT nguon, count(*) AS soDoan FROM tri_thuc GROUP BY nguon ORDER BY nguon').all().map((x) => ({ ...x })),
    napThuMuc(duong) {
      const co = new Set(); thuMuc = duong;
      for (const f of existsSync(duong) ? readdirSync(duong).sort() : []) {
        if (!/\.(md|txt|csv)$/i.test(f)) continue;
        const nguon = `tep:${f}`; co.add(nguon); if (db.prepare('SELECT bo FROM nguon_tri_thuc WHERE nguon = ?').get(nguon)?.bo) continue;
        const { id } = khaiBao({ nguon, kind: 'FILE', uri: f }); napTep(f); ketQua(id, null);
      }
      for (const { nguon } of this.dsNguon()) if (nguon.startsWith('tep:') && !co.has(nguon)) { xoa(nguon); db.prepare('DELETE FROM nguon_tri_thuc WHERE nguon = ?').run(nguon); }
    },
    async napDiaChi({ kind, uri }) { const so = nap(uri, await boTrich.trichNguon({ kind, uri })); ketQua(khaiBao({ nguon: uri, kind, uri }).id, null); return so; },
    /** Khuôn trả về đúng như engine Agent cần. Đoạn phải chứa ít nhất nửa số từ khách hỏi. */
    async tim(cau) {
      const tu = tachTim(cau); if (!tu.length) return { ketQua: [] };
      const hang = db.prepare('SELECT t.id, t.nguon, t.tieu_de, t.url, t.noi_dung, bm25(tri_thuc_fts) AS diem, f.chu FROM tri_thuc_fts f JOIN tri_thuc t ON t.id = f.rowid WHERE tri_thuc_fts MATCH ? ORDER BY diem LIMIT 30')
        .all(tu.map((t) => `"${t}"`).join(' OR '));
      const can = Math.ceil(tu.length / 2);
      return { ketQua: hang.filter((h) => { const co = new Set(h.chu.match(/[a-z0-9]+/g)); return tu.filter((t) => co.has(t)).length >= can; }).slice(0, 6)
        .map((h, i) => ({ chunkId: h.id, sourceId: h.nguon, cosine: null, hangFulltext: i + 1, diem: -h.diem, tieuDe: h.tieu_de, urlNeo: h.url, uri: h.url, noiDung: h.noi_dung })) };
    },
  };
}
