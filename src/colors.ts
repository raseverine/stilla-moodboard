import { online } from './store';

/** Extracts a small palette from an image with a simple k-means on a downscaled copy. */
export async function extractPalette(src: string, k = 5): Promise<string[]> {
  const img = await loadImage(src);
  const size = 64;
  const scale = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const px: number[][] = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) px.push([data[i], data[i + 1], data[i + 2]]);
  if (px.length === 0) return [];

  // Seed centroids spread across pixels sorted by brightness, so results are stable.
  const sorted = [...px].sort((a, b) => lum(a) - lum(b));
  let cents = Array.from({ length: k }, (_, i) => sorted[Math.floor(((i + 0.5) / k) * sorted.length)].slice());
  const counts = new Array(k).fill(0);
  for (let iter = 0; iter < 10; iter++) {
    const sums = Array.from({ length: k }, () => [0, 0, 0]);
    counts.fill(0);
    for (const p of px) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = (p[0] - cents[c][0]) ** 2 + (p[1] - cents[c][1]) ** 2 + (p[2] - cents[c][2]) ** 2;
        if (d < bd) { bd = d; best = c; }
      }
      sums[best][0] += p[0]; sums[best][1] += p[1]; sums[best][2] += p[2]; counts[best]++;
    }
    cents = cents.map((c, i) => (counts[i] ? sums[i].map((s) => s / counts[i]) : c));
  }
  return cents
    .map((c, i) => ({ c, n: counts[i] }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    // Drop colors that are nearly the same as a more common one.
    .filter((x, i, all) => all.slice(0, i).every((y) => dist(x.c, y.c) > 24))
    .sort((a, b) => lum(a.c) - lum(b.c))
    .map((x) => toHex(x.c));
}

function dist(a: number[], b: number[]) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
function lum([r, g, b]: number[]) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
function toHex(c: number[]) { return '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase(); }

/**
 * Loads the image through fetch() first: a photo served from another origin (online
 * storage) would otherwise "taint" the canvas, and the browser would refuse to let us
 * read its pixels.
 */
async function loadImage(src: string): Promise<HTMLImageElement> {
  let res: Response | null = null;
  try {
    res = await fetch(src, { mode: 'cors', cache: 'no-store' });
  } catch { /* a site that forbids reading its images: relayed below */ }
  if ((!res || !res.ok) && online && /^https?:\/\//.test(src) && !src.startsWith(location.origin)) {
    // Image kept as a link to another site: the Stilla server fetches it for us.
    res = await fetch('/stilla/api/photos/remote?url=' + encodeURIComponent(src), { credentials: 'same-origin' });
  }
  if (!res || !res.ok) throw new Error('Photo introuvable' + (res ? ' (' + res.status + ')' : ''));
  const url = URL.createObjectURL(await res.blob());
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Photo illisible'));
      img.src = url;
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
