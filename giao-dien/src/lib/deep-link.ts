/** Hội thoại cần mở từ link trong thông báo: ?hoi-thoai=<id>, hoặc ?conversation=<id> ở link cũ. */
export function conversationFromUrl({ pathname, search }: Pick<Location, 'pathname' | 'search'>): number | null {
  if (pathname !== '/') return null;
  const q = new URLSearchParams(search);
  const raw = q.get('hoi-thoai') ?? q.get('conversation') ?? '';
  return /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : null;
}
