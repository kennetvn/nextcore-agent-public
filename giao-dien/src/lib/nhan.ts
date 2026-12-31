/** Nhãn tiếng Việt, màu thẻ và định dạng dùng chung cho các màn. */

export type TagTone = 'info' | 'success' | 'warning' | 'danger' | 'primary' | 'accent' | 'pink' | 'cyan' | 'neutral';

const VAI_TRO: Record<string, string> = {
  OWNER: 'Chủ sở hữu',
  ADMIN: 'Quản trị',
  AGENT: 'Nhân viên',
};

const GIAI_DOAN: Record<string, string> = {
  MOI: 'Mới',
  DANG_TU_VAN: 'Đang tư vấn',
  DA_COC: 'Đã cọc',
  QUAY_LAI: 'Quay lại',
  KHONG_CHOT: 'Không chốt',
};

const GIAO_DIEN: Record<string, string> = {
  toi: 'Tối',
  sang: 'Sáng',
  'theo-may': 'Theo thiết bị',
};

const NGON_NGU: Record<string, string> = {
  vi: 'Tiếng Việt',
  en: 'English',
};

const LOAI_TRI_THUC: Record<string, string> = {
  URL: 'Trang web',
  SITEMAP: 'Sitemap',
  GSHEET: 'Google Sheet',
  CSV: 'Tệp CSV',
  FAQ: 'Hỏi đáp',
  FILE: 'Tệp tài liệu',
};

const TRANG_THAI_LENH: Record<string, string> = {
  PENDING: 'Đang chờ',
  QUEUED: 'Đang chờ',
  DELIVERED: 'Đang xử lý',
  RUNNING: 'Đang xử lý',
  SENT: 'Hoàn tất',
  DONE: 'Hoàn tất',
  FAILED: 'Thất bại',
  EXPIRED: 'Hết hạn',
  UNKNOWN: 'Không rõ',
};

const LOAI_LENH: Record<string, string> = {
  DB_SCHEMA: 'Đọc bảng',
  DB_MAPPING: 'Lưu ghép cột',
  DB_SYNC: 'Đồng bộ dữ liệu',
  CSDL_BANG: 'Đọc bảng',
  CSDL_GHEP_COT: 'Lưu ghép cột',
  CSDL_DONG_BO: 'Đồng bộ dữ liệu',
};

export function nhanVaiTro(role: string | null | undefined): string {
  if (!role) return '—';
  return VAI_TRO[role] ?? role;
}

export function nhanGiaiDoan(ma: string | null | undefined): string {
  if (!ma) return '—';
  return GIAI_DOAN[ma] ?? ma;
}

export function nhanGiaoDien(ma: string | null | undefined): string {
  if (!ma) return 'Theo thiết bị';
  return GIAO_DIEN[ma] ?? ma;
}

export function nhanNgonNgu(ma: string | null | undefined): string {
  if (!ma) return 'Tiếng Việt';
  return NGON_NGU[ma] ?? ma;
}

export function nhanLoaiTriThuc(kind: string | null | undefined): string {
  if (!kind) return 'Tài liệu';
  return LOAI_TRI_THUC[kind] ?? kind;
}

export function nhanTrangThaiLenh(status: string | null | undefined): string {
  if (!status) return 'Đang chờ';
  return TRANG_THAI_LENH[status] ?? status;
}

export function nhanLenhConnector(loai: string | null | undefined): string {
  if (!loai) return 'Lệnh đồng bộ';
  return LOAI_LENH[loai] ?? 'Lệnh đồng bộ';
}

export function nhanHeDieuHanh(os: string | null | undefined): string {
  if (!os) return '';
  if (/^(win|windows)/i.test(os)) return 'Windows';
  if (/^(darwin|mac)/i.test(os)) return 'macOS';
  if (/^linux/i.test(os)) return 'Linux';
  return os;
}

/** Định dạng số nguyên theo chuẩn dấu chấm phân nghìn của tiếng Việt (vd 12229 -> 12.229). */
export function fmtSo(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '0';
  const sign = n < 0 ? '-' : '';
  const abs = Math.trunc(Math.abs(n));
  return sign + String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

const NAMED_TONES: Record<string, TagTone> = {
  info: 'info',
  blue: 'info',
  sky: 'info',
  indigo: 'info',
  success: 'success',
  green: 'success',
  emerald: 'success',
  lime: 'success',
  warning: 'warning',
  amber: 'warning',
  yellow: 'warning',
  orange: 'warning',
  danger: 'danger',
  red: 'danger',
  crimson: 'danger',
  primary: 'primary',
  accent: 'accent',
  purple: 'accent',
  violet: 'accent',
  pink: 'pink',
  rose: 'pink',
  magenta: 'pink',
  cyan: 'cyan',
  teal: 'cyan',
  gray: 'neutral',
  grey: 'neutral',
  slate: 'neutral',
  neutral: 'neutral',
};

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const s = m[1]!;
  if (s.length === 3) {
    return [parseInt(s[0]! + s[0]!, 16), parseInt(s[1]! + s[1]!, 16), parseInt(s[2]! + s[2]!, 16)];
  }
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

/** Quy đổi tên tone hoặc mã hex từ API sang lớp màu tương thích CSP. */
export function tagTone(color: string | null | undefined): TagTone {
  if (!color) return 'info';
  const key = color.trim().toLowerCase();
  if (NAMED_TONES[key]) return NAMED_TONES[key]!;
  const rgb = hexToRgb(key);
  if (!rgb) return 'info';
  const [r, g, b] = rgb.map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const hslS = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (hslS < 0.24) return 'neutral';
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  if (h < 18 || h >= 342) return 'danger';
  if (h < 62) return 'warning';
  if (h < 162) return 'success';
  if (h < 198) return 'cyan';
  if (h < 252) return 'info';
  if (h < 296) return 'accent';
  return 'pink';
}

/** Tách email tại vị trí hợp lệ sau `@` và `.` để chèn <wbr> mà không ngắt giữa từ. */
export function tachEmail(email: string): string[] {
  if (!email) return [];
  return email.split(/(?<=[@.])/).filter(Boolean);
}
