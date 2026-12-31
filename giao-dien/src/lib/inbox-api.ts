import { goiApi, type DuongApi } from './api';
import { jsonInit, qs } from './crm-api';
import type { SavedFilter } from './inbox-filter';
import type { ActivityItem, CustomerTag, TagRef, TaskItem } from './types';

const conv = (id: number): DuongApi => `/api/dash/crm-hoi-thoai/${id}`;

// ── Từng tin ──
export const setFlag = (convId: number, loai: 'DANH_DAU' | 'GHIM' | 'AN', bat: boolean, tinIds: string[]) =>
  goiApi<{ ok: true }>(`${conv(convId)}/co`, jsonInit('POST', { loai, bat, tinIds }));
export const recallMessage = (convId: number, msgId: string) =>
  goiApi<{ ok: true; lenhId: string | number }>(`${conv(convId)}/tin/${encodeURIComponent(msgId)}/thu-hoi`, jsonInit('POST', {}));
export const deleteOnZalo = (convId: number, phamVi: 'PHIA_TOI' | 'CA_NHOM', tinIds: string[]) =>
  goiApi<{ ok: true; lenh: { tinId: string; lenhId: string | number }[]; boQua: { tinId: string; lyDo: string }[] }>(
    `${conv(convId)}/xoa-tin`,
    jsonInit('POST', { phamVi, tinIds }),
  );
export const teachWrongAnswer = (messageId: string, dungLa: string, doanSai: string) =>
  goiApi<{ ok: true }>('/api/dash/crm-hoc-tu-tra-loi', jsonInit('POST', { messageId, dungLa, doanSai }));

const POLL_MS = 1_500;
const POLL_MAX = 90;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Lệnh thu hồi hoặc xoá chạy ở nơi giữ nick Zalo; chờ tới khi nơi đó báo xong. */
export async function waitZaloOrder(id: string | number, sleep = pause): Promise<void> {
  for (let i = 0; i < POLL_MAX; i++) {
    const res = await goiApi<{ ok: true; trangThai: 'CHO' | 'DANG' | 'XONG' | 'LOI'; loi: string | null }>(
      `/api/dash/crm-hoi-thoai/lenh-zalo/${id}`,
    ).catch(() => null);
    if (res?.trangThai === 'XONG') return;
    if (res?.trangThai === 'LOI') throw new Error(res.loi || 'Zalo không nhận lệnh này');
    await sleep(POLL_MS);
  }
  throw new Error('Nick Zalo chưa trả lời, lệnh vẫn đang chờ');
}

// ── Hội thoại ──
export const snoozeConv = (convId: number, until: string) =>
  goiApi<{ ok: true }>(`${conv(convId)}/status`, jsonInit('POST', { status: 'SNOOZED', snoozedUntil: until }));
export const getActivity = (convId: number) => goiApi<{ ok: true; items: ActivityItem[] }>(`${conv(convId)}/hanh-dong`);

export const changeConvTag = (convId: number, action: 'add' | 'remove', tagId: number) =>
  goiApi<{ ok: true }>(`${conv(convId)}/tags`, jsonInit('POST', { action, tagId }));
export const createConvTag = (convId: number, name: string) =>
  goiApi<{ ok: true }>(`${conv(convId)}/tags`, jsonInit('POST', { action: 'create', name, color: 'info' }));

const customerTags = (contactId: number): DuongApi => `/api/dash/crm-khach/${contactId}/tags`;
export const getCustomerTags = (contactId: number) => goiApi<{ ok: true; items: CustomerTag[]; tatCa: TagRef[] }>(customerTags(contactId));
export const addCustomerTag = (contactId: number, body: { tagId: number } | { ten: string }) =>
  goiApi<{ ok: true }>(customerTags(contactId), jsonInit('POST', body));
export const removeCustomerTag = (contactId: number, tagId: number) =>
  goiApi<{ ok: true }>(`${customerTags(contactId)}${qs({ tagId })}`, jsonInit('DELETE'));

// ── Việc, nhắc hẹn ──
const TASKS = '/api/dash/crm-viec';
export const listTasks = (conversationId: number) =>
  goiApi<{ ok: true; items: TaskItem[] }>(`${TASKS}${qs({ conversationId, trangThai: 'tat-ca', phamVi: 'ca-nhom' })}`);
export const listAssignees = (conversationId: number) =>
  goiApi<{ ok: true; doanhNghiep: { id: number; ten: string; nguoi: { userId: string; name: string }[] }[] }>(
    `${TASKS}/nguoi-nhan${qs({ conversationId })}`,
  ).then((r) => r.doanhNghiep.flatMap((d) => d.nguoi));
export const createTask = (body: { noiDung: string; hanLuc: string; conversationId: number; nguoiPhuTrachId?: string }) =>
  goiApi<{ ok: true; item: TaskItem }>(TASKS, jsonInit('POST', body));
export const updateTask = (id: number, body: { trangThai: TaskItem['trangThai'] }) =>
  goiApi<{ ok: true; item: TaskItem }>(`${TASKS}/${id}`, jsonInit('PATCH', body));

// ── Bộ lọc lưu sẵn ──
type Profile = { ok: true; caiDat?: { boLoc?: SavedFilter[] } };
const PROFILE = '/api/dash/crm-ho-so-cua-toi';
export const getSavedFilters = (tenant: number) => goiApi<Profile>(`${PROFILE}${qs({ tenant })}`).then((r) => r.caiDat?.boLoc ?? []);
export const putSavedFilters = (tenant: number, boLoc: SavedFilter[]) =>
  goiApi<Profile>(`${PROFILE}${qs({ tenant })}`, jsonInit('PUT', { caiDat: { boLoc } })).then((r) => r.caiDat?.boLoc ?? []);

// ── Hiện diện ──
export interface Colleague {
  userId: string;
  ten: string;
}
export const reportViewing = (convId: number, online: boolean) =>
  goiApi<{ ok: true }>(`${conv(convId)}/viewing`, { ...jsonInit('POST', { online }), keepalive: !online });
export const reportTyping = (convId: number) => goiApi<{ ok: true }>(`${conv(convId)}/typing`, jsonInit('POST', {}));
export const getPresence = (convId: number) => goiApi<{ ok: true; dangGo: Colleague[]; dangXem: Colleague[] }>(`${conv(convId)}/hien-dien`);
