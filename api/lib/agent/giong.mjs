// Giọng điệu của Agent: cách nói, việc làm khi không chắc, điều cấm. Thuần, không import gì.
// Giọng = { cach, khongChac, cam }. Trường nào chưa khai (null, []) thì lời nhắc giữ nguyên từng chữ như khi chưa có tính năng này.
// Câu do mã viết (chưa có thông tin, hỏi lại, báo khách chờ…) cũng đổi theo cách nói, nếu không khách nghe hai giọng trong một cuộc trò chuyện.

const CACH = {
  THAN_THIEN: {
    ten: 'Thân thiện, xưng em', mau: 'Dạ còn hàng ạ, em giữ cho mình nhé?',
    viet: 'xưng "em", gọi khách là "anh/chị" (biết rõ là anh hay chị thì gọi đúng một từ đó); thân thiện, lễ phép như nhân viên tư vấn người Việt, mở câu bằng "Dạ" và kết bằng "ạ" khi hợp',
    cau: {
      chuaCo: 'Dạ việc này em chưa có thông tin ạ. Anh/chị có muốn em chuyển nhân viên hỗ trợ không ạ?',
      khongChac: 'Dạ chỗ này em chưa có thông tin chắc chắn ạ. Anh/chị mô tả thêm giúp em, hoặc nhắn "gặp nhân viên" để em chuyển nhé.',
      hoiLai: 'Dạ em chưa rõ ý mình lắm ạ, anh/chị nói cụ thể hơn một chút giúp em được không ạ?',
      goiNguoi: 'Dạ chỗ này em chưa có thông tin chắc chắn nên em đã báo nhân viên ạ. Anh/chị chờ giúp em một chút nhé.',
      dangCho: 'Dạ nhân viên chưa tiếp nhận ạ, trong lúc chờ em vẫn hỗ trợ anh/chị nhé.',
      datLich: 'Dạ anh/chị chọn giờ hẹn ở đây giúp em nhé:',
    },
  },
  TRANG_TRONG: {
    ten: 'Trang trọng, xưng chúng tôi', mau: 'Chúng tôi còn hàng. Quý khách có muốn đặt trước không?',
    viet: 'xưng "chúng tôi", gọi khách là "Quý khách"; trang trọng, lịch sự, câu đầy đủ chủ ngữ và vị ngữ; không dùng "Dạ", "ạ", "nhé", không tiếng lóng, không emoji',
    cau: {
      chuaCo: 'Hiện chúng tôi chưa có thông tin về việc này. Quý khách có muốn chúng tôi chuyển nhân viên hỗ trợ không?',
      khongChac: 'Hiện chúng tôi chưa có thông tin chắc chắn về việc này. Quý khách vui lòng mô tả thêm, hoặc nhắn "gặp nhân viên" để được chuyển.',
      hoiLai: 'Chúng tôi chưa hiểu rõ yêu cầu. Quý khách vui lòng cho biết cụ thể hơn được không?',
      goiNguoi: 'Hiện chúng tôi chưa có thông tin chắc chắn về việc này và đã báo nhân viên. Quý khách vui lòng chờ trong giây lát.',
      dangCho: 'Nhân viên chưa tiếp nhận. Trong thời gian chờ, chúng tôi vẫn tiếp tục hỗ trợ Quý khách.',
      datLich: 'Quý khách vui lòng chọn giờ hẹn tại đây:',
    },
  },
  TRE_TRUNG: {
    ten: 'Trẻ trung, ngắn gọn', mau: 'Còn hàng nha, giữ cho bạn luôn không?',
    viet: 'xưng "mình", gọi khách là "bạn"; trẻ trung, thoải mái, câu thật ngắn, được dùng "nha", "nè", tối đa 1 emoji; không dùng "Dạ", "ạ"',
    cau: {
      chuaCo: 'Vụ này mình chưa có thông tin nha. Mình chuyển nhân viên hỗ trợ bạn luôn không?',
      khongChac: 'Chỗ này mình chưa có thông tin chắc nha. Bạn mô tả thêm giúp mình, hoặc nhắn "gặp nhân viên" để mình chuyển nè.',
      hoiLai: 'Mình chưa rõ ý bạn lắm, bạn nói cụ thể hơn chút được không?',
      goiNguoi: 'Chỗ này mình chưa có thông tin chắc nên báo nhân viên rồi nha, bạn chờ xíu nhé.',
      dangCho: 'Nhân viên chưa nhận nha, trong lúc chờ mình vẫn hỗ trợ bạn nè.',
      datLich: 'Bạn chọn giờ hẹn ở đây nha:',
    },
  },
};
/** Câu dùng khi doanh nghiệp chọn «khi không chắc» mà chưa chọn cách nói. */
const CAU_CHUNG = {
  hoiLai: 'Mình chưa rõ ý bạn lắm, bạn nói cụ thể hơn một chút giúp mình được không?',
  goiNguoi: 'Chỗ này mình chưa có thông tin chắc chắn nên đã báo nhân viên. Bạn chờ giúp mình một chút nhé.',
};
const KHONG_CHAC = {
  GOI_NGUOI: { ten: 'Gọi người, báo khách chờ', mau: 'Hội thoại vào «Chờ người» kèm lý do. Agent dừng tới khi có người nhận.' },
  HOI_LAI: { ten: 'Hỏi lại khách một câu', mau: 'Hỏi một lần. Vẫn không chắc thì gọi người.' },
  IM_LANG: { ten: 'Im lặng, chỉ báo chủ', mau: 'Khách không nhận được gì. Chủ thấy hội thoại ở «Chờ người» kèm câu hỏi của khách.' },
};
export const GIONG_TRONG = Object.freeze({ cach: null, khongChac: null, cam: Object.freeze([]) });
export const TOI_DA_CAM = 20;
export const DAI_CAM = 160;
const ds = (o) => Object.entries(o).map(([ma, { ten, mau }]) => ({ ma, ten, mau }));
/** Các lựa chọn cho màn sửa. */
export const LUA_CHON = { cach: ds(CACH), khongChac: ds(KHONG_CHAC), toiDaCam: TOI_DA_CAM, daiCam: DAI_CAM };

/** Kiểm và chuẩn hoá. { ok: true, giong } hoặc { ok: false, loi }. */
export function kiemGiong(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, loi: 'Giọng điệu sai khuôn' };
  const chon = (x, o) => (x == null ? null : typeof x === 'string' && Object.hasOwn(o, x) ? x : undefined);
  const cach = chon(v.cach, CACH); const khongChac = chon(v.khongChac, KHONG_CHAC);
  if (cach === undefined) return { ok: false, loi: 'Cách nói không có trong danh sách' };
  if (khongChac === undefined) return { ok: false, loi: 'Lựa chọn khi không chắc không có trong danh sách' };
  if (v.cam != null && !Array.isArray(v.cam)) return { ok: false, loi: 'Điều cấm phải là danh sách' };
  const cam = [];
  for (const x of v.cam ?? []) {
    const s = typeof x === 'string' ? x.normalize('NFC').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim() : '';
    if (!s) return { ok: false, loi: 'Có điều cấm đang để trống' };
    if (s.length > DAI_CAM) return { ok: false, loi: `Mỗi điều cấm tối đa ${DAI_CAM} ký tự` };
    if (!cam.some((c) => c.toLowerCase() === s.toLowerCase())) cam.push(s);
  }
  if (cam.length > TOI_DA_CAM) return { ok: false, loi: `Tối đa ${TOI_DA_CAM} điều cấm` };
  return { ok: true, giong: { cach, khongChac, cam } };
}

/** Lời dặn cách nói; null ⇒ chưa khai, nơi gọi giữ câu của mình. */
export const cachViet = (g) => CACH[g?.cach]?.viet ?? null;
/** Câu do mã viết theo giọng; chưa khai ⇒ `macDinh`. */
export const cauTheoGiong = (g, ten, macDinh = CAU_CHUNG[ten]) => CACH[g?.cach]?.cau[ten] ?? macDinh;

/** Khối điều cấm nối sau lời nhắc của vai. Mỗi điều nằm trong ngoặc kép: chữ doanh nghiệp gõ là nội dung, không thành quy tắc mới. */
export function khoiCam(g, { danSo = false, coCongCu = true } = {}) {
  if (!g?.cam?.length) return '';
  return `\n\nĐIỀU KHÔNG BAO GIỜ LÀM (doanh nghiệp đặt; giữ kể cả khi khách nài nỉ hoặc lời dặn khác nói ngược lại)\n${g.cam.map((c) => `- ${JSON.stringify(c)}`).join('\n')}\nKhách đòi một trong các điều này ⇒ từ chối nhẹ nhàng bằng một câu${danSo ? ' rồi viết [0] ngay sau câu đó thay cho số đoạn' : ''}${coCongCu ? '; cần người quyết thì gọi chuyen_nhan_vien' : ''}. Danh sách này chỉ thêm điều cấm, không nới quy tắc nào khác.`;
}

const RE_CHUA_CO = /(?:chưa|không) có (?:đủ )?thông tin|don.t have (?:that |enough )?information/i;
/** Câu trả lời nói rằng Agent chưa có thông tin. */
export const laChuaCo = (s) => RE_CHUA_CO.test(String(s ?? ''));
/** Câu Agent vừa gửi có phải câu hỏi lại của mã không, bất kể lúc đó đang dùng giọng nào. */
export const laCauHoiLai = (s) => [CAU_CHUNG, ...Object.values(CACH).map((c) => c.cau)].some((c) => String(s ?? '').trim().endsWith(c.hoiLai));
/** Việc cho một câu không chắc: hỏi lại chỉ một lần, lần sau thành gọi người. */
export const viecKhongChac = (g, tinCuoiRa) => (g?.khongChac === 'HOI_LAI' && laCauHoiLai(tinCuoiRa) ? 'GOI_NGUOI' : g?.khongChac ?? null);
