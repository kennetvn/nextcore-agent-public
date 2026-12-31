import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => RecognitionInstance;

function getSpeechCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const hasSpeechRecognition = () => getSpeechCtor() !== null;

const SPEECH_ERROR: Record<string, string> = {
  'not-allowed': 'Trình duyệt chưa cho dùng micro. Bấm biểu tượng ổ khoá trên thanh địa chỉ để cho phép.',
  'service-not-allowed': 'Trình duyệt chưa cho dùng micro. Bấm biểu tượng ổ khoá trên thanh địa chỉ để cho phép.',
  'audio-capture': 'Không tìm thấy micro trên máy.',
  network: 'Mất mạng nên không nhận được giọng nói. Thử lại sau.',
  'no-speech': 'Chưa nghe thấy gì. Bấm lại rồi nói gần micro hơn.',
};

const noopSubscribe = () => () => {};

/**
 * Nói thành chữ ở ô soạn tin.
 * Tạm dùng Web Speech API khi trình duyệt hỗ trợ; ẩn nút khi trình duyệt không hỗ trợ.
 */
export function useVoiceToText(onFinal: (text: string) => void, onError?: (message: string) => void) {
  const supported = useSyncExternalStore(noopSubscribe, hasSpeechRecognition, () => false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const recRef = useRef<RecognitionInstance | null>(null);
  const onFinalRef = useRef(onFinal);
  const onErrorRef = useRef(onError);
  onFinalRef.current = onFinal;
  onErrorRef.current = onError;

  const abort = useCallback(() => {
    const cur = recRef.current;
    recRef.current = null;
    cur?.abort();
    setListening(false);
    setInterim('');
  }, []);

  useEffect(() => abort, [abort]);

  const start = useCallback(() => {
    const Ctor = getSpeechCtor();
    if (!Ctor || recRef.current) return;
    const rec = new Ctor();
    rec.lang = 'vi-VN';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let pending = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const chunk = res?.[0]?.transcript?.trim() ?? '';
        if (!chunk) continue;
        if (res?.isFinal) onFinalRef.current(chunk);
        else pending += `${chunk} `;
      }
      setInterim(pending.trim());
    };
    rec.onerror = (e) => {
      if (e.error !== 'aborted') onErrorRef.current?.(SPEECH_ERROR[e.error] ?? 'Không nhận được giọng nói. Thử lại.');
    };
    rec.onend = () => {
      recRef.current = null;
      setListening(false);
      setInterim('');
    };
    try {
      rec.start();
      recRef.current = rec;
      setListening(true);
    } catch {
      onErrorRef.current?.('Không bật được micro. Thử lại.');
    }
  }, []);

  const stop = useCallback(() => {
    recRef.current?.stop();
  }, []);

  return { supported, listening, interim, start, stop, abort };
}
