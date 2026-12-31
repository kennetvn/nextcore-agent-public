import { useEffect, useRef } from 'react';

export function QrCanvas({ dataUrl, label }: { dataUrl: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !dataUrl.startsWith('data:image/png;base64,')) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const im = new Image();
    im.onload = () => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.drawImage(im, 0, 0, cv.width, cv.height);
    };
    im.src = dataUrl;
  }, [dataUrl]);
  return <canvas ref={ref} className="cn-qr__a" width={184} height={184} role="img" aria-label={label} />;
}
