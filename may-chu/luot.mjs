// Một lượt của Agent: xét luật trước, luật không dừng thì tra bảng sản phẩm và kho tri thức rồi mới gọi mô hình.
// Mỗi hội thoại chỉ chạy một lượt một lúc. Người tiếp quản giữa chừng thì câu của Agent không được ghi.
import { randomBytes } from 'node:crypto';
import { GIONG_TRONG, cauTheoGiong, viecKhongChac } from '../api/lib/agent/giong.mjs';
import { dungTruocMoHinh, phutTrongNgay, viecCua, xetDu } from '../api/lib/agent/luat.mjs';
import { CAU_CHO_NHAN_VIEN, dungLichSu, khoiChoNhanVien, moDauKhiCho } from '../api/lib/agent/ngu-canh.mjs';
import { lamSach } from '../api/lib/agent/rao-noi-dung.mjs';
import { cauTuBang, traSanPham } from '../api/lib/agent/san-pham.mjs';
import { boDauTrich, dongNguon, laXaGiao, traLoiChung } from '../api/lib/agent/vai-chung.mjs';
import { themVaoBang } from '../api/lib/tri-thuc.mjs';

const SO_TIN = 40; const TRAN_LUOT_LIEN = 5;
export const CHUNG_MAC_DINH = { tenDoanhNghiep: 'Cửa hàng', cauChao: 'Chào bạn, bạn cần hỏi gì ạ?', muiGio: 'Asia/Ho_Chi_Minh', datLich: null };
class MatQuyen extends Error { dungLuot = true; }

/** guiRa(hoiThoai, maTin, chu): đưa tin tới kênh ngoài; web chat tự lấy tin nên không cần. */
export function taoLuot({ kho, triThuc, moHinh = null, guiRa = async () => {}, now = Date.now, log = () => {} }) {
  const dangChay = new Map();

  async function motLuot(id) {
    const c = kho.doc(id); if (!c || c.cheDo !== 'AUTO') return false;
    const tin = kho.dsTin(id, { cuoi: SO_TIN }); const moi = tin.filter((t) => t.huong === 'IN' && t.id > c.daXuLy); if (!moi.length) return false;
    const denTin = moi.at(-1).id; const cau = moi.map((t) => lamSach(t.chu)).join('\n').trim(); const tinCuoiRa = tin.findLast((t) => t.nguon === 'AGENT')?.chu ?? null;
    const chung = { ...CHUNG_MAC_DINH, ...kho.docCauHinh('chung', {}) }; const giong = kho.docCauHinh('giong', GIONG_TRONG); const luat = kho.docCauHinh('luat', []); const sanPham = kho.docCauHinh('sanPham', []);
    const ma = randomBytes(6).toString('hex'); const chuThuong = c.kenh !== 'WEB_CHAT'; const vet = { hoiThoai: id, luat: null, mau: null, congCu: [] };

    const gui = async (chu, { daBao = false } = {}) => {
      const maTin = kho.tinAgent({ id, epoch: c.epoch, chu, denTin, daBao }); if (!maTin) throw new MatQuyen('Người đã tiếp quản');
      await guiRa(c, maTin, chu); vet.daGui = true;
    };
    const goiNguoi = (lyDo, o) => kho.choNguoi(id, String(lyDo).slice(0, 200), o);
    const xong = () => { kho.xongLuot(id, denTin); log('luot', vet); return true; };

    const { thang } = await xetDu(luat, { cau, kenh: c.kenh, phut: phutTrongNgay(now(), chung.muiGio, 'UTC') }, {
      giaiDoan: () => null,
      coKienThuc: async () => traSanPham(sanPham, cau).dong.length > 0 || themVaoBang([], (await triThuc.tim(cau)).ketQua).length > 0,
      yDinh: async (ds) => { if (!moHinh || !cau) return []; try { return await moHinh.phanLoai({ cau, ds, ma }); } catch (e) { log('phan-loai-loi', { hoiThoai: id, loi: e.message }); return []; } },
    });
    if (thang) {
      vet.luat = thang.id ?? thang.ten;
      const the = thang.thi.filter((t) => t.loai === 'GAN_THE').map((t) => t.ten); if (the.length) kho.ganThe(id, the);
      if (dungTruocMoHinh(thang)) {
        const nguoi = viecCua(thang, 'GOI_NGUOI'); const coDinh = viecCua(thang, 'CAU_CO_DINH');
        if (coDinh && coDinh.chu !== tinCuoiRa) await gui(coDinh.chu);
        if (nguoi) goiNguoi(nguoi.lyDo ?? `Luật «${thang.ten}»`, { daBao: !!coDinh });
        return xong();
      }
    }

    const khongChac = async (viec) => {
      const lyDo = `Không chắc câu trả lời. Khách hỏi: ${cau.replace(/\s+/g, ' ')}`;
      if (viec !== 'IM_LANG' && !(viec === 'GOI_NGUOI' && c.cho)) await gui(cauTheoGiong(giong, viec === 'HOI_LAI' ? 'hoiLai' : 'goiNguoi'), { daBao: viec === 'GOI_NGUOI' });
      if (viec !== 'HOI_LAI') goiNguoi(lyDo, { daBao: viec === 'GOI_NGUOI' });
      return xong();
    };
    /** Không có mô hình, hoặc mô hình đang hỏng: chỉ nói điều đọc thẳng được từ bảng, còn lại gọi người. */
    const khongMoHinh = async () => {
      if (laXaGiao(cau)) { await gui(chung.cauChao); return xong(); }
      const r = traSanPham(sanPham, cau);
      if (r.muc === 'DU' && r.dong.length <= 3) { vet.congCu.push('tra_san_pham'); await gui(boDauTrich(cauTuBang(r.dong.map((sp, i) => ({ sp, n: i + 1 }))))); return xong(); }
      return khongChac(viecKhongChac(giong, tinCuoiRa) ?? 'GOI_NGUOI');
    };
    if (!moHinh) return khongMoHinh();

    let r;
    try {
      r = await traLoiChung({
        lichSu: dungLichSu(tin.map((t) => ({ dir: t.huong, text: t.huong === 'IN' ? lamSach(t.chu) : t.chu.split('\n\nNguồn:\n')[0], att: t.dinhKem, bot: t.nguon === 'AGENT' }))),
        vai: { datLich: chung.datLich }, loiDan: { ten: chung.tenDoanhNghiep, tenKenh: chuThuong ? c.kenh : 'web chat', tenKhach: lamSach(c.tenKhach), trangDangXem: null, chuThuong },
        them: khoiChoNhanVien(c.cho), chiDan: thang ? viecCua(thang, 'TRA_LOI')?.chiDan ?? null : null, giong, ma, sanPham, tim: (q) => triThuc.tim(q), goiMoHinh: (o) => moHinh.hoi(o),
        hanhDong: {
          ghiLead: async (v) => kho.khachTiemNang({ id, ...v }), chuyenNguoi: async (ly) => { goiNguoi(typeof ly === 'string' ? ly : ly?.lyDo ?? 'Khách cần gặp người'); return { ok: true, daChuyen: true }; },
          ghiTomTat: async () => {}, guiChu: (chu) => gui(chu),
        },
      });
    } catch (e) { if (e.dungLuot) throw e; log('mo-hinh-loi', { hoiThoai: id, loi: e.message }); return vet.daGui ? xong() : khongMoHinh(); }
    vet.mau = moHinh.ten; vet.congCu.push(...r.congCu);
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
  return { xep, choHet: () => Promise.all([...dangChay.values()].map((o) => o.xong)) };
}
