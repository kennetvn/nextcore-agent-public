// Giám sát lõi trên máy người dùng: mở lại khi lõi chết, thay bản mới có kiểm chữ ký, bản mới không lên được thì về bản cũ.
// Dữ liệu nằm ngoài thư mục bản nên thay bản không đụng hàng đợi và phiên. Lõi được mời dừng trước khi thay, việc đang gửi dở làm nốt.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { docMayChu, taoMang } from '../lib/mang.mjs';
import { CO_NODE, benBi, cho, docJson, duong, ghiJson, ghiTep, giuKhoa } from './chung.mjs';
import { dsBoNoi, themBoNoi } from './bo-noi.mjs';
import { moGoi, soBan, xaRa } from './goi.mjs';
import { docKhoa } from './khoa-may.mjs';

const NHAT_KY_TOI_DA = 5 * 1024 * 1024; const SO_LAN_THU = 3; const GIO = 3600_000;
export const HAN = { nhip: 1000, dung: 20_000, thuBan: 60_000, songToiThieu: 5000, onDinh: 60_000, luiToiDa: 60_000 };

export async function giamSat({ goc, han: hanVao = {} }) {
  const p = duong(goc); const han = { ...HAN, ...hanVao };
  if (existsSync(p.tamDung)) return 'TAM_DUNG';
  let nha = null; for (let i = 0; i < 8 && !(nha = giuKhoa(p.khoaChay)); i++) await cho(250); // lệnh trạng thái chạm khoá trong chớp mắt
  if (!nha) return 'DANG_CHAY';
  const ch = docJson(p.cauHinh); let con = null; let hienTai = docJson(p.hienTai); const luc0 = Date.now(); let daOnDinh = false;
  let tinHieu = false; const nghe = () => { tinHieu = true; }; for (const t of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(t, nghe);
  const duocDung = () => tinHieu || existsSync(p.tamDung);
  const ghiLog = (dong) => { try { if ((statSync(p.nhatKy, { throwIfNoEntry: false })?.size ?? 0) > NHAT_KY_TOI_DA) renameSync(p.nhatKy, `${p.nhatKy}.1`); appendFileSync(p.nhatKy, dong); } catch { /* đĩa đầy: nhật ký không được làm chết giám sát */ } };
  const log = (muc, viec, them = {}) => ghiLog(`${JSON.stringify({ luc: new Date().toISOString(), muc, viec, ...them })}\n`);
  const datHienTai = (v) => { hienTai = v; benBi(() => ghiJson(p.hienTai, v), 30_000); };
  let ketQuaCho = null; // đĩa khựng thì tệp bị giữ hàng chục giây: giữ kết quả lại, mỗi nhịp ghi lại, không thì lệnh cap-nhat chờ mãi
  const ghiKetQua = (v) => { if (v) ketQuaCho = { luc: Date.now(), ...v }; if (!ketQuaCho) return; try { ghiJson(p.ketQua, ketQuaCho); ketQuaCho = null; } catch (e) { log('canh-bao', 'ghi-ket-qua', { loi: e.code }); } };
  const docTrangThai = () => { try { return docJson(p.trangThai); } catch { return null; } }; // lõi đang thay tệp

  try {
    const biMat = docKhoa(ch.khoKhoa, p, ch.ten); const { NODE_OPTIONS: _bo, ...moiTruong } = process.env;

    function moLoi(ban, lan = 0) {
      const c = { ban, lan, luc: Date.now(), daThoat: false, ma: null };
      const envLlm = ch.llm?.diaChi ? {
        NC_LLM_URL: String(ch.llm.diaChi),
        ...(ch.llm.moHinh ? { NC_LLM_MODEL: String(ch.llm.moHinh) } : {}),
        ...(ch.llm.khoa ? { NC_LLM_KEY: String(ch.llm.khoa) } : {}),
        ...(ch.llm.songSong != null ? { NC_LLM_CONCURRENCY: String(ch.llm.songSong) } : {}),
        ...(ch.llm.hanMs != null ? { NC_LLM_TIMEOUT_MS: String(ch.llm.hanMs) } : {}),
      } : {};
      c.tt = spawn(process.execPath, [...CO_NODE, join(p.ban(ban), 'connector', 'chay.mjs'), 'chay'], { cwd: goc, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe', 'ipc'], env: { ...moiTruong, ...ch.bien, ...envLlm, NC_DU_LIEU: p.duLieu, NC_KHOA_TEP: '-', NC_KHOA_CONG: p.khoaCong } });
      c.het = new Promise((ok) => {
        const xong = (ma) => { if (c.daThoat) return; c.daThoat = true; c.ma = ma; c.lucThoat = Date.now(); log(ma === 0 ? 'tin' : 'loi', 'loi-dung', { ban, ma }); ok(); };
        c.tt.on('exit', (ma, th) => xong(ma ?? th)); c.tt.on('error', (e) => xong(e.code));
      });
      for (const o of [c.tt.stdout, c.tt.stderr]) o.on('data', (d) => ghiLog(d));
      c.tt.stdin.on('error', () => {}); c.tt.stdin.end(biMat); log('tin', 'mo-loi', { ban, tienTrinh: c.tt.pid });
      return c;
    }
    async function dongLoi() {
      if (!con || con.daThoat) return;
      if (con.tt.connected) con.tt.send('dung', () => {});
      await Promise.race([con.het, cho(han.dung)]);
      if (!con.daThoat) { log('canh-bao', 'loi-khong-dung', { ban: con.ban }); con.tt.kill('SIGKILL'); await con.het; }
    }
    /** Bản mới đạt khi tự ghi trạng thái, sống đủ lâu và (nếu trước đó đang nối được) nối lại được máy chủ. */
    async function thuBan(ban, canNoi) {
      let chet = 0; con = moLoi(ban);
      for (const het = Date.now() + han.thuBan; Date.now() < het && !duocDung(); await cho(200)) {
        if (con.daThoat) { chet += 1; if (chet >= 2) return false; con = moLoi(ban); continue; }
        const s = docTrangThai();
        if (s?.phienBan === ban && s.ghiLuc >= con.luc && Date.now() - con.luc >= han.songToiThieu && (!canNoi || s.trangThai === 'SAN_SANG')) return true;
      }
      return duocDung() ? null : false;
    }
    const donBanCu = () => { const giu = new Set([hienTai.ban, hienTai.truoc]); for (const b of readdirSync(join(goc, 'ban'))) if (!giu.has(b)) try { rmSync(p.ban(b), { recursive: true, force: true, maxRetries: 5 }); } catch (e) { log('canh-bao', 'don-ban-cu', { ban: b, loi: e.code }); } }; // bị chương trình khác giữ tệp: lần cập nhật sau dọn tiếp
    async function thayBan(canNoi) {
      const { ban, truoc, hong = {} } = hienTai; const dat = await thuBan(ban, canNoi);
      if (dat === null) return; // bị bảo dừng giữa lúc thử: lần mở sau thử tiếp
      if (dat) datHienTai({ ban, truoc, hong });
      else { await dongLoi(); datHienTai({ ban: truoc, truoc: null, hong: { ...hong, [ban]: (hong[ban] ?? 0) + 1 } }); con = moLoi(truoc); }
      log(dat ? 'tin' : 'loi', dat ? 'da-cap-nhat' : 'lui-ban', { ban, truoc }); donBanCu(); ghiKetQua({ ban, ketQua: dat ? 'DA_CAP_NHAT' : 'DA_LUI', dangChay: hienTai.ban });
    }
    async function capNhat() {
      let g;
      try {
        let chu; try { chu = readFileSync(p.choCapNhat, 'utf8'); } finally { rmSync(p.choCapNhat, { force: true, maxRetries: 5 }); } // xoá ngay: để sau khi báo kết quả thì xoá nhầm gói gửi kế tiếp
        g = moGoi(chu, readFileSync(p.khoaCong));
        if (soBan(g.ban, hienTai.ban) <= 0) throw new Error(`BAN_CU: gói ${g.ban} không mới hơn bản ${hienTai.ban} đang chạy`);
        if (soBan(g.nodeToiThieu, process.versions.node) > 0) throw new Error('CAN_BO_CAI: bản này cần tải bộ cài mới');
        if ((hienTai.hong?.[g.ban] ?? 0) >= SO_LAN_THU) throw new Error(`BAN_HONG: bản ${g.ban} đã thử ${SO_LAN_THU} lần không chạy được`);
        xaRa(g, p.ban(g.ban));
      } catch (e) { log('loi', 'tu-choi-goi', { loi: e.message }); ghiKetQua({ ban: g?.ban ?? null, ketQua: 'TU_CHOI', loi: e.message, dangChay: hienTai.ban }); return; }
      const canNoi = docTrangThai()?.trangThai === 'SAN_SANG' && !!con && !con.daThoat;
      datHienTai({ ban: g.ban, truoc: hienTai.ban, hong: hienTai.hong ?? {}, thu: 1 });
      await dongLoi(); await thayBan(canNoi);
    }

    const nhipHoi = Number(ch.bien?.NC_NHIP_CAP_NHAT_MS) || null; let hoiLuc = Date.now() + (nhipHoi ?? (2 + Math.random() * 28) * 60_000);
    async function hoiBanMoi() {
      hoiLuc = Date.now() + (nhipHoi ?? (docTrangThai()?.trangThai === 'CAN_NANG_CAP' ? GIO / 6 : (5 + Math.random() * 2) * GIO));
      const mang = taoMang({ mayChu: docMayChu(ch.mayChu, { choHttp: ch.bien?.NC_CHO_HTTP === '1' }) }); const lay = async (path) => { const r = await mang({ method: 'GET', path }); return r.status === 200 ? r.json : null; };
      const co = await lay('/connector/cap-nhat.json'); const moi = co?.ban;
      for (const b of dsBoNoi(p.duLieu, readFileSync(p.khoaCong))) { // bộ nối lên bản cùng nhịp với lõi, bật tắt giữ nguyên
        const ban = co?.boNoi?.[b.ten]; if (!ban || !b.ban || soBan(ban, b.ban) <= 0) continue;
        const g = await lay(`/connector/bo-noi-${b.ten}.ncgoi`); if (!g?.than) continue;
        try { const x = themBoNoi(p.duLieu, JSON.stringify(g), readFileSync(p.khoaCong)); log('tin', 'bo-noi-moi', { ten: x.ten, ban: x.ban }); if (x.bat && soBan(x.ban, b.ban) > 0) { await dongLoi(); con = moLoi(hienTai.ban); } } catch (e) { log('loi', 'tu-choi-bo-noi', { ten: b.ten, loi: e.message }); }
      }
      if (!moi || soBan(moi, hienTai.ban) <= 0 || (hienTai.hong?.[moi] ?? 0) >= SO_LAN_THU) return;
      const g = await lay(`/connector/nc-connector-${moi}.ncgoi`);
      if (g?.than && !existsSync(p.choCapNhat)) ghiTep(p.choCapNhat, JSON.stringify(g));
    }

    if (hienTai.thu) { // mất điện giữa lúc thử bản mới
      if (hienTai.thu >= SO_LAN_THU || !existsSync(p.ban(hienTai.ban))) datHienTai({ ban: hienTai.truoc, truoc: null, hong: { ...hienTai.hong, [hienTai.ban]: SO_LAN_THU } });
      else { datHienTai({ ...hienTai, thu: hienTai.thu + 1 }); await thayBan(false); }
    }
    while (!duocDung()) {
      ghiKetQua(); if (existsSync(p.choCapNhat)) await capNhat();
      if (existsSync(p.napLai)) { await dongLoi(); rmSync(p.napLai, { force: true, maxRetries: 5 }); con = moLoi(hienTai.ban); } // lệnh bo-noi vừa đổi bộ nối
      if (!con) con = moLoi(hienTai.ban);
      else if (con.daThoat) {
        const lan = con.lucThoat - con.luc > han.onDinh ? 1 : con.lan + 1;
        if (Date.now() >= con.lucThoat + Math.min(han.luiToiDa, han.nhip * 2 ** Math.min(lan - 1, 6))) con = moLoi(hienTai.ban, lan);
      }
      if (!daOnDinh && Date.now() - luc0 > han.onDinh) { daOnDinh = true; ghiTep(p.lanMo, '0'); }
      if (Date.now() >= hoiLuc) await hoiBanMoi().catch((e) => log('canh-bao', 'hoi-ban-moi', { loi: e.cause?.code ?? e.message }));
      await cho(han.nhip);
    }
    await dongLoi(); log('tin', 'giam-sat-dung');
    return tinHieu ? 'TIN_HIEU' : 'DA_DUNG';
  } catch (e) { log('loi', 'giam-sat', { loi: e.message }); throw e; } finally { if (con && !con.daThoat) { con.tt.kill('SIGKILL'); await con.het; } for (const t of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.off(t, nghe); nha(); }
}
