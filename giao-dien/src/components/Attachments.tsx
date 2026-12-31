import { useState } from 'react';
import { attachmentViews, imageSrc, type AttachmentView } from '../lib/attachments';
import type { MessageAttachment, MessageThoai } from '../lib/types';
import { Icon } from './Icons';

function VoiceTranscript({ thoai }: { thoai?: MessageThoai | null }) {
  if (!thoai) return null;
  if (thoai.trangThai === 'xong' && thoai.chu) {
    return <p className="at-thoai" aria-label="Nội dung tin thoại">{thoai.chu}</p>;
  }
  if (thoai.trangThai === 'khong-chac') {
    return (
      <p className="at-thoai at-thoai--warn" aria-label="Chưa nghe rõ tin thoại">
        <span>Chưa nghe rõ{thoai.lyDo ? ` (${thoai.lyDo})` : ''}</span>
        {thoai.chu ? ` · đoán: ${thoai.chu}` : ''}
      </p>
    );
  }
  return <p className="at-thoai at-thoai--warn">Chưa chuyển được tin thoại thành chữ</p>;
}

function FileLink({ view }: { view: AttachmentView }) {
  return (
    <a className="at-file" href={view.url} target="_blank" rel="noopener noreferrer">
      <Icon name={view.kind === 'link' ? 'globe' : 'clip'} />
      <span>{view.kind === 'link' && view.label === 'Liên kết' ? view.url : view.label}</span>
    </a>
  );
}

/** Ảnh hỏng (link CDN hết hạn, máy chủ lạ) thì còn lại một link mở được, không để khung vỡ. */
function Picture({ view, onLoad }: { view: AttachmentView; onLoad?: () => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <FileLink view={view} />;
  const img = (
    <img src={imageSrc(view.url)} alt={view.label} loading="lazy" decoding="async" onLoad={onLoad} onError={() => setFailed(true)} />
  );
  if (view.kind === 'sticker') return <span className="at-sticker">{img}</span>;
  return (
    <a className="at-img" href={view.url} target="_blank" rel="noopener noreferrer" aria-label={`Mở ${view.label}`}>
      {img}
    </a>
  );
}

export function Attachments({ list, text, thoai, onLoad }: { list?: MessageAttachment[] | null; text?: string; thoai?: MessageThoai | null; onLoad?: () => void }) {
  const views = attachmentViews(list, text);
  if (!views.length) return null;
  let audioDaVe = false;
  return (
    <div className="at-list">
      {views.map((v, i) => {
        const key = `${i}-${v.url}`;
        if (v.kind === 'label') return <span key={key} className="at-label">{v.label}</span>;
        if (v.kind === 'image' || v.kind === 'sticker') return <Picture key={key} view={v} onLoad={onLoad} />;
        if (v.kind === 'video') return <video key={key} className="at-video" src={v.url} controls preload="metadata" aria-label={v.label} />;
        if (v.kind === 'audio') {
          const hienThoai = !audioDaVe && thoai;
          audioDaVe = true;
          return (
            <div key={key}>
              <audio className="at-audio" src={v.url} controls preload="none" aria-label={v.label} />
              {hienThoai ? <VoiceTranscript thoai={thoai} /> : null}
            </div>
          );
        }
        return <FileLink key={key} view={v} />;
      })}
    </div>
  );
}
