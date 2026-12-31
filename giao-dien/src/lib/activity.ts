import { BAN } from './ban';
import { fmtTime } from './inbox-time';
import { fmtSo } from './nhan';
import type { ActivityItem, MessageItem, StaffRef, TagRef } from './types';

const STATUS: Record<string, string> = { OPEN: 'Đang mở', PENDING: 'Chờ khách trả lời', CLOSED: 'Đã đóng', SNOOZED: 'Tạm ẩn' };

export interface ActivityContext {
  meId?: string;
  staff?: readonly StaffRef[];
  tags?: readonly TagRef[];
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

export function describeActivity(a: ActivityItem, ctx: ActivityContext): string {
  const c = a.chiTiet ?? {};
  const who = a.nguoi ? (a.nguoi.id === ctx.meId ? 'Bạn' : a.nguoi.ten) : null;
  const staff = who ?? 'Nhân viên';
  const system = who ?? 'Hệ thống';
  const helper = who ?? 'Trợ lý';
  const person = (id: unknown, name: unknown) =>
    str(id) && id === ctx.meId ? 'bạn' : str(name) ?? ctx.staff?.find((s) => s.id === id)?.name ?? 'đồng nghiệp';
  const tagName = ctx.tags?.find((t) => t.id === Number(c.tagId))?.name;
  const tag = tagName ? `thẻ «${tagName}»` : 'một thẻ';

  switch (a.loai) {
    case 'gan':
    case 'chuyen': {
      const to = str(c.den);
      if (!to) return `${system} bỏ nhận hội thoại`;
      if (to === a.nguoi?.id) return `${system} nhận hội thoại`;
      return `${system} giao cho ${person(to, c.tenDen)}`;
    }
    case 'chia-tu-dong':
      return `Tự động giao cho ${person(c.den, c.tenDen)}`;
    case 'nhan-khi-tra-loi':
      return `${staff} trả lời nên nhận luôn hội thoại`;
    case 'agent-che-do':
      if (c.den === 'AUTO') return `${staff} trả hội thoại cho trợ lý`;
      return c.den === 'HUMAN' ? `${staff} tiếp quản, trợ lý dừng` : `${staff} tạm dừng trợ lý`;
    case 'trang-thai': {
      const until = c.den === 'SNOOZED' ? str(c.den_luc) : null;
      if (until) return `${system} tạm ẩn tới ${fmtTime(until)}`;
      return `${system} chuyển sang «${STATUS[String(c.den)] ?? 'trạng thái khác'}»`;
    }
    case 'danh-thuc':
      return 'Hết giờ tạm ẩn, hội thoại mở lại';
    case 'bao-cho-zalo':
      return 'Khách chờ lâu, đã báo người trực qua Zalo';
    case 'tra-loi':
      return `${staff} trả lời khách`;
    case 'ghi-chu':
      return `${staff} thêm ghi chú nội bộ${Number(c.nhac) > 0 ? `, nhắc ${Number(c.nhac)} người` : ''}`;
    case 'tag-add':
      return `${helper} gắn ${tag}`;
    case 'tag-remove':
      return `${helper} gỡ ${tag}`;
    case 'tag-create':
      return `${helper} tạo ${tag}`;
    case 'tro-ly': {
      const tools = Array.isArray(c.congCu) ? c.congCu.map((t) => BAN.congCu[String(t)] ?? 'dùng công cụ') : [];
      return `Trợ lý ${[...new Set(tools)].join(', ') || 'dùng công cụ'}${c.daGui ? '' : ', chưa gửi khách'}`;
    }
    case 'tao-don':
      return `${helper} tạo đơn${typeof c.tongTien === 'number' ? ` ${fmtSo(c.tongTien)} đ` : ''}`;
    default:
      return `${system} cập nhật hội thoại`;
  }
}

const IN_THREAD = new Set(['gan', 'chuyen', 'chia-tu-dong', 'nhan-khi-tra-loi', 'agent-che-do', 'trang-thai', 'danh-thuc']);
const handedOver = (a: ActivityItem) =>
  a.loai === 'tro-ly' && Array.isArray(a.chiTiet?.congCu) && a.chiTiet.congCu.includes('chuyen_nhan_vien');

export type ThreadRow = { kind: 'msg'; m: MessageItem } | { kind: 'sys'; a: ActivityItem };

/** Xen dòng «ai nhận, ai chuyển» vào giữa tin theo giờ. Dòng cũ hơn tin đầu đang hiện thì chờ tới khi tải tin cũ. */
export function threadRows(msgs: MessageItem[], log: ActivityItem[], hasOlder: boolean): ThreadRow[] {
  const from = hasOlder ? Date.parse(msgs[0]?.sentAt ?? '') : -Infinity;
  const sys = log
    .filter((a) => (IN_THREAD.has(a.loai) || handedOver(a)) && Date.parse(a.luc) >= from)
    .sort((a, b) => Date.parse(a.luc) - Date.parse(b.luc));
  const rows: ThreadRow[] = [];
  let i = 0;
  for (const m of msgs) {
    const at = Date.parse(m.sentAt ?? '');
    for (let a = sys[i]; a && Date.parse(a.luc) <= at; a = sys[++i]) rows.push({ kind: 'sys', a });
    rows.push({ kind: 'msg', m });
  }
  for (const a of sys.slice(i)) rows.push({ kind: 'sys', a });
  return rows;
}
