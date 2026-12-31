/** Việc máy chủ trong may-chu/ chưa làm được thì để false, màn hình không hiện nút. */
export interface Ban {
  /** Nơi giữ ảnh có đường dẫn không kèm tên miền. */
  gocTep: string;
  guiTep: boolean;
  dayCauSai: boolean;
  hoSoKhach: boolean;
  nhieuNguoi: boolean;
  csdl: boolean;
  nhungTriThuc: boolean;
  goiApi: boolean;
  /** Có khoá mô hình chung để dùng khi chưa nhập khoá riêng. */
  khoaChung: boolean;
  llmQuaConnector: boolean;
  soDoLlm: boolean;
  /** Mô hình được nằm trên máy hoặc mạng nội bộ. */
  llmNoiBo: boolean;
  kenhLuat: readonly { ma: string; ten: string }[];
  phuMay: string;
  /** Việc Agent đã làm, hiện trong nhật ký. */
  congCu: Readonly<Record<string, string>>;
}

export const BAN: Ban = {
  gocTep: '',
  guiTep: false,
  dayCauSai: false,
  hoSoKhach: false,
  nhieuNguoi: false,
  csdl: false,
  nhungTriThuc: false,
  goiApi: false,
  khoaChung: false,
  llmQuaConnector: false,
  soDoLlm: false,
  llmNoiBo: true,
  kenhLuat: [
    { ma: 'WEB_CHAT', ten: 'Web chat' },
    { ma: 'ZALO_PERSONAL', ten: 'Zalo cá nhân' },
  ],
  phuMay: 'Nick Zalo chạy trên máy này. Web chat không cần.',
  congCu: {
    tra_san_pham: 'tra bảng sản phẩm',
    tra_tri_thuc: 'tra tài liệu',
    tao_lead: 'ghi liên hệ của khách',
    chuyen_nhan_vien: 'chuyển cho nhân viên',
    dat_lich: 'đặt lịch hẹn',
    gan_the: 'gắn thẻ',
  },
};
