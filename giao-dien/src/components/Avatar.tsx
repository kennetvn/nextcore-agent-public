import { useEffect, useState } from 'react';
import { imageSrc, safeAttachmentUrl } from '../lib/attachments';
import { initial } from '../lib/initial';

/** Ảnh đại diện thật (qua proxy nếu ở CDN Zalo/FB/TikTok); lỗi tải hoặc trống thì hiện chữ cái. */
export function Avatar({ name, src }: { name: string; src?: string | null }) {
  const safe = safeAttachmentUrl(src);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [safe]);
  return (
    <span className="dx-ava" aria-hidden="true">
      {safe && !failed ? (
        <img src={imageSrc(safe)} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        initial(name)
      )}
    </span>
  );
}
