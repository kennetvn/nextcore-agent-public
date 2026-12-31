const VN_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
const two = (n: number) => String(n).padStart(2, '0');

/** «14:05» trong ngày, ngày khác thì thêm «31/12». Giờ Việt Nam. */
export function fmtTime(iso: string | null | undefined, nowMs = Date.now()): string {
  const ms = Date.parse(iso ?? '');
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + VN_MS);
  const time = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
  if (d.toISOString().slice(0, 10) === new Date(nowMs + VN_MS).toISOString().slice(0, 10)) return time;
  return `${time} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}

/** Mốc `hour` giờ Việt Nam, cách hôm nay `days` ngày. */
function atVN(nowMs: number, days: number, hour: number): number {
  const day = Math.floor((nowMs + VN_MS) / DAY_MS) + days;
  return day * DAY_MS + hour * 3_600_000 - VN_MS;
}

/** `at` tính lúc bấm nút, để hộp mở lâu không ra giờ cũ. */
export interface TimePreset {
  key: string;
  label: string;
  at: (nowMs: number) => number;
}

export function reminderPresets(nowMs: number): TimePreset[] {
  return [
    { key: '30p', label: '30 phút nữa', at: (now) => now + 30 * 60_000 },
    { key: '1h', label: '1 giờ nữa', at: (now) => now + 3_600_000 },
    ...(atVN(nowMs, 0, 17) - nowMs > 10 * 60_000 ? [{ key: 'chieu', label: '17:00 hôm nay', at: () => atVN(nowMs, 0, 17) }] : []),
    { key: 'mai', label: '9:00 sáng mai', at: () => atVN(nowMs, 1, 9) },
  ];
}

export function snoozePresets(nowMs: number): TimePreset[] {
  const weekday = new Date(nowMs + VN_MS).getUTCDay();
  const toMonday = (8 - weekday) % 7 || 7;
  return [
    { key: '1h', label: '1 giờ nữa', at: (now) => now + 3_600_000 },
    ...(nowMs < atVN(nowMs, 0, 17) ? [{ key: 'toi', label: '18:00 tối nay', at: () => atVN(nowMs, 0, 18) }] : []),
    { key: 'mai', label: '8:00 sáng mai', at: () => atVN(nowMs, 1, 8) },
    ...(toMonday > 1 ? [{ key: 't2', label: '8:00 thứ Hai tới', at: () => atVN(nowMs, toMonday, 8) }] : []),
  ];
}

/** Ô datetime-local tính theo giờ Việt Nam, không theo múi giờ của máy. */
export const fromInputVN = (value: string) => Date.parse(`${value}:00+07:00`);
export const toInputVN = (ms: number) => new Date(ms + VN_MS).toISOString().slice(0, 16);
