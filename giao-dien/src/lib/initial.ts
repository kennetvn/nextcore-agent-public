/** Chữ cái đại diện: từ cuối cùng có chữ hoặc số. Emoji bị bỏ qua, vì cắt nửa ký tự emoji hiện thành «�». */
export function initial(name: string): string {
  const words = name.trim().split(/\s+/).reverse();
  for (const w of words) {
    const m = /[\p{L}\p{N}]/u.exec(w);
    if (m) return m[0].toUpperCase();
  }
  return '?';
}
