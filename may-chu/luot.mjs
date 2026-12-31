// Một lượt của Agent: xét luật trước, luật không dừng thì tra bảng sản phẩm và kho tri thức rồi mới gọi mô hình.
// Mỗi hội thoại chỉ chạy một lượt một lúc. Người tiếp quản giữa chừng thì câu của Agent không được ghi.
import { createHash, randomBytes } from 'node:crypto';
import { GIONG_TRONG, cauTheoGiong, viecKhongChac } from '../api/lib/agent/giong.mjs';
import { dungTruocMoHinh, phutTrongNgay, viecCua, xetDu } from '../api/lib/agent/luat.mjs';
import { CAU_CHO_NHAN_VIEN, dungLichSu, khoiChoNhanVien, moDauKhiCho } from '../api/lib/agent/ngu-canh.mjs';
import { chayQuyTrinh, dongDuLieu } from '../api/lib/agent/quy-trinh.mjs';
import { lamSach } from '../api/lib/agent/rao-noi-dung.mjs';
import { cauTuBang, giaHien, tinhTrang, traSanPham } from '../api/lib/agent/san-pham.mjs';
import { boDauTrich, dongNguon, laXaGiao, traLoiChung } from '../api/lib/agent/vai-chung.mjs';
import { themVaoBang } from '../api/lib/tri-thuc.mjs';

const SO_TIN = 40; const TRAN_LUOT_LIEN = 5;
export const CHUNG_MAC_DINH = { tenDoanhNghiep: 'Cửa hàng', cauChao: 'Chào bạn, bạn cần hỏi gì ạ?', muiGio: 'Asia/Ho_Chi_Minh', datLich: null };
class MatQuyen extends Error { dungLuot = true; }
const bamQuyTrinh = (l) => createHash('sha256').update(JSON.stringify(viecCua(l, 'QUY_TRINH'))).digest('hex').slice(0, 16);

/** guiRa(hoiThoai, maTin, chu): đưa tin tới kênh ngoài; web chat tự lấy tin nên không cần. */
export function taoLuot({ kho, triThuc, layMoHinh = () => null, guiRa = async () => {}, now = Date.now, log = () => {} }) {
  const dangChay = new Map(); const tim = (cau) => triThuc.tim(cau);
  const cauHinh = () => ({ chung: { ...CHUNG_MAC_DINH, ...kho.docCauHinh('chung', {}) }, giong: kho.docCauHinh('giong', GIONG_TRONG), sanPham: kho.docCauHinh('sanPham', []) });
  /** Nguồn dữ kiện để xét luật. baoLoi nhận lý do khi không phân loại được ý khách. */
  const nguonXet = ({ cau, sanPham, moHinh, ma, baoLoi }) => ({
    coKienThuc: async () => traSanPham(sanPham, cau).dong.length > 0 || themVaoBang([], (await tim(cau)).ketQua).length > 0,
    yDinh: async (ds) => { if (!moHinh || !cau) { if (!moHinh) baoLoi('Chưa đặt mô hình nên không đoán được ý khách'); return []; } try { return await moHinh.phanLoai({ cau, ds, ma }); } catch (e) { baoLoi(e.message); return []; } },
  });
  const phutCua = (chung) => phutTrongNgay(now(), chung.muiGio, 'UTC');

  /** Các việc một bước của quy trình được làm. hoi(o) = gọi vai chung, chưa gửi gì cho khách. */
  const viecQuyTrinh = ({ sanPham, moHinh, hoi, conGiu, congCu }) => ({
    conGiu, goiApi: async () => ({ ok: false, loi: 'bản này chưa có công cụ API' }),
    async traDuLieu(nguon, cau) {
      congCu.push(nguon === 'SAN_PHAM' ? 'tra_san_pham' : 'tra_tri_thuc');
      if (nguon === 'SAN_PHAM') {
        const { dong, muc } = traSanPham(sanPham, cau); const [sp] = dong; if (!sp) return { ok: false, loi: 'bảng sản phẩm không có món này' };
        return { ok: true, giaTri: { chu: boDauTrich(cauTuBang(dong.map((x, i) => ({ sp: x, n: i + 1 })))), soMon: dong.length, ...(muc === 'DU' && dong.length === 1 ? { ten: sp.ten, gia: giaHien(sp) ?? '', tinhTrang: tinhTrang(sp) } : {}) } };
      }
      const doan = themVaoBang([], (await tim(cau)).ketQua).slice(0, 3);
      return doan.length ? { ok: true, giaTri: { chu: doan.map((d) => String(d.noiDung).slice(0, 900)).join('\n') } } : { ok: false, loi: 'kiến thức không có nội dung này' };
    },
    async moHinh({ chiDan, duLieu }) {
      if (!moHinh) return { chu: null, nguon: [], congCu: [], nguoi: null, khongChac: true, loi: 'chưa đặt mô hình' };
      let nguoi = null;
      const r = await hoi({ chiDan, duLieuCo: dongDuLieu(duLieu), vai: { datLich: null }, hanhDong: { chuyenNguoi: async (ly) => { nguoi = typeof ly === 'string' ? ly : ly?.lyDo ?? 'Khách cần gặp người'; return { ok: true, daChuyen: true }; }, ghiTomTat: async () => {}, guiChu: async () => {}, ghiLead: async () => {} } });
      congCu.push(...r.congCu); return { chu: r.traLoi && boDauTrich(r.traLoi), nguon: r.nguon, congCu: r.congCu, nguoi, khongChac: r.khongChac };
    },
  });
  const hoiChung = ({ lichSu, chung, giong, sanPham, moHinh, ma, tenKenh, tenKhach = null, chuThuong, cho = null }) => (o) => traLoiChung({
    lichSu, vai: { datLich: chung.datLich }, loiDan: { ten: chung.tenDoanhNghiep, tenKenh, tenKhach, trangDangXem: null, chuThuong }, them: khoiChoNhanVien(cho), giong, ma, sanPham, tim, goiMoHinh: (v) => moHinh.hoi(v), ...o,
  });

  async function motLuot(id) {
    const c = kho.doc(id); if (!c || c.cheDo !== 'AUTO') return false; const moHinh = layMoHinh();
    const tin = kho.dsTin(id, { cuoi: SO_TIN }); const moi = tin.filter((t) => t.huong === 'IN' && t.id > c.daXuLy); if (!moi.length) return false;
    const denTin = moi.at(-1).id; const cau = moi.map((t) => lamSach(t.chu)).join('\n').trim(); const tinCuoiRa = tin.findLast((t) => t.nguon === 'AGENT')?.chu ?? null;
    const { chung, giong, sanPham } = cauHinh(); const luat = kho.docCauHinh('luat', []);
    const ma = randomBytes(6).toString('hex'); const chuThuong = c.kenh !== 'WEB_CHAT'; const vet = { hoiThoai: id, luat: null, mau: null, congCu: [] };

    let vetTin = {};
    const gui = async (chu, { daBao = false } = {}) => {
      const maTin = kho.tinAgent({ id, epoch: c.epoch, chu, denTin, daBao, vet: { ...vetTin, ...(vet.congCu.length ? { congCu: [...new Set(vet.congCu)] } : {}), ...(vet.mau ? { moHinh: vet.mau } : {}) } }); if (!maTin) throw new MatQuyen('Người đã tiếp quản');
      await guiRa(c, maTin, chu); vet.daGui = true;
    };
    const goiNguoi = (lyDo, o) => kho.choNguoi(id, String(lyDo).slice(0, 200), o);
    const xong = () => { kho.xongLuot(id, denTin); log('luot', vet); return true; };

    const lichSu = dungLichSu(tin.map((t) => ({ dir: t.huong, text: t.huong === 'IN' ? lamSach(t.chu) : t.chu.split('\n\nNguồn:\n')[0], att: t.dinhKem, bot: t.nguon === 'AGENT' })));
    const hoi = hoiChung({ lichSu, chung, giong, sanPham, moHinh, ma, tenKenh: chuThuong ? c.kenh : 'web chat', tenKhach: lamSach(c.tenKhach), chuThuong, cho: c.cho });
    /** Khách đang trả lời dở một quy trình. Luật đã đổi, đã tắt, quá hạn hoặc người đã xen vào thì bỏ. */
    const tt = kho.docQuyTrinh(id); const luatDo = tt && luat.find((l) => l.id === tt.luat && l.bat && viecCua(l, 'QUY_TRINH') && bamQuyTrinh(l) === tt.bam);
    const dang = luatDo && tt.epoch === c.epoch && !(tt.den && now() > tt.den) ? { luat: luatDo, tt } : null; if (tt && !dang) kho.boQuyTrinh(id);
    // đang chờ khách trả lời thì chỉ luật gọi người đứng trên mới cắt ngang được
    const xet = dang ? luat.slice(0, luat.indexOf(dang.luat)).filter((l) => viecCua(l, 'GOI_NGUOI')) : luat;
    const { thang: khop } = await xetDu(xet, { cau, kenh: c.kenh, phut: phutCua(chung), giaiDoan: null }, nguonXet({ cau, sanPham, moHinh, ma, baoLoi: (loi) => { if (moHinh) log('phan-loai-loi', { hoiThoai: id, loi }); } }));
    if (khop && dang) kho.boQuyTrinh(id); const thang = khop ?? dang?.luat ?? null;

    async function luotQuyTrinh(l) {
      const buoc = []; vet.quyTrinh = buoc;
      const r = await chayQuyTrinh(viecCua(l, 'QUY_TRINH'), { tt: khop ? null : dang.tt, cau, now: now(), vet: buoc, viec: viecQuyTrinh({ sanPham, moHinh, hoi, congCu: vet.congCu, conGiu: async () => { const x = kho.doc(id); if (x.cheDo !== 'AUTO' || x.epoch !== c.epoch) throw new MatQuyen('Người đã tiếp quản'); } }) });
      const hong = ['LOI', 'QUA_TRAN'].includes(r.ket); const chu = hong ? [r.gui, cauTheoGiong(giong, 'goiNguoi')].filter(Boolean).join('\n\n') : r.gui; const nguoi = hong ? `Luật «${l.ten}»: ${r.nguoi}` : r.nguoi;
      if (r.ket === 'CHO_KHACH') kho.ghiQuyTrinh(id, { luat: l.id, bam: bamQuyTrinh(l), epoch: c.epoch, buoc: r.buoc, so: r.so, hoi: r.hoi, bien: r.bien, den: r.den }); else kho.boQuyTrinh(id);
      vetTin = { ...vetTin, lyDo: `Quy trình của luật «${l.ten}»`, nguon: (r.nguon ?? []).map(({ tieuDe, url }) => ({ ten: tieuDe, url })) };
      if (chu) await gui(chu, { daBao: !!nguoi }); if (nguoi) goiNguoi(nguoi, { daBao: !!chu });
      return xong();
    }

    if (thang) {
      vet.luat = thang.id ?? thang.ten; vetTin = { luat: { ten: thang.ten }, lyDo: `Tin khớp luật «${thang.ten}»` };
      const the = thang.thi.filter((t) => t.loai === 'GAN_THE').map((t) => t.ten); if (the.length && khop) kho.ganThe(id, the);
      if (viecCua(thang, 'QUY_TRINH')) { try { return await luotQuyTrinh(thang); } catch (e) { if (e.dungLuot || vet.daGui) throw e; log('quy-trinh-loi', { hoiThoai: id, loi: e.message }); kho.boQuyTrinh(id); await gui(cauTheoGiong(giong, 'goiNguoi'), { daBao: true }); goiNguoi(`Luật «${thang.ten}» chạy lỗi`, { daBao: true }); return xong(); } }
      if (dungTruocMoHinh(thang)) {
        const nguoi = viecCua(thang, 'GOI_NGUOI'); const coDinh = viecCua(thang, 'CAU_CO_DINH');
        if (coDinh && coDinh.chu !== tinCuoiRa) await gui(coDinh.chu);
        if (nguoi) goiNguoi(nguoi.lyDo ?? `Luật «${thang.ten}»`, { daBao: !!coDinh });
        return xong();
      }
    }

    const khongChac = async (viec) => {
      const lyDo = `Không chắc câu trả lời. Khách hỏi: ${cau.replace(/\s+/g, ' ')}`; vetTin = { ...vetTin, lyDo: moHinh ? 'Bảng sản phẩm và tài liệu không có điều khách hỏi' : 'Chưa đặt mô hình, bảng sản phẩm không có điều khách hỏi' };
      if (viec !== 'IM_LANG' && !(viec === 'GOI_NGUOI' && c.cho)) await gui(cauTheoGiong(giong, viec === 'HOI_LAI' ? 'hoiLai' : 'goiNguoi'), { daBao: viec === 'GOI_NGUOI' });
      if (viec !== 'HOI_LAI') goiNguoi(lyDo, { daBao: viec === 'GOI_NGUOI' });
      return xong();
    };
    /** Không có mô hình, hoặc mô hình đang hỏng: chỉ nói điều đọc thẳng được từ bảng, còn lại gọi người. */
    const khongMoHinh = async () => {
      if (laXaGiao(cau)) { vetTin = { ...vetTin, lyDo: 'Khách chào, trả câu chào đã đặt' }; await gui(chung.cauChao); return xong(); }
      const r = traSanPham(sanPham, cau);
      if (r.muc === 'DU' && r.dong.length <= 3) { vet.congCu.push('tra_san_pham'); vetTin = { ...vetTin, lyDo: 'Đọc thẳng từ bảng sản phẩm', nguon: r.dong.map((sp) => ({ ten: sp.ten })) }; await gui(boDauTrich(cauTuBang(r.dong.map((sp, i) => ({ sp, n: i + 1 }))))); return xong(); }
      return khongChac(viecKhongChac(giong, tinCuoiRa) ?? 'GOI_NGUOI');
    };
    if (!moHinh) return khongMoHinh();

    let r;
    try {
      r = await hoi({
        chiDan: thang ? viecCua(thang, 'TRA_LOI')?.chiDan ?? null : null,
        hanhDong: {
          ghiLead: async (v) => kho.khachTiemNang({ id, ...v }), chuyenNguoi: async (ly) => { goiNguoi(typeof ly === 'string' ? ly : ly?.lyDo ?? 'Khách cần gặp người'); return { ok: true, daChuyen: true }; },
          ghiTomTat: async () => {}, guiChu: (chu) => gui(chu),
        },
      });
    } catch (e) { if (e.dungLuot) throw e; log('mo-hinh-loi', { hoiThoai: id, loi: e.message }); return vet.daGui ? xong() : khongMoHinh(); }
    vet.mau = moHinh.ten; vet.congCu.push(...r.congCu); vetTin = { ...vetTin, lyDo: vetTin.lyDo ?? (r.nguon.length ? 'Mô hình trả lời từ nguồn đã tra' : 'Mô hình trả lời'), nguon: r.nguon.map((d) => ({ ten: d.tieuDe ?? d.sp?.ten, ...(d.url ? { url: d.url } : {}) })) };
    if (r.khongChac && giong.khongChac) return khongChac(viecKhongChac(giong, tinCuoiRa));
    if (r.traLoi) await gui(moDauKhiCho(c.cho, chuThuong ? boDauTrich(r.traLoi) : r.traLoi + dongNguon(r.nguon), cauTheoGiong(giong, 'dangCho', CAU_CHO_NHAN_VIEN)), { daBao: true });
    return xong();
  }

  /** Xếp một lượt. Tin tới trong lúc lượt trước đang chạy được gộp vào lượt kế. */
  function xep(id) {
    const cu = dangChay.get(id); if (cu) { cu.lai = true; return cu.xong; }
    const o = { lai: false }; dangChay.set(id, o);
    o.xong = (async () => {
      try { for (let i = 0; i < TRAN_LUOT_LIEN; i++) { o.lai = false; if (!(await motLuot(id)) && !o.lai) break; } } catch (e) { log(e.dungLuot ? 'nguoi-tiep-quan' : 'luot-loi', { hoiThoai: id, loi: e.message }); if (!e.dungLuot) kho.choNguoi(id, 'Lượt của Agent bị lỗi, xem nhật ký'); } finally { dangChay.delete(id); }
      if (o.lai && kho.doc(id)?.cheDo === 'AUTO') setImmediate(() => xep(id));
    })();
    return o.xong;
  }
  /** Thử bộ luật với một câu, không ghi gì và không gửi cho ai. traLoi = các câu khách đáp tiếp khi luật là quy trình. */
  async function chayThu({ luat, cau, kenh, traLoi = [], phut = null, coKienThuc = null }) {
    const moHinh = layMoHinh(); const { chung, giong, sanPham } = cauHinh(); const ma = randomBytes(6).toString('hex'); let ghiChu = null;
    const r = await xetDu(luat, { cau, kenh, phut: phut ?? phutCua(chung), giaiDoan: null, ...(coKienThuc == null ? {} : { coKienThuc }) }, nguonXet({ cau, sanPham, moHinh, ma, baoLoi: (loi) => { ghiChu = loi; } }));
    const t = r.thang; const qt = t && viecCua(t, 'QUY_TRINH'); let quyTrinh = null;
    if (qt) {
      try {
        const luot = []; const lichSu = []; let tt = null; let k = null;
        for (const khach of [cau, ...traLoi]) {
          lichSu.push({ role: 'user', content: khach });
          k = await chayQuyTrinh(qt, { tt, cau: khach, now: now(), viec: viecQuyTrinh({ sanPham, moHinh, congCu: [], conGiu: async () => {}, hoi: hoiChung({ lichSu: [...lichSu], chung, giong, sanPham, moHinh, ma, tenKenh: kenh, chuThuong: kenh !== 'WEB_CHAT' }) }) });
          luot.push({ khach, buoc: k.vet, agent: k.gui, chuyenNguoi: k.nguoi }); if (k.gui) lichSu.push({ role: 'assistant', content: k.gui });
          if (k.ket !== 'CHO_KHACH') break; tt = k;
        }
        quyTrinh = { ket: k.ket, soBuoc: k.so, luot, bien: k.bien };
      } catch (e) { quyTrinh = { loi: e.message }; }
    }
    return { khop: t && { viTri: r.viTri, id: t.id ?? null, ten: t.ten, thi: t.thi }, dungTruocMoHinh: !!t && dungTruocMoHinh(t), vet: r.vet, thieu: r.thieu ?? (ghiChu ? 'yDinh' : null), ...(ghiChu ? { ghiChu } : {}), ...(quyTrinh ? { quyTrinh } : {}) };
  }
  return { xep, chayThu, choHet: () => Promise.all([...dangChay.values()].map((o) => o.xong)) };
}
