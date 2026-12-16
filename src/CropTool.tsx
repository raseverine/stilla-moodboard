import type { Crop, PhotoItem } from './types';
import PhotoImg from './PhotoImg';
import { cropStyle } from './PhotoImg';
import { useEffect, useState } from 'react';
import { imageUrl } from './store';

const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 };
const MIN = 0.05;

/** The whole image's box on the board, worked out from the photo and its current crop. */
export function fullBox(it: PhotoItem) {
  const c = it.crop ?? FULL;
  const w = it.w / c.w, h = it.h / c.h;
  return { x: it.x - c.x * w, y: it.y - c.y * h, w, h };
}

/** Largest crop of the given shape (width / height on screen), centered where the current one is. */
export function cropForRatio(it: PhotoItem, rect: Crop, ratio: number | null): Crop {
  const F = fullBox(it);
  if (ratio === null) return rect;
  const k = (ratio * F.h) / F.w; // width / height, in fractions of the image
  let w = 1, h = w / k;
  if (h > 1) { h = 1; w = k; }
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
}

/** Photo position, size and crop once the crop is applied: the kept part stays where it is. */
export function applyCrop(it: PhotoItem, r: Crop) {
  const F = fullBox(it);
  const full = r.x < 0.001 && r.y < 0.001 && r.w > 0.999 && r.h > 0.999;
  return {
    x: Math.round(F.x + r.x * F.w), y: Math.round(F.y + r.y * F.h),
    w: Math.round(r.w * F.w), h: Math.round(r.h * F.h),
    crop: full ? undefined : r,
  };
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

type Corner = 'nw' | 'ne' | 'sw' | 'se';

/**
 * Crop frame drawn over a photo, in board coordinates: the whole image is shown faded,
 * the kept part bright. Drag inside to move the frame, drag a corner to resize it.
 */
export default function CropTool({ item, rect, ratio, zoom, onChange }: {
  item: PhotoItem; rect: Crop; ratio: number | null; zoom: number; onChange: (r: Crop) => void;
}) {
  const F = fullBox(item);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { imageUrl(item.blobId).then(setUrl); }, [item.blobId]);

  const start = (e: React.PointerEvent, corner: Corner | null) => {
    e.stopPropagation();
    e.preventDefault();
    const r0 = rect, sx = e.clientX, sy = e.clientY;
    const k = ratio === null ? null : (ratio * F.h) / F.w;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const dx = (ev.clientX - sx) / zoom / F.w, dy = (ev.clientY - sy) / zoom / F.h;
      if (!corner) {
        onChange({ ...r0, x: clamp(r0.x + dx, 0, 1 - r0.w), y: clamp(r0.y + dy, 0, 1 - r0.h) });
        return;
      }
      const west = corner.includes('w'), north = corner.includes('n');
      const ax = west ? r0.x + r0.w : r0.x, ay = north ? r0.y + r0.h : r0.y;
      const px = (west ? r0.x : r0.x + r0.w) + dx, py = (north ? r0.y : r0.y + r0.h) + dy;
      const maxW = west ? ax : 1 - ax, maxH = north ? ay : 1 - ay;
      let w = clamp(west ? ax - px : px - ax, MIN, maxW);
      let h = clamp(north ? ay - py : py - ay, MIN, maxH);
      if (k) {
        h = w / k;
        if (h > maxH) { h = maxH; w = h * k; }
        if (w > maxW) { w = maxW; h = w / k; }
      }
      onChange({ x: west ? ax - w : ax, y: north ? ay - h : ay, w, h });
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };

  const pct = (v: number) => `${v * 100}%`;
  const handle = 12 / zoom;
  return (
    <div className="crop-tool" style={{ left: F.x, top: F.y, width: F.w, height: F.h }}
      onPointerDown={(e) => e.stopPropagation()}>
      <span className="crop-faded"><PhotoImg id={item.blobId} /></span>
      <div className="crop-rect" style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h), outlineWidth: 1 / zoom }}
        onPointerDown={(e) => start(e, null)}>
        {url && <span className="crop-box"><img src={url} alt="" draggable={false} style={cropStyle(rect)} /></span>}
        <span className="crop-thirds" style={{ borderWidth: 1 / zoom }} />
        {(['nw', 'ne', 'sw', 'se'] as Corner[]).map((c) => (
          <span key={c} className={'crop-handle ' + c} onPointerDown={(e) => start(e, c)}
            style={{ width: handle, height: handle, margin: -handle / 2 }} />
        ))}
      </div>
    </div>
  );
}
