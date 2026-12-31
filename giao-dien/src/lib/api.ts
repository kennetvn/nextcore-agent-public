/** Câu cho người dùng khi máy chủ chỉ trả mã. Mã kỹ thuật vẫn nằm ở `ma` và `status`. */
function describe(status: number, code: string): string {
  if (code === 'qua-han') return 'Máy chủ trả lời quá lâu. Thử lại sau ít phút.';
  if (status === 0) return 'Mất kết nối mạng. Kiểm tra mạng rồi thử lại.';
  if (/^(ghi_tat|read_only|feature_locked|bridge_write_disabled)$/.test(code)) return 'Chức năng này đang tạm tắt.';
  if (status === 401) return 'Phiên đăng nhập đã hết. Tải lại trang để đăng nhập.';
  if (status === 403) return 'Bạn không có quyền làm việc này.';
  if (status === 404) return 'Mục này không còn. Tải lại trang để xem bản mới.';
  if (status === 409) return 'Dữ liệu vừa được sửa ở nơi khác. Tải lại trang rồi thử lại.';
  if (status === 413) return 'Nội dung hoặc tệp quá lớn.';
  if (status === 429) return 'Bạn thao tác quá nhanh. Chờ một phút rồi thử lại.';
  if (status >= 400 && status < 500) return 'Máy chủ chưa nhận yêu cầu này. Kiểm tra lại nội dung rồi thử lại.';
  return 'Máy chủ đang gặp lỗi. Thử lại sau ít phút.';
}

export class LoiApi extends Error {
  constructor(
    readonly status: number,
    readonly ma: string,
    chiTiet?: string,
  ) {
    super(chiTiet || describe(status, ma));
    this.name = 'LoiApi';
  }
}

export type DuongApi = `/api/${string}`;

const HAN_MS = 20_000;

/** Mọi lời gọi đi qua /api cùng gốc. status 0 = mất mạng hoặc quá hạn. */
export async function goiApi<T>(duong: DuongApi, init: RequestInit = {}, timeoutMs = HAN_MS): Promise<T> {
  const han = AbortSignal.timeout(timeoutMs);
  let res: Response;
  try {
    res = await fetch(duong, {
      ...init,
      credentials: 'same-origin',
      signal: init.signal ? AbortSignal.any([init.signal, han]) : han,
    });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw new LoiApi(0, han.aborted ? 'qua-han' : 'mat-mang');
  }
  const than: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const obj = than && typeof than === 'object' ? (than as Record<string, unknown>) : null;
    const ma = typeof obj?.error === 'string' ? obj.error : 'http';
    const chiTiet = typeof obj?.message === 'string' && obj.message.trim() ? obj.message.trim() : undefined;
    throw new LoiApi(res.status, ma, chiTiet);
  }
  if (than === null) throw new LoiApi(res.status, 'khong-phai-json');
  return than as T;
}
