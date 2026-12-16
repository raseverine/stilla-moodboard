/** Geometry for the canvas: magnetic snapping, alignment and spacing. */

export const GRID = 20;

export type Box = { x: number; y: number; w: number; h: number };
/** A guide line drawn while something snaps, in board coordinates. */
export type Guide = { x1: number; y1: number; x2: number; y2: number };

export function unionBox(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.w)), btm = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: r - x, h: btm - y };
}

type Hit = { diff: number; at: number; other: Box };

/** Closest match (within `threshold`) between any of `mine` and any edge/center of `others`. */
function closest(mine: number[], others: Box[], edges: (b: Box) => number[], threshold: number): Hit | null {
  let best: Hit | null = null;
  for (const o of others) {
    for (const t of edges(o)) {
      for (const m of mine) {
        const diff = t - m;
        if (Math.abs(diff) <= threshold && (!best || Math.abs(diff) < Math.abs(best.diff))) best = { diff, at: t, other: o };
      }
    }
  }
  return best;
}

const xs = (b: Box) => [b.x, b.x + b.w / 2, b.x + b.w];
const ys = (b: Box) => [b.y, b.y + b.h / 2, b.y + b.h];
const snapGrid = (v: number) => Math.round(v / GRID) * GRID - v;

function vGuide(x: number, a: Box, b: Box): Guide {
  return { x1: x, x2: x, y1: Math.min(a.y, b.y) - 12, y2: Math.max(a.y + a.h, b.y + b.h) + 12 };
}
function hGuide(y: number, a: Box, b: Box): Guide {
  return { y1: y, y2: y, x1: Math.min(a.x, b.x) - 12, x2: Math.max(a.x + a.w, b.x + b.w) + 12 };
}

/**
 * Where a box being moved should land: its edges or center stick to those of the other
 * boxes nearby; otherwise, with the grid on, its top-left corner sticks to the grid.
 * Returns the correction to add to the move, and the guides to draw.
 */
export function snapMove(box: Box, others: Box[], threshold: number, grid: boolean) {
  const guides: Guide[] = [];
  let dx = 0, dy = 0;
  const hx = closest(xs(box), others, xs, threshold);
  if (hx) { dx = hx.diff; guides.push(vGuide(hx.at, { ...box, x: box.x + dx }, hx.other)); }
  else if (grid) dx = snapGrid(box.x);
  const hy = closest(ys(box), others, ys, threshold);
  if (hy) { dy = hy.diff; guides.push(hGuide(hy.at, { ...box, y: box.y + dy }, hy.other)); }
  else if (grid) dy = snapGrid(box.y);
  return { dx, dy, guides };
}

/**
 * Size of a box being resized from its bottom-right corner: the right and bottom edges
 * stick to other boxes' edges, or to the grid. With `ratio`, only the width snaps and
 * the height follows.
 */
export function snapResize(box: Box, others: Box[], threshold: number, grid: boolean, ratio?: number) {
  const guides: Guide[] = [];
  const right = box.x + box.w;
  let w = box.w, h = box.h;
  const hx = closest([right], others, (b) => [b.x, b.x + b.w], threshold);
  if (hx) { w += hx.diff; guides.push(vGuide(hx.at, box, hx.other)); }
  else if (grid) w += snapGrid(right);
  if (ratio) h = w / ratio;
  else {
    const bottom = box.y + box.h;
    const hy = closest([bottom], others, (b) => [b.y, b.y + b.h], threshold);
    if (hy) { h += hy.diff; guides.push(hGuide(hy.at, box, hy.other)); }
    else if (grid) h += snapGrid(bottom);
  }
  return { w, h, guides };
}

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** New positions that line the boxes up on one side (or center) of their common bounds. */
export function align<T extends Box & { id: string }>(boxes: T[], mode: AlignMode): Map<string, { x: number; y: number }> {
  const u = unionBox(boxes);
  const out = new Map<string, { x: number; y: number }>();
  for (const b of boxes) {
    let { x, y } = b;
    if (mode === 'left') x = u.x;
    if (mode === 'center') x = u.x + (u.w - b.w) / 2;
    if (mode === 'right') x = u.x + u.w - b.w;
    if (mode === 'top') y = u.y;
    if (mode === 'middle') y = u.y + (u.h - b.h) / 2;
    if (mode === 'bottom') y = u.y + u.h - b.h;
    out.set(b.id, { x: Math.round(x), y: Math.round(y) });
  }
  return out;
}

/** New positions with equal gaps between the boxes, the first and last staying put. */
export function distribute<T extends Box & { id: string }>(boxes: T[], axis: 'x' | 'y'): Map<string, { x: number; y: number }> {
  const size = axis === 'x' ? 'w' : 'h';
  const sorted = [...boxes].sort((a, b) => a[axis] + a[size] / 2 - (b[axis] + b[size] / 2));
  const out = new Map<string, { x: number; y: number }>();
  if (sorted.length < 3) return out;
  const first = sorted[0], last = sorted[sorted.length - 1];
  const span = last[axis] + last[size] - first[axis];
  const gap = (span - sorted.reduce((s, b) => s + b[size], 0)) / (sorted.length - 1);
  let pos = first[axis];
  for (const b of sorted) {
    out.set(b.id, axis === 'x' ? { x: Math.round(pos), y: b.y } : { x: b.x, y: Math.round(pos) });
    pos += b[size] + gap;
  }
  return out;
}
