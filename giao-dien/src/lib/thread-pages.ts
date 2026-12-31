type WithId = { id: string };

/** Ghép trang tin cũ hơn lên đầu, bỏ tin trùng. */
export function prependOlder<T extends WithId>(current: T[], older: T[]): T[] {
  const known = new Set(current.map((m) => m.id));
  return [...older.filter((m) => !known.has(m.id)), ...current];
}

/**
 * Lượt làm mới chỉ trả trang mới nhất: thay phần đó, giữ các tin cũ hơn đã tải.
 * Trang mới không gối lên tin đang có nghĩa là hụt một đoạn ở giữa, khi đó bỏ phần cũ để không hiện thiếu tin.
 */
export function mergeLatest<T extends WithId>(current: T[], latest: T[]): { items: T[]; keptOlder: boolean } {
  const fresh = new Set(latest.map((m) => m.id));
  const at = current.findIndex((m) => fresh.has(m.id));
  return at > 0 ? { items: [...current.slice(0, at), ...latest], keptOlder: true } : { items: latest, keptOlder: false };
}
