import { useEffect, useState } from 'react';
import type { Crop } from './types';
import { imageUrl } from './store';

/** Style that shows only the `crop` part of an image, filling its box. */
export function cropStyle(crop?: Crop): React.CSSProperties | undefined {
  if (!crop) return undefined;
  return {
    position: 'absolute', maxWidth: 'none', objectFit: 'fill',
    width: `${100 / crop.w}%`, height: `${100 / crop.h}%`,
    left: `${(-crop.x / crop.w) * 100}%`, top: `${(-crop.y / crop.h) * 100}%`,
  };
}

/** A stored photo, cropped if needed. Fills its positioned parent. */
export default function PhotoImg({ id, crop, fallback }: { id: string; crop?: Crop; fallback?: React.ReactNode }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { imageUrl(id).then(setUrl); }, [id]);
  if (!url) return <>{fallback ?? null}</>;
  return (
    <span className="crop-box">
      <img src={url} alt="" draggable={false} style={cropStyle(crop)} />
    </span>
  );
}
