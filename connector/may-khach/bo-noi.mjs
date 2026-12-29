// Bộ nối cài thêm. Mỗi bộ nối là một gói .ncgoi có chữ ký, nằm ở <dữ liệu>/bo-noi/<tên>.ncgoi, cạnh <tên>.json { bat, dongYLuc }.
// Chữ ký được kiểm lại mỗi lần mở, và mã chạy được nạp thẳng từ đúng các byte vừa kiểm, không qua tệp tạm.
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { docJson, ghiJson, ghiTep } from './chung.mjs';
import { NHAN_BO_NOI, moGoi, soBan } from './goi.mjs';

const RE_TEN = /^[a-z][a-z0-9-]{1,30}$/;
const thuMuc = (duLieu) => join(duLieu, 'bo-noi');
const tep = (duLieu, ten, duoi) => { if (!RE_TEN.test(ten ?? '')) throw new Error(`BO_NOI: tên «${ten}» không hợp lệ`); return join(thuMuc(duLieu), `${ten}.${duoi}`); };

/** Trả { ten, ban, nenTang, canhBao, ma } hoặc ném GOI_HONG / GOI_SAI_CHU_KY. */
export function moGoiBoNoi(chu, khoaCong) {
  const g = moGoi(chu, khoaCong, NHAN_BO_NOI); const lay = (f) => g.tep.find((t) => t.duong === f)?.nd; const { ten, nenTang, canhBao } = JSON.parse(lay('ban.json')); const ma = lay(`bo-noi/${ten}.mjs`);
  if (!RE_TEN.test(ten ?? '') || !/^[A-Z_]{3,40}$/.test(nenTang ?? '') || typeof canhBao !== 'string' || !ma) throw new Error('GOI_HONG: không phải gói bộ nối');
  if (soBan(g.nodeToiThieu, process.versions.node) > 0) throw new Error('CAN_BO_CAI: bộ nối này cần tải bộ cài Connector mới');
  return { ten, ban: g.ban, nenTang, canhBao, ma };
}

export function dsBoNoi(duLieu, khoaCong) {
  let ds = []; try { ds = readdirSync(thuMuc(duLieu)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return ds.filter((f) => /^[a-z][a-z0-9-]*\.ncgoi$/.test(f)).sort().map((f) => {
    const ten = f.slice(0, -6); const co = docJson(tep(duLieu, ten, 'json'), {});
    try {
      const g = moGoiBoNoi(readFileSync(join(thuMuc(duLieu), f), 'utf8'), khoaCong); if (g.ten !== ten) throw new Error('GOI_HONG: tên gói không khớp tên tệp');
      return { ...g, bat: co.bat === true };
    } catch (e) { return { ten, bat: co.bat === true, loi: e.message }; }
  });
}

/** Cài hoặc thay gói. Cài mới thì tắt; thay bản thì giữ nguyên bật tắt. Không nhận bản cũ hơn. */
export function themBoNoi(duLieu, chu, khoaCong) {
  const g = moGoiBoNoi(chu, khoaCong); const cu = dsBoNoi(duLieu, khoaCong).find((x) => x.ten === g.ten);
  if (cu?.ban && soBan(g.ban, cu.ban) < 0) throw new Error(`BAN_CU: máy đang có bộ nối ${g.ten} ${cu.ban}, mới hơn gói này (${g.ban})`);
  mkdirSync(thuMuc(duLieu), { recursive: true, mode: 0o700 }); ghiTep(tep(duLieu, g.ten, 'ncgoi'), chu);
  return { ...g, bat: cu?.bat === true };
}
export function datBatBoNoi(duLieu, khoaCong, ten, bat) {
  const g = dsBoNoi(duLieu, khoaCong).find((x) => x.ten === ten);
  if (!g) throw new Error(`BO_NOI: chưa cài bộ nối «${ten}»`);
  if (bat && g.loi) throw new Error(g.loi);
  ghiJson(tep(duLieu, ten, 'json'), { bat, ...(bat ? { dongYLuc: new Date().toISOString() } : {}) });
  return g;
}
export function boBoNoi(duLieu, ten) { for (const d of ['json', 'ncgoi']) rmSync(tep(duLieu, ten, d), { force: true }); }

/** Mở các bộ nối đang bật → { [nền tảng]: tao }. Một gói hỏng không làm hỏng lõi hay bộ nối khác. */
export async function napBoNoi(duLieu, khoaCong, log = () => {}) {
  const ra = {};
  for (const g of dsBoNoi(duLieu, khoaCong)) {
    if (!g.bat) continue;
    try {
      if (g.loi) throw new Error(g.loi);
      const { boNoi } = await import(`data:text/javascript;base64,${Buffer.from(g.ma).toString('base64')}`);
      if (typeof boNoi !== 'function') throw new Error('GOI_HONG: thiếu hàm boNoi');
      ra[g.nenTang] = boNoi; log('tin', 'bo-noi', { ten: g.ten, ban: g.ban });
    } catch (e) { log('loi', 'bo-noi', { ten: g.ten, loi: String(e.message).slice(0, 200) }); }
  }
  return ra;
}

const CACH_DUNG = 'Dùng: bo-noi ds | them <tên | tệp .ncgoi> | bat <tên> --chap-nhan-rui-ro | tat <tên> | bo <tên>';
/** Lệnh chung cho bản cài và Docker. Trả { ma, doi }: doi = true thì phải mở lại lõi. tai(path) → { status, json }. */
export async function lenhBoNoi([viec, ten], { duLieu, khoaCong, dongY = false, hoi = null, tai = null, noi = console.log }) {
  if (viec === 'ds') { const ds = dsBoNoi(duLieu, khoaCong); noi(ds.length ? ds.map((x) => `${x.ten} ${x.ban ?? ''}: ${x.loi ?? (x.bat ? 'đang bật' : 'đang tắt')}`).join('\n') : 'Chưa cài bộ nối nào.'); return { ma: 0, doi: false }; }
  if (!ten || !['them', 'bat', 'tat', 'bo'].includes(viec)) { noi(CACH_DUNG); return { ma: 2, doi: false }; }
  if (viec === 'them') {
    let chu;
    if (ten.endsWith('.ncgoi')) chu = readFileSync(ten, 'utf8');
    else {
      if (!RE_TEN.test(ten)) throw new Error(`BO_NOI: tên «${ten}» không hợp lệ`);
      const r = tai ? await tai(`/connector/bo-noi-${ten}.ncgoi`) : null; if (r?.status !== 200 || !r.json?.than) throw new Error(`BO_NOI: không tải được bộ nối «${ten}» từ máy chủ`);
      chu = JSON.stringify(r.json);
    }
    const g = themBoNoi(duLieu, chu, khoaCong);
    noi(`Đã cài bộ nối ${g.ten} ${g.ban}, ${g.bat ? 'đang bật' : `đang tắt.\n${g.canhBao}\nBật: bo-noi bat ${g.ten}`}`);
    return { ma: 0, doi: g.bat };
  }
  if (viec === 'bat') {
    const g = dsBoNoi(duLieu, khoaCong).find((x) => x.ten === ten);
    if (g?.canhBao) noi(g.canhBao);
    if (g && !dongY && !(hoi && /^dong y$/i.test(await hoi('Gõ «dong y» để bật, phím khác để thôi: ')))) { noi('Chưa bật. Đồng ý thì thêm --chap-nhan-rui-ro'); return { ma: 4, doi: false }; }
  }
  if (viec === 'bo') boBoNoi(duLieu, ten); else datBatBoNoi(duLieu, khoaCong, ten, viec === 'bat');
  noi(`${{ bat: 'Đã bật', tat: 'Đã tắt', bo: 'Đã gỡ' }[viec]} bộ nối ${ten}.`);
  return { ma: 0, doi: true };
}
