import { BAN } from './ban';
import type { MessageAttachment } from './types';

/** Cùng danh sách với HOST_ANH_RE ở máy chủ: ảnh ở các CDN này lấy qua API cùng gốc. */
const PROXIED_IMAGE_HOST = /^(?:[a-z0-9-]+\.)+(?:zdn\.vn|zadn\.vn|zalo\.me|zaloapp\.com|fbcdn\.net|fbsbx\.com|tiktokcdn\.com)$/i;

/** Chỉ nhận http(s) hoặc đường trong site; link từ phía khách có thể là javascript: hay data:. */
export function safeAttachmentUrl(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim();
  if (/^\/(?![/\\])/.test(s)) return `${BAN.gocTep}${s}`;
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    return new URL(s).href;
  } catch {
    return null;
  }
}

export function imageSrc(url: string): string {
  if (!url.startsWith('https://')) return url;
  return PROXIED_IMAGE_HOST.test(new URL(url).hostname) ? `/api/dash/crm-hop-thu/anh?u=${encodeURIComponent(url)}` : url;
}

const TYPE_LABEL: Record<string, string> = {
  image: 'Ảnh',
  sticker: 'Sticker',
  video: 'Video',
  audio: 'Tin nhắn thoại',
  location: 'Vị trí',
  link: 'Liên kết',
  file: 'Tệp',
  form: 'Đã gửi form xin tên và SĐT cho khách',
  'xin-chan-doan': 'Đã xin app gửi chẩn đoán máy',
  'chan-doan': 'Chẩn đoán máy của khách',
};

export type AttachmentView = { kind: 'image' | 'sticker' | 'video' | 'audio' | 'link' | 'file' | 'label'; url: string; label: string };

/** Zalo PC gửi .mp4 dưới dạng tệp nên xét cả đuôi. Link đã nằm trong chữ của tin thì không vẽ lại. */
export function attachmentViews(list: MessageAttachment[] | null | undefined, text = ''): AttachmentView[] {
  return (list ?? [])
    .filter((a) => !(a.type === 'link' && a.url && text.includes(a.url)))
    .map((a) => {
      const label = a.name?.trim() || TYPE_LABEL[a.type] || 'Tệp đính kèm';
      const url = safeAttachmentUrl(a.url);
      if (!url) return { kind: 'label', url: '', label };
      if (a.type === 'image' || a.type === 'sticker' || a.type === 'audio' || a.type === 'link') return { kind: a.type, url, label };
      const isVideo = a.type === 'video' || /\.(mp4|m4v|mov|webm)$/i.test((a.name ?? a.url ?? '').trim());
      return { kind: isVideo ? 'video' : 'file', url, label };
    });
}

export const MAX_UPLOAD_FILES = 10;
export const UPLOAD_BATCH_SIZE = 4;
const MB = 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const DOC_EXTENSIONS = ['.pdf', '.xlsx', '.docx'];
export const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/mp4', 'audio/x-m4a'];
export const AUDIO_EXTENSIONS = ['.webm', '.ogg', '.mp3', '.wav', '.m4a'];

/** Chia danh sách tệp thành các lô ≤ `size` (backend /tep nhận tối đa 4 tệp/lượt). */
export function chunkFiles<T>(list: readonly T[], size = UPLOAD_BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Kênh hỗ trợ gửi tin nhắn thoại (audio) từ ô soạn. */
export function supportsVoiceMessage(channelType: string): boolean {
  return BAN.guiTep && ['WEB_CHAT', 'ZALO_PERSONAL', 'TELEGRAM', 'FB_PAGE'].includes(channelType);
}

/** Kênh hỗ trợ dán ảnh / kéo thả ảnh vào ô soạn. */
export function supportsImagePaste(channelType: string): boolean {
  return uploadAccept(channelType) !== null;
}

/** Tệp gửi được theo kênh. Zalo cá nhân, Telegram, Web chat: ảnh + tài liệu + âm thanh. Fanpage: ảnh + âm thanh. Zalo OA: chỉ ảnh. FB cá nhân, TikTok cá nhân: chỉ chữ. */
export function uploadAccept(channelType: string): string | null {
  if (!BAN.guiTep) return null;
  if (channelType === 'WEB_CHAT' || channelType === 'TELEGRAM' || channelType === 'ZALO_PERSONAL') {
    return [...IMAGE_TYPES, ...DOC_EXTENSIONS, ...AUDIO_EXTENSIONS].join(',');
  }
  if (channelType === 'FB_PAGE') return [...IMAGE_TYPES, ...AUDIO_EXTENSIONS].join(',');
  if (channelType === 'ZALO_OA') return IMAGE_TYPES.join(',');
  return null;
}

export function isImageFile(file: Pick<File, 'type' | 'name'>): boolean {
  return IMAGE_TYPES.includes(file.type) || /\.(jpe?g|png|webp|gif)$/i.test(file.name);
}

export function isAudioFile(file: Pick<File, 'type' | 'name'>): boolean {
  const baseType = (file.type || '').split(';')[0]!.trim().toLowerCase();
  return AUDIO_TYPES.includes(baseType) || AUDIO_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext));
}

export function uploadError(file: Pick<File, 'name' | 'type' | 'size'>, channelType: string): string | null {
  const accept = uploadAccept(channelType)?.split(',') ?? [];
  if (!accept.length) return 'Kênh này chỉ gửi được tin nhắn chữ';
  const baseType = (file.type || '').split(';')[0]!.trim().toLowerCase();
  const isImage = IMAGE_TYPES.includes(baseType) && accept.includes(baseType);
  const isDoc = DOC_EXTENSIONS.some((ext) => accept.includes(ext) && file.name.toLowerCase().endsWith(ext));
  const isAudio = supportsVoiceMessage(channelType) && isAudioFile(file);
  if (!isImage && !isDoc && !isAudio) {
    if (accept.includes('.pdf')) return 'Chỉ gửi được ảnh, PDF, Excel (.xlsx), Word (.docx) hoặc tin thoại (webm, ogg, mp3, wav, m4a)';
    if (accept.includes('.webm')) return 'Kênh này chỉ gửi được ảnh JPG, PNG, WebP, GIF hoặc tin thoại';
    return 'Kênh này chỉ gửi được ảnh JPG, PNG, WebP hoặc GIF';
  }
  if (isImage && file.size > 5 * MB) return 'Mỗi ảnh tối đa 5 MB';
  return file.size > 10 * MB ? 'Mỗi tệp tối đa 10 MB' : null;
}
