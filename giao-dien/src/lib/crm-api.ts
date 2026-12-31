import { goiApi } from './api';
import type {
  AgentMode,
  CannedItem,
  ConnectorLenhRes,
  ConnectorRes,
  ConvStatus,
  HopThuListRes,
  HopThuMeta,
  HttpToolItem,
  KetNoiRes,
  LlmKhoaInfo,
  LlmKiemRes,
  LlmRes,
  LuatChayThuRes,
  LuatItem,
  LuatRes,
  MessageAttachment,
  SanPhamItem,
  SanPhamListRes,
  SanPhamNhapRes,
  ThanhVienRes,
  ThreadDetailRes,
  TriThucChunk,
  TriThucItem,
  TriThucListRes,
  TroLyNhomRes,
  TuyChinh,
  TuyChinhRes,
  ViSaoRes,
  Workspace,
  ZaloQrRes,
} from './types';

export function qs(params: Record<string, string | number | undefined | null>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  }
  const str = s.toString();
  return str ? `?${str}` : '';
}

export function jsonInit(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: unknown): RequestInit {
  return {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  };
}

// ── Workspace ──
export const listWorkspaces = () => goiApi<{ ok: true; workspaces?: Workspace[]; items?: Workspace[]; tenants?: Workspace[] }>('/api/dash/crm-workspace');
export const createWorkspace = (ten: string) => goiApi<{ ok: true; workspace?: Workspace; tenant?: Workspace; id?: number }>('/api/dash/crm-workspace', jsonInit('POST', { ten }));
export const switchWorkspace = (tenant: number) => goiApi<{ ok: true }>('/api/dash/crm-workspace/chuyen', jsonInit('POST', { tenant }));
export const getTuyChinh = (tenant?: number | null) => goiApi<TuyChinhRes>(`/api/dash/crm-workspace/tuy-chinh${qs({ tenant })}`);
export const saveTuyChinh = (tenant: number | null, tang: 'workspace' | 'ca-nhan', tuyChinh: Partial<Record<keyof TuyChinh, unknown>>) =>
  goiApi<TuyChinhRes>('/api/dash/crm-workspace/tuy-chinh', jsonInit('PUT', { ...(tenant ? { tenant } : {}), tang, tuyChinh }));
export const getThanhVien = (tenant?: number | null) => goiApi<ThanhVienRes>(`/api/dash/crm-workspace/thanh-vien${qs({ tenant })}`);
export const taoMaMoi = (tenant: number, role: 'ADMIN' | 'AGENT' = 'AGENT') =>
  goiApi<{ ok: true; code?: string; invite?: { code: string } }>('/api/dash/crm-workspace/moi', jsonInit('POST', { tenant, role }));
export const thuHoiMaMoi = (tenant: number, code: string) =>
  goiApi<{ ok: true }>(`/api/dash/crm-workspace/moi/${encodeURIComponent(code)}${qs({ tenant })}`, jsonInit('DELETE'));
export const nhanMaMoi = (code: string) =>
  goiApi<{ ok: true; tenantId?: number }>(`/api/dash/crm-workspace/nhan-moi/${encodeURIComponent(code)}`, jsonInit('POST', {}));
export const doiVaiThanhVien = (tenant: number, userId: string, role: 'ADMIN' | 'AGENT') =>
  goiApi<{ ok: true }>(`/api/dash/crm-workspace/thanh-vien/${encodeURIComponent(userId)}`, jsonInit('PATCH', { tenant, role }));
export const goThanhVien = (tenant: number, userId: string) =>
  goiApi<{ ok: true }>(`/api/dash/crm-workspace/thanh-vien/${encodeURIComponent(userId)}${qs({ tenant })}`, jsonInit('DELETE'));

// ── Hộp thư ──
export const getHopThuMeta = (tenant?: number | null) => goiApi<HopThuMeta>(`/api/dash/crm-hop-thu/meta${qs({ tenant })}`);
export const listHopThu = (opts: {
  tenant?: number | null;
  assigned?: 'me' | 'unassigned' | 'nhac';
  cho?: '1';
  unread?: '1';
  status?: ConvStatus;
  canXuLy?: '1';
  loai?: 'nhom' | 'motmot';
  channelId?: number;
  tagId?: number;
  q?: string;
  cursor?: string;
  limit?: number;
}) => goiApi<HopThuListRes>(`/api/dash/crm-hop-thu${qs(opts)}`);
export const getThread = (convId: number, truoc?: string) => goiApi<ThreadDetailRes>(`/api/dash/crm-hop-thu/${convId}/messages${qs({ truoc, limit: 50 })}`);
export const replyConv = (convId: number, text: string, clientId: string, attachments: MessageAttachment[] = [], replyToId?: string) =>
  goiApi<{ ok: true; messageId?: string | number }>(`/api/dash/crm-hoi-thoai/${convId}/reply`, jsonInit('POST', { text, clientId, ...(attachments.length ? { attachments } : {}), ...(replyToId ? { replyToId } : {}) }));
/** Tải tệp vào kho của hội thoại; kết quả gửi kèm ở replyConv. Trình duyệt tự đặt content-type cho FormData. */
export const uploadConvFiles = (convId: number, files: File[]) => {
  const body = new FormData();
  for (const f of files) body.append('files', f);
  return goiApi<{ ok: true; tep: MessageAttachment[] }>(`/api/dash/crm-hoi-thoai/${convId}/tep`, { method: 'POST', body }, 120_000);
};
export const noteConv = (convId: number, text: string, clientId: string) =>
  goiApi<{ ok: true; messageId?: string | number }>(`/api/dash/crm-hoi-thoai/${convId}/notes`, jsonInit('POST', { text, clientId }));
export const assignConv = (convId: number, body: { unassign?: boolean; agentId?: string; nhomId?: number }) =>
  goiApi<{ ok: true; assignedAgentId?: string | null }>(`/api/dash/crm-hoi-thoai/${convId}/assign`, jsonInit('POST', body));
export const setAgentMode = (convId: number, mode: AgentMode) =>
  goiApi<{ ok: true }>(`/api/dash/crm-hoi-thoai/${convId}/agent`, jsonInit('POST', { mode }));
export const setConvStatus = (convId: number, status: ConvStatus) =>
  goiApi<{ ok: true; status: ConvStatus }>(`/api/dash/crm-hoi-thoai/${convId}/status`, jsonInit('POST', { status }));
export const markRead = (convId: number) =>
  goiApi<{ ok: true }>(`/api/dash/crm-hoi-thoai/${convId}/read`, jsonInit('POST', {}));
export const listCanned = (tenant?: number | null) =>
  goiApi<{ ok: true; items?: CannedItem[]; canned?: CannedItem[] }>(`/api/dash/crm-canned${qs({ tenant })}`);
export const getViSao = (msgId: string) => goiApi<ViSaoRes>(`/api/dash/crm-vi-sao/${encodeURIComponent(msgId)}`);

// ── Kết nối kênh ──
export const getKetNoi = (tenant?: number | null) => goiApi<KetNoiRes>(`/api/dash/crm-ket-noi${qs({ tenant })}`);
export const createWidget = (tenant: number, origins: string[], displayName?: string) =>
  goiApi<{ ok: true; id?: number; siteKey?: string }>('/api/dash/crm-ket-noi/widget', jsonInit('POST', { tenant, origins, displayName }));
export const connectTelegram = (tenant: number, botToken: string) =>
  goiApi<{ ok: true }>('/api/dash/crm-ket-noi/telegram', jsonInit('POST', { tenant, botToken }));
export const connectFbPage = (tenant: number, pageAccessToken: string) =>
  goiApi<{ ok: true }>('/api/dash/crm-ket-noi/fb-page', jsonInit('POST', { tenant, pageAccessToken }));
export const startOAuth = (tenant: number, provider: 'facebook' | 'zalo-oa') =>
  goiApi<{ ok: true; url: string }>(`/api/dash/crm-ket-noi/oauth/${provider}`, jsonInit('POST', { tenant }));
export const setChannelStatus = (id: number, status: 'ACTIVE' | 'PAUSED' | 'REVOKED') =>
  goiApi<{ ok: true }>(`/api/dash/crm-ket-noi/kenh/${id}`, jsonInit('PATCH', { status }));
export const setChannelAi = (id: number, cheDo: 'CHUNG' | 'TAT' | 'NGOAI_GIO' | 'LUON') =>
  goiApi<{ ok: true }>(`/api/dash/crm-ket-noi/kenh/${id}/tro-ly`, jsonInit('PATCH', { cheDo }));

// ── Zalo cá nhân chạy trên máy chủ ──
export const addZaloNick = (tenant: number, displayName: string) =>
  goiApi<{ ok: true; account: { id: number } }>('/api/dash/crm-ket-noi/zalo', jsonInit('POST', { tenant, displayName }));
export const requestZaloQr = (nick: number) => goiApi<{ ok: true }>(`/api/dash/crm-ket-noi/zalo/${nick}/qr`, jsonInit('POST', {}));
export const getZaloQr = (nick: number) => goiApi<ZaloQrRes>(`/api/dash/crm-ket-noi/zalo/${nick}`);
export const getTroLyNhom = (tenant?: number | null) => goiApi<TroLyNhomRes>(`/api/dash/crm-tro-ly-nhom${qs({ tenant })}`);
export const saveTroLyNhom = (tenant: number, nhom: number, vai: string | null, nguoi: number | null) =>
  goiApi<{ ok: true }>('/api/dash/crm-tro-ly-nhom', jsonInit('POST', { tenant, nhom, vai, nguoi }));

// ── Connector worker ──
export const getConnector = (tenant?: number | null) => goiApi<ConnectorRes>(`/api/dash/crm-connector${qs({ tenant })}`);
export const createPairingCode = (tenant?: number | null) =>
  goiApi<{ ok: true; ma: string; hetHan: number }>(`/api/dash/crm-connector/ma${qs({ tenant })}`, jsonInit('POST', {}));
export const confirmDevice = (tenant: number | null | undefined, id: string, vanTay: string) =>
  goiApi<{ ok: true }>(`/api/dash/crm-connector/may/${encodeURIComponent(id)}/xac-nhan${qs({ tenant })}`, jsonInit('POST', { vanTay }));
export const revokeDevice = (tenant: number | null | undefined, id: string) =>
  goiApi<{ ok: true }>(`/api/dash/crm-connector/may/${encodeURIComponent(id)}/thu-hoi${qs({ tenant })}`, jsonInit('POST', {}));
export const addConnectorNick = (tenant: number | null | undefined, ten: string) =>
  goiApi<{ ok: true; id: string }>(`/api/dash/crm-connector/nick${qs({ tenant })}`, jsonInit('POST', { nenTang: 'ZALO_PERSONAL', ten, chapNhanRuiRo: true }));
export const toggleConnectorNick = (tenant: number | null | undefined, id: string, bat: boolean) =>
  goiApi<{ ok: true }>(`/api/dash/crm-connector/nick/${encodeURIComponent(id)}/bat${qs({ tenant })}`, jsonInit('POST', { bat }));
export const nickAction = (tenant: number | null | undefined, id: string, action: 'dang-nhap' | 'huy-dang-nhap' | 'dang-xuat') =>
  goiApi<{ ok: true }>(`/api/dash/crm-connector/nick/${encodeURIComponent(id)}/${action}${qs({ tenant })}`, jsonInit('POST', {}));

// ── LLM ──
export const getLlm = (tenant?: number | null) => goiApi<LlmRes>(`/api/dash/crm-llm${qs({ tenant })}`);
export const saveLlm = (body: {
  tenant?: number | null;
  nhaCungCap: string;
  moHinh: string;
  diaChi?: string;
  khoa?: string;
  capNhat?: string | null;
}) => goiApi<{ ok: true; khoa: LlmKhoaInfo }>('/api/dash/crm-llm', jsonInit('POST', body));
export const testLlm = (body: {
  tenant?: number | null;
  nhaCungCap?: string;
  moHinh?: string;
  diaChi?: string;
  khoa?: string;
}) => goiApi<LlmKiemRes>('/api/dash/crm-llm/kiem', jsonInit('POST', body));
export const rotateLlm = (body: { tenant?: number | null; khoa: string; capNhat: string }) =>
  goiApi<{ ok: true; khoa: LlmKhoaInfo }>('/api/dash/crm-llm/xoay', jsonInit('POST', body));
export const deleteLlm = (body: { tenant?: number | null; capNhat: string }) =>
  goiApi<{ ok: true; khoa: null }>('/api/dash/crm-llm/xoa', jsonInit('POST', body));

// ── Nguồn cơ sở dữ liệu qua Connector ──
export const addDatabaseSource = (tenant: number | null | undefined, ten: string) =>
  goiApi<{ ok: true; id: string }>(`/api/dash/crm-connector/nick${qs({ tenant })}`, jsonInit('POST', { nenTang: 'DATABASE', ten }));
export const requestDbSchema = (tenant: number | null | undefined, id: string) =>
  goiApi<{ ok: true; commandId: string }>(`/api/dash/crm-connector/nick/${encodeURIComponent(id)}/schema${qs({ tenant })}`, jsonInit('POST', {}));
export const setDbMapping = (
  tenant: number | null | undefined,
  id: string,
  payload: {
    bang: string;
    ghepCot: Record<string, string>;
    schema?: string;
    lichPhut?: number;
    gioiHan?: number;
    khoaSapXep?: string;
  },
) => goiApi<{ ok: true; commandId: string }>(`/api/dash/crm-connector/nick/${encodeURIComponent(id)}/ghep-cot${qs({ tenant })}`, jsonInit('POST', payload));
export const startDbSync = (tenant: number | null | undefined, id: string, full = false) =>
  goiApi<{ ok: true; commandId: string; syncId?: string }>(
    `/api/dash/crm-connector/nick/${encodeURIComponent(id)}/dong-bo${qs({ tenant })}`,
    jsonInit('POST', full ? { full: true } : {}),
  );
export const getConnectorCommand = (tenant: number | null | undefined, nickId: string, cmdId: string) =>
  goiApi<ConnectorLenhRes>(`/api/dash/crm-connector/nick/${encodeURIComponent(nickId)}/lenh/${encodeURIComponent(cmdId)}${qs({ tenant })}`);

// ── Bảng sản phẩm ──
export const listSanPham = (opts: { tenant?: number | null; tim?: string; trangThai?: 'BAN' | 'NGUNG' | ''; sau?: number }) =>
  goiApi<SanPhamListRes>(`/api/dash/crm-san-pham${qs(opts)}`);
export const createSanPham = (body: {
  tenant?: number | null;
  ten: string;
  gia?: number | null;
  ma?: string;
  donVi?: string;
  nhom?: string;
  conHang?: boolean;
  moTa?: string;
}) => goiApi<{ ok: true; sanPham: SanPhamItem }>('/api/dash/crm-san-pham', jsonInit('POST', body));
export const toggleSanPhamNgung = (id: number, body: { tenant?: number | null; capNhat: string; ngung: boolean }) =>
  goiApi<{ ok: true; sanPham: SanPhamItem }>(`/api/dash/crm-san-pham/${id}/ngung`, jsonInit('POST', body));
export const importSanPham = (body: { tenant?: number | null; csv?: string; sheet?: string; thu?: boolean }) =>
  goiApi<SanPhamNhapRes>('/api/dash/crm-san-pham/nhap', jsonInit('POST', body));

// ── Kho tri thức (URL / Sitemap / Sheet / FAQ) ──
export const listTriThuc = (tenant?: number | null) => goiApi<TriThucListRes>(`/api/dash/crm-tri-thuc${qs({ tenant })}`);
export const getTriThucChunks = (id: number, tenant?: number | null) =>
  goiApi<{ ok: true; items: TriThucChunk[] }>(`/api/dash/crm-tri-thuc/${id}${qs({ tenant })}`);
export const addTriThucSource = (body: {
  tenant?: number | null;
  kind: 'URL' | 'SITEMAP' | 'GSHEET' | 'CSV' | 'FAQ';
  uri?: string;
  lichDongBo?: string;
  ten?: string;
  cauHoi?: { hoi: string; dap: string }[];
}) => goiApi<{ ok: true; nguon: TriThucItem }>('/api/dash/crm-tri-thuc', jsonInit('POST', body));
export const reloadTriThuc = (id: number, tenant?: number | null) =>
  goiApi<{ ok: true; id: number; trangThai: string }>(`/api/dash/crm-tri-thuc/${id}${qs({ tenant })}`, jsonInit('POST', {}));
export const deleteTriThuc = (id: number, tenant?: number | null) =>
  goiApi<{ ok: true }>(`/api/dash/crm-tri-thuc/${id}${qs({ tenant })}`, jsonInit('DELETE'));
export const setTriThucPrivacy = (tenant: number | null | undefined, khongGuiModelNgoai: boolean) =>
  goiApi<{ ok: true; khongGuiModelNgoai: boolean }>('/api/dash/crm-tri-thuc', jsonInit('PATCH', { ...(tenant ? { tenant } : {}), khongGuiModelNgoai }));

// ── Quy trình trả lời & Luật ──
export const listLuat = (tenant?: number | null) => goiApi<LuatRes>(`/api/dash/crm-luat${qs({ tenant })}`);
export const saveLuat = (body: { tenant?: number | null; goc: number | null; luat: LuatItem[]; ghiChu?: string }) =>
  goiApi<{ ok: true; phienBan: number; luat: LuatItem[]; khongDoi?: boolean }>('/api/dash/crm-luat', jsonInit('POST', body));
export const rollbackLuat = (body: { tenant?: number | null; goc: number; ve: number }) =>
  goiApi<{ ok: true; phienBan: number; luat: LuatItem[] }>('/api/dash/crm-luat/quay-lai', jsonInit('POST', body));
export const testLuat = (body: {
  tenant?: number | null;
  cau: string;
  kenh: string;
  luat?: LuatItem[];
  traLoi?: string[];
  coKienThuc?: boolean;
}) => goiApi<LuatChayThuRes>('/api/dash/crm-luat/chay-thu', jsonInit('POST', body));
export const listHttpTools = (tenant?: number | null) =>
  goiApi<{ ok: true; ds: HttpToolItem[] }>(`/api/dash/crm-http-tool${qs({ tenant })}`);
