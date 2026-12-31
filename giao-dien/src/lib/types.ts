export type TabAgent = 'hop-thu' | 'ket-noi' | 'llm' | 'du-lieu' | 'quy-trinh' | 'san-pham' | 'luyen' | 'cham' | 'doi' | 'workspace';

export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'AGENT';

export interface Workspace {
  id: number;
  name: string;
  role: WorkspaceRole;
  plan?: string | null;
  chuyenCuoi?: string | null;
}

export interface TuyChinh {
  ngonNgu: 'vi' | 'en';
  muiGio: string;
  giaoDien: 'sang' | 'toi' | 'theo-may';
  mauNhan: string | null;
  dinhDangNgay: 'dd/MM/yyyy' | 'yyyy-MM-dd' | 'MM/dd/yyyy';
  chuong: 'mac-dinh' | 'ting' | 'gion' | 'tram' | 'tat';
  amLuong: number;
  hinhThuc: { amThanh: boolean; trinhDuyet: boolean; huyHieu: boolean };
  gioIm: { bat: boolean; tu: string; den: string };
  soDongTrang: number;
  hienTenKhach: boolean;
}

export interface TuyChinhRes {
  ok: true;
  canEditWorkspace?: boolean;
  workspace: Partial<TuyChinh>;
  caNhan: Partial<TuyChinh>;
  hieuLuc: TuyChinh;
  macDinh: TuyChinh;
}

export interface WorkspaceMember {
  userId: string;
  email: string;
  name: string | null;
  role: WorkspaceRole;
  duocDungTroLy?: boolean;
}

export interface WorkspaceInvite {
  code: string;
  role: 'ADMIN' | 'AGENT';
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
}

export interface ThanhVienRes {
  ok: true;
  canManage: boolean;
  members: WorkspaceMember[];
  invites: WorkspaceInvite[];
}

export interface ChannelRef {
  id: number;
  type: string;
  displayName: string;
  status?: string;
  tenantId?: number | null;
}

export interface TagRef {
  id: number;
  name: string;
  color: string;
}

export interface StaffRef {
  id: string;
  name: string;
  role: string;
  tenantId?: number | null;
}

export interface GroupRef {
  id: number;
  ten: string;
  soNguoi: number;
}

export interface HopThuMeta {
  ok: true;
  tenants: Workspace[];
  tenant: Workspace | null;
  me: { id: string; role: WorkspaceRole; quanLy: boolean; coGhi: boolean } | null;
  kenh: ChannelRef[];
  the: TagRef[];
  nhanVien: StaffRef[];
  nhom: GroupRef[];
  gioiHan: boolean;
  ghiBat: boolean;
}

export type ConvStatus = 'OPEN' | 'PENDING' | 'CLOSED' | 'SNOOZED';
export type AgentMode = 'AUTO' | 'HUMAN' | 'PAUSED';

export interface ZaloNickRef {
  convId: number;
  channelId: number;
  displayName: string;
  lastMessageAt: string | null;
}

export interface ConvItem {
  id: number;
  status: ConvStatus;
  snoozedUntil: string | null;
  unreadCount: number;
  assignedAgentId: string | null;
  contactName: string;
  contactAvatar: string | null;
  nhom: boolean;
  lastMessageAt: string | null;
  updatedAt: string | null;
  channel: { id: number; type: string; displayName: string };
  giaiDoan: string | null;
  lastMessage: { direction: 'IN' | 'OUT'; moTa: string } | null;
  tags: TagRef[];
  choTuLuc: string | null;
  choLauLuc: string | null;
  goiNhoLuc: string | null;
  troLyGiu: boolean;
  khop?: string;
  /** Khi cùng một nhóm Zalo xuất hiện ở nhiều nick (đã xác minh trùng mã tin toàn cục). */
  zaloNicks?: ZaloNickRef[];
}

export interface HopThuListRes {
  ok: true;
  items: ConvItem[];
  nextCursor: string | null;
  total: number | null;
  dem?: { all: number; canXuLy: number; me: number; unassigned: number; unread: number; khachCho?: number };
}

export interface MessageAttachment {
  type: string;
  url?: string | null;
  name?: string;
}

export interface MessageThoai {
  trangThai: 'xong' | 'khong-chac' | 'loi';
  chu?: string;
  tinCay?: number;
  lyDo?: string;
  giay?: number;
  ms?: number;
  model?: string;
}

export interface MessageItem {
  id: string;
  direction: 'IN' | 'OUT';
  agentId: string | null;
  agentName: string | null;
  agentAvatar: string | null;
  text: string;
  attachments: MessageAttachment[];
  /** Người nhắn trong nhóm chat. */
  senderName?: string | null;
  /** Chữ chuyển từ tin thoại trên máy chủ. */
  thoai?: MessageThoai | null;
  isBot: boolean;
  isInternal: boolean;
  thuHoi?: boolean;
  deliveryStatus: string;
  sentAt: string | null;
  traLoi?: { id: string; direction: 'IN' | 'OUT'; tomTat: string } | null;
  localFail?: string;
  /** Zalo đã cấp mã cho tin, điều kiện để thu hồi. */
  coMaZalo?: boolean;
  danhDau?: boolean;
  ghim?: boolean;
  xoaPhiaToi?: boolean;
  /** null: không áp dụng. Rỗng: xoá được. Có chữ: lý do không xoá được. */
  xoaCaNhom?: string | null;
}

export interface PinRef {
  id: string;
  ten: string | null;
  tomTat: string;
}

export interface ActivityItem {
  id: string;
  loai: string;
  luc: string;
  nguoi: { id: string; ten: string } | null;
  chiTiet: Record<string, unknown> | null;
}

export type CustomerTag = TagRef & { nguon?: 'TAY' | 'TRO_LY' };

export interface TaskItem {
  id: number;
  noiDung: string;
  trangThai: 'MOI' | 'DANG_LAM' | 'XONG';
  hanLuc: string | null;
  quaHan: boolean;
  nguoiPhuTrach: { id: string; ten: string } | null;
}

export interface ThreadDetailRes {
  ok: true;
  coThem: boolean;
  items: MessageItem[];
  ghim?: PinRef[];
  hoiThoai: {
    id: number;
    tenantId: number;
    contactName: string;
    contactAvatar: string | null;
    status: ConvStatus;
    snoozedUntil: string | null;
    unreadCount: number;
    agentMode: AgentMode;
    assignedAgentId: string | null;
    nhom: boolean;
    channel: { id: number; type: string; displayName: string };
    lastInboundAt: string | null;
    tags: TagRef[];
    hoSo: {
      contactId: number;
      giaiDoan: string | null;
      phone: string | null;
      email: string | null;
      note: string | null;
    } | null;
    zaloNicks?: ZaloNickRef[];
  };
}

export interface CannedItem {
  id: number;
  shortcut: string;
  title: string;
  content: string;
}

export interface ViSaoRes {
  ok: true;
  nguon?: { ten?: string; tieuDe?: string; url?: string }[];
  luat?: { ten?: string } | string | null;
  lyDo?: string | null;
  tomTat?: string | null;
  [k: string]: unknown;
}

export interface KetNoiChannel {
  id: number;
  type: string;
  displayName: string;
  status: string;
  aiTraLoi: string | null;
  aiTheoDoi: boolean | null;
  coCredential: boolean;
  createdAt: string | null;
  hoiThoai7Ngay: number;
  tinKhachCuoi: string | null;
  maNhung?: string;
  /** Chỉ có ở TikTok cá nhân. */
  tinHieu?: TinHieuTiktok;
}

/** Nick Zalo cá nhân chạy trên máy chủ. */
export interface KetNoiNick {
  id: number;
  channelId: number | null;
  displayName: string;
  status: string;
  /** Giờ UTC dạng CSDL. */
  lastSeenAt: string | null;
  /** Nick tạo rồi mà chưa từng quét mã. */
  chuaQuet: boolean;
  soNhom: number;
  soNhomBat: number;
  matNhip: boolean;
}

export interface ZaloQrRes {
  ok: true;
  accountStatus: string;
  qr: { image: string | null; state: string | null; hetHan: boolean };
  conLaiGiay: number;
}

export interface TroLyNhomKenh {
  id: number;
  ten: string;
  nhom: { id: number; ten: string; vai: string | null; nguoi: number | null }[];
  nguoi: { id: number; ten: string }[];
}

export interface TroLyNhomRes {
  ok: true;
  duocSua: boolean;
  ghiBat: boolean;
  /** Công tắc chung của trợ lý nhóm ở trang Cronjobs. */
  dangChay: boolean;
  vai: { ma: string; ten: string; moTa: string }[];
  kenh: TroLyNhomKenh[];
}

export interface KetNoiRes {
  ok: true;
  tenants: Workspace[];
  tenant: Workspace | null;
  canManage: boolean;
  ghiBat: boolean;
  baseUrl: string;
  /** Chế độ trợ lý của workspace, áp cho kênh có aiTraLoi = null. */
  aiTraLoiChung?: string | null;
  channels: KetNoiChannel[];
  nicks?: KetNoiNick[];
}

/** Nhịp của tài khoản TikTok chạy trên máy chủ. */
export interface TinHieuTiktok {
  luc: number | null;
  mat: boolean;
  hetPhien: boolean;
}

export interface ConnectorTaiVe {
  ban: string;
  win: string | null;
  macArm: string | null;
  macX64: string | null;
}

export interface ConnectorLlmState {
  sanSang: boolean;
  moHinh: string[];
  songSongToiDa: number;
  dangChay: number;
  loi: string | null;
}

export interface ConnectorMay {
  id: string;
  ten: string;
  os: string;
  phienBan: string;
  trangThai: 'PENDING' | 'ACTIVE' | 'REVOKED';
  vanTay: string;
  taoLuc: number | null;
  nhipLuc: number | null;
  boNoi: string[];
  llm?: ConnectorLlmState;
}

export interface ConnectorQr {
  trangThai: 'DANG_TAO' | 'CHO_QUET' | 'DA_QUET' | 'HET_HAN' | 'TU_CHOI' | 'LOI';
  anh: string | null;
  nguoiQuet: string | null;
  lyDo: string | null;
  luc: number;
}

export interface ConnectorCsdlColumn {
  name: string;
  type: string;
  nullable: boolean;
}

export interface ConnectorCsdlTable {
  name: string;
  columns: ConnectorCsdlColumn[];
}

export interface ConnectorCsdlMeta {
  engine: 'mysql' | 'postgres' | null;
  schema: string | null;
  tables: ConnectorCsdlTable[];
  syncId: string | null;
  batchIndex: number | null;
  batchTotal: number | null;
  them: number | null;
  sua: number | null;
  ngung: number | null;
  khongDoi: number | null;
  loi: number | null;
}

export interface ConnectorNick {
  id: string;
  kenhId: number | null;
  nenTang: string;
  ten: string | null;
  bat: boolean;
  mayDangChay: string | null;
  phien: {
    trangThai: 'TRUC_TUYEN' | 'DANG_NOI' | 'MAT_KET_NOI' | 'CAN_DANG_NHAP' | 'CHUA_DANG_NHAP' | 'NGHI_KHOA' | 'NGHI_XAC_MINH';
    lyDo: string | null;
    luc: number | null;
    tu: number | null;
  };
  qr: ConnectorQr | null;
  csdl?: ConnectorCsdlMeta | null;
}

export interface ConnectorLenhRes {
  ok: true;
  id: string;
  loai: string;
  trangThai: string;
  loi: string | null;
}

// ── LLM ──
export interface LlmProviderOption {
  ma: string;
  ten: string;
  diaChi: string | null;
}

export interface LlmKhoaInfo {
  nhaCungCap: string;
  diaChi: string | null;
  moHinh: string;
  coKhoa: boolean;
  khoaLuc: string | null;
  loi: { ma: string; chu: string | null; luc: string | null } | null;
  capNhat: string;
}

export interface LlmRes {
  ok: true;
  tenants: Workspace[];
  tenant: number;
  duocSua: boolean;
  nhaCungCap: LlmProviderOption[];
  khoa: LlmKhoaInfo | null;
  /** Mô hình khai ngoài giao diện, dùng khi chưa có khoá riêng. */
  macDinh?: string | null;
}

export interface LlmKiemRes {
  ok: true;
  kq: { ok: boolean; ma?: string; loi?: string };
}

// ── Tri thức + Sản phẩm ──
export interface SanPhamItem {
  id: number;
  ma: string | null;
  ten: string;
  tenKhac: string | null;
  nhom: string | null;
  gia: number | null;
  donVi: string | null;
  conHang: boolean;
  moTa: string | null;
  anh: string | null;
  trangThai: 'BAN' | 'NGUNG' | string;
  capNhat: string;
}

export interface SanPhamListRes {
  ok: true;
  tenants: Workspace[];
  tenant: Workspace;
  duocSua: boolean;
  ghiBat: boolean;
  ds: SanPhamItem[];
  tiep: number | null;
  tong: number;
}

export interface SanPhamNhapRes {
  ok: true;
  thu?: boolean;
  them: number;
  sua: number;
  khongDoiDong: number;
  ngoaiTep?: number;
  doiGia?: { ten: string; cu: number | null; moi: number | null }[];
  loi?: { dong: number; loi: string }[];
}

export interface TriThucItem {
  id: number;
  kind: 'URL' | 'SITEMAP' | 'GSHEET' | 'CSV' | 'FAQ' | 'FILE' | string;
  uri: string | null;
  trangThai: 'CHO' | 'DANG_NAP' | 'XONG' | 'LOI' | string;
  loi: string | null;
  lichDongBo: string | null;
  soDoan: number;
  kichThuocByte: number;
  napLuc: string | null;
  createdAt: string | null;
}

export interface TriThucListRes {
  ok: true;
  tenantId: number;
  canManage: boolean;
  khongGuiModelNgoai: boolean;
  items: TriThucItem[];
}

export interface TriThucChunk {
  thuTu: number;
  tieuDe: string | null;
  urlNeo: string | null;
  noiDung: string;
}

// ── Quy trình trả lời & Luật ──
export interface LuatKhi {
  loai: 'Y_DINH' | 'SDT' | 'TIN_BAT_KY';
  tuKhoa?: string[];
  moHinh?: boolean;
}

export interface LuatVa {
  kenh?: string[];
  gio?: { tu: number; den: number };
  giaiDoan?: string[];
  coKienThuc?: boolean;
}

export type QuyTrinhBuocLoai = 'HOI' | 'TRA_DU_LIEU' | 'GOI_API' | 'NEU' | 'TRA_LOI' | 'GOI_NGUOI';

export interface QuyTrinhBuoc {
  ma: string;
  loai: QuyTrinhBuocLoai;
  chu?: string;
  chiDan?: string;
  luuVao?: string;
  kieu?: 'CHU' | 'SO' | 'SDT' | 'EMAIL' | 'LUA_CHON';
  luaChon?: string[];
  hoiLai?: string;
  tranHoi?: number;
  nguon?: 'SAN_PHAM' | 'KIEN_THUC';
  cau?: string;
  congCu?: string;
  thamSo?: Record<string, string>;
  bien?: string;
  tuKhoa?: string[];
  dung?: string;
  sai?: string;
  lyDo?: string;
  tiep?: string;
  khongDuoc?: string;
}

export interface QuyTrinhAction {
  loai: 'QUY_TRINH';
  buoc: QuyTrinhBuoc[];
  tranBuoc?: number;
  hanPhut?: number;
}

export type LuatThi =
  | { loai: 'GAN_THE'; ten: string }
  | { loai: 'GOI_NGUOI'; lyDo?: string }
  | { loai: 'CAU_CO_DINH'; chu: string }
  | { loai: 'TRA_LOI'; chiDan?: string }
  | { loai: 'IM_LANG' }
  | { loai: 'GOI_API'; ghiChu?: string }
  | QuyTrinhAction;

export interface LuatItem {
  id?: number;
  ten: string;
  bat: boolean;
  khi: LuatKhi;
  va?: LuatVa;
  thi: LuatThi[];
}

export interface LuatPhienBanItem {
  so: number;
  phienBan?: number;
  ghiChu?: string | null;
  luc?: string | null;
  nguoi?: string | null;
}

export interface LuatRes {
  ok: true;
  tenants: Workspace[];
  tenant: Workspace;
  duocSua: boolean;
  ghiBat: boolean;
  phienBan: number | null;
  luat: LuatItem[];
  lichSu: LuatPhienBanItem[];
}

export interface QuyTrinhVetBuoc {
  ma: string;
  loai: string;
  kq: string;
  ly?: string;
}

export interface QuyTrinhLuotThu {
  khach: string;
  buoc: QuyTrinhVetBuoc[];
  agent: string | null;
  chuyenNguoi: string | null;
}

export interface LuatChayThuRes {
  ok: true;
  phienBan: number | null;
  khop: { viTri: number; i?: number; id: number | null; ten: string } | null;
  dungTruocMoHinh: boolean;
  vet: { i: number; id: number | null; kq: string; ly: string }[];
  thieu: string | null;
  ghiChu?: string | null;
  quyTrinh?:
    | {
        ket: string;
        soBuoc: number;
        luot: QuyTrinhLuotThu[];
        bien: Record<string, unknown>;
      }
    | { loi: string }
    | null;
}

export interface HttpToolItem {
  id: number;
  ten: string;
  moTa: string;
  diaChi: string;
  bat: boolean;
}

export interface ConnectorRes {
  ok: true;
  taiVe: ConnectorTaiVe | null;
  may: ConnectorMay[];
  nick: ConnectorNick[];
}

export interface ToastMsg {
  id: number;
  loai: 'ok' | 'bad' | 'wait';
  chu: string;
  nut?: { chu: string; lam: () => void } | undefined;
}
