import { useEffect, useState } from 'react';
import { isAudioFile, isImageFile } from '../lib/attachments';
import type { PendingFile } from '../lib/composer';
import { Icon } from './Icons';

function PendingPreview({ file }: { file: File }) {
  const isImg = isImageFile(file);
  const isAud = !isImg && isAudioFile(file);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isImg && !isAud) return;
    const obj = URL.createObjectURL(file);
    setUrl(obj);
    return () => {
      URL.revokeObjectURL(obj);
      setUrl(null);
    };
  }, [file, isImg, isAud]);

  if (isImg && url) return <img className="cp-thumb" src={url} alt={file.name} width={64} height={64} loading="lazy" decoding="async" />;
  if (isAud && url) return <audio className="cp-audio" src={url} controls preload="metadata" aria-label={file.name} />;
  return <Icon name={isAud ? 'audio' : 'clip'} />;
}

export function ComposerTray({
  files,
  disabled,
  onRemove,
}: {
  files: readonly PendingFile[];
  disabled: boolean;
  onRemove: (id: string) => void;
}) {
  if (!files.length) return null;
  return (
    <ul className="at-tray cp-tray" aria-label="Tệp chờ gửi">
      {files.map((f) => {
        const isImg = isImageFile(f.file);
        const isAud = !isImg && isAudioFile(f.file);
        return (
          <li key={f.id} className={isImg ? 'cp-tray__img' : isAud ? 'cp-tray__aud' : undefined}>
            <PendingPreview file={f.file} />
            {!isImg && !isAud && <span>{f.file.name}</span>}
            <button
              type="button"
              className="ms-btn ms-btn--ghost ms-btn--sm cp-tray__x"
              aria-label={`Bỏ tệp ${f.file.name}`}
              disabled={disabled}
              onClick={() => onRemove(f.id)}
            >
              ×
            </button>
          </li>
        );
      })}
    </ul>
  );
}
