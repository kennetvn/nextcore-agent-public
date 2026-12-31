import { useEffect, useRef } from 'react';

const GROUPS: readonly { label: string; emojis: readonly string[] }[] = [
  {
    label: 'Cảm xúc',
    emojis: ['😊', '😄', '🥰', '😍', '🙏', '👍', '👌', '❤️', '🎉', '✨', '😅', '😢', '😔', '🤝'],
  },
  {
    label: 'Chào hỏi & hỗ trợ',
    emojis: ['👋', '💬', '📞', '📩', '📍', '🕒', '📅', '✅', '⏳', '🔔', 'ℹ️', '⚡', '🔥', '💯'],
  },
  {
    label: 'Đặt chỗ & thanh toán',
    emojis: ['🏡', '🏠', '🛏️', '🌿', '⛰️', '🚗', '👨‍👩‍👧‍👦', '💳', '🧾', '💰', '🎁', '⭐', '📸', '📌'],
  },
];

export function EmojiPicker({
  open,
  onPick,
  onClose,
}: {
  open: boolean;
  onPick: (emoji: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div ref={ref} className="cp-emoji" role="dialog" aria-label="Chọn biểu tượng cảm xúc">
      {GROUPS.map((g) => (
        <div key={g.label} className="cp-emoji__grp">
          <h5>{g.label}</h5>
          <div className="cp-emoji__grid">
            {g.emojis.map((em) => (
              <button
                key={em}
                type="button"
                className="cp-emoji__btn"
                aria-label={em}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onPick(em)}
              >
                {em}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
