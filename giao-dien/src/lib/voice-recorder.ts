import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

export const MAX_VOICE_SECONDS = 180;

const CANDIDATE_MIMES: readonly { mime: string; ext: string }[] = [
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/webm', ext: 'webm' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
  { mime: 'audio/ogg', ext: 'ogg' },
  { mime: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' },
  { mime: 'audio/mp4', ext: 'm4a' },
];

export function pickAudioMimeType(isSupported?: (mime: string) => boolean): { mime: string; ext: string } | null {
  const check = isSupported ?? (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function' ? (m) => MediaRecorder.isTypeSupported(m) : null);
  if (!check) return null;
  for (const c of CANDIDATE_MIMES) {
    if (check(c.mime)) return c;
  }
  return null;
}

export function hasVoiceRecorder(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    pickAudioMimeType() !== null
  );
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export type VoiceRecorderState = 'idle' | 'recording' | 'preview';

const noopSubscribe = () => () => {};

/** Ghi âm tin thoại từ micro để gửi như tệp đính kèm audio. */
export function useVoiceRecorder(onError?: (message: string) => void) {
  const supported = useSyncExternalStore(noopSubscribe, hasVoiceRecorder, () => false);
  const [state, setState] = useState<VoiceRecorderState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardRef = useRef(false);
  const previewRef = useRef<string | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  previewRef.current = previewUrl;

  const stopTracks = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const clearPreview = useCallback(() => {
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }
    setPreviewUrl(null);
    setFile(null);
  }, []);

  const cancel = useCallback(() => {
    discardRef.current = true;
    const rec = recRef.current;
    recRef.current = null;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    }
    stopTracks();
    chunksRef.current = [];
    clearPreview();
    setSeconds(0);
    setState('idle');
  }, [clearPreview, stopTracks]);

  useEffect(() => cancel, [cancel]);

  const stop = useCallback(() => {
    const rec = recRef.current;
    if (rec && rec.state !== 'inactive') {
      discardRef.current = false;
      rec.stop();
    }
  }, []);

  const start = useCallback(async () => {
    if (recRef.current || state === 'recording') return;
    const chosen = pickAudioMimeType();
    if (!chosen || !navigator.mediaDevices?.getUserMedia) {
      onErrorRef.current?.('Trình duyệt này chưa hỗ trợ ghi âm tin thoại.');
      return;
    }
    clearPreview();
    setSeconds(0);
    discardRef.current = false;
    chunksRef.current = [];
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      onErrorRef.current?.(
        name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? 'Trình duyệt chưa cho dùng micro. Bấm biểu tượng ổ khoá để cho phép.'
          : 'Không mở được micro để ghi âm.',
      );
      return;
    }
    try {
      const rec = new MediaRecorder(stream, { mimeType: chosen.mime });
      streamRef.current = stream;
      recRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        recRef.current = null;
        stopTracks();
        const chunks = chunksRef.current;
        chunksRef.current = [];
        if (discardRef.current || !chunks.length) {
          setState('idle');
          return;
        }
        const baseMime = chosen.mime.split(';')[0]!;
        const blob = new Blob(chunks, { type: baseMime });
        if (blob.size < 256) {
          onErrorRef.current?.('Bản ghi quá ngắn, hãy nói lại.');
          setState('idle');
          return;
        }
        const outFile = new File([blob], `tin-thoai-${Date.now()}.${chosen.ext}`, { type: baseMime });
        const url = URL.createObjectURL(blob);
        previewRef.current = url;
        setFile(outFile);
        setPreviewUrl(url);
        setState('preview');
      };
      rec.start(250);
      setState('recording');
      const startedAt = Date.now();
      timerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        setSeconds(elapsed);
        if (elapsed >= MAX_VOICE_SECONDS) stop();
      }, 250);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      recRef.current = null;
      onErrorRef.current?.('Không bắt đầu được ghi âm.');
    }
  }, [clearPreview, state, stop, stopTracks]);

  /** Lấy tệp ghi âm để đính vào khay/gửi và đưa bộ ghi về rảnh (không thu hồi URL nếu caller tự dùng File). */
  const consume = useCallback((): File | null => {
    const out = file;
    clearPreview();
    setSeconds(0);
    setState('idle');
    return out;
  }, [clearPreview, file]);

  return { supported, state, seconds, file, previewUrl, start, stop, cancel, consume };
}
