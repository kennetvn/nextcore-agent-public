// Kho tri thức trên SQLite FTS5: nạp tệp .md .txt .csv trong một thư mục hoặc từ địa chỉ web, tìm không phân biệt dấu.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { catDoan, csvThanhTaiLieu, taoBoTrich } from '../api/lib/tri-thuc-trich.mjs';

const TU_DEM = new Set('a ad ai anh ban bao cac chi cho co con cua da de den di do duoc em gi hay hoi khong la lam mot minh moi nao nay nhe nhu nhung o roi sao se shop thi toi tu va ve vay voi xin'.split(' '));
export const boDau = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
export const tachTim = (s) => { const tu = [...new Set(boDau(s).match(/[a-z0-9]+/g) ?? [])]; const chinh = tu.filter((t) => !TU_DEM.has(t)); return (chinh.length ? chinh : tu).slice(0, 24); };

export function taoTriThuc(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS tri_thuc (id INTEGER PRIMARY KEY AUTOINCREMENT, nguon TEXT NOT NULL, tieu_de TEXT, url TEXT, noi_dung TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS tri_thuc_nguon ON tri_thuc (nguon); CREATE VIRTUAL TABLE IF NOT EXISTS tri_thuc_fts USING fts5 (chu);`);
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
  return {
    nap, xoa,
    dsNguon: () => db.prepare('SELECT nguon, count(*) AS soDoan FROM tri_thuc GROUP BY nguon ORDER BY nguon').all().map((x) => ({ ...x })),
    napThuMuc(duong) {
      const co = new Set();
      for (const f of existsSync(duong) ? readdirSync(duong).sort() : []) {
        if (!/\.(md|txt|csv)$/i.test(f)) continue;
        const chu = readFileSync(join(duong, f), 'utf8'); const nguon = `tep:${f}`; co.add(nguon);
        nap(nguon, /\.csv$/i.test(f) ? csvThanhTaiLieu(chu, null) : [{ tieuDe: /^#\s+(.+)$/m.exec(chu)?.[1].trim() ?? f, urlNeo: null, noiDung: chu }]);
      }
      for (const { nguon } of this.dsNguon()) if (nguon.startsWith('tep:') && !co.has(nguon)) xoa(nguon);
    },
    async napDiaChi({ kind, uri }, boTrich = taoBoTrich()) { return nap(uri, await boTrich.trichNguon({ kind, uri })); },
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
