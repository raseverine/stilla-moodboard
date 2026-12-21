import { nanoid } from 'nanoid';
import type { PhotoItem } from './types';
import { imageSize, putImage, online } from './store';
import { post } from './odoo';

const MAX_SIDE = 360;

function sized(w: number, h: number) {
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  return { w: Math.round(w * scale), h: Math.round(h * scale) };
}

/** Stores an image file and returns a photo item placed at `at`. */
export async function photoFromBlob(blob: Blob, at: { x: number; y: number }, z: number): Promise<PhotoItem> {
  const { w, h } = await imageSize(blob);
  const blobId = await putImage(blob);
  return { id: nanoid(10), type: 'photo', blobId, x: Math.round(at.x), y: Math.round(at.y), ...sized(w, h), z };
}

/**
 * Adds an image from the web. We try to download it, so the board keeps its own
 * copy; sites that forbid that (no CORS) are kept as a link to the original.
 */
export async function photoFromUrl(url: string, at: { x: number; y: number }, z: number): Promise<PhotoItem> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (res.ok) {
      const blob = await res.blob();
      if (blob.type.startsWith('image/')) return await photoFromBlob(blob, at, z);
    }
  } catch { /* blocked by the site */ }
  if (online) {
    // The Stilla server downloads it instead, so the board keeps its own copy.
    try {
      const { id } = await post<{ id: string }>('/photos/import', { url });
      const { w, h } = await remoteSize('/stilla/photo/' + id.slice(2));
      return { id: nanoid(10), type: 'photo', blobId: id, x: Math.round(at.x), y: Math.round(at.y), ...sized(w, h), z };
    } catch { /* fall back to a link */ }
  }
  const { w, h } = await remoteSize(url);
  return { id: nanoid(10), type: 'photo', blobId: url, x: Math.round(at.x), y: Math.round(at.y), ...sized(w, h), z };
}

function remoteSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new Error('Image introuvable à cette adresse'));
    img.src = url;
  });
}

/** Finds an image address in what was dropped or pasted from another page. */
export function imageUrlFrom(data: DataTransfer | null): string | null {
  if (!data) return null;
  const html = data.getData('text/html');
  const fromHtml = html && /<img[^>]+src=["']([^"']+)["']/i.exec(html)?.[1];
  const candidates = [fromHtml, ...data.getData('text/uri-list').split('\n'), data.getData('text/plain')];
  for (const c of candidates) {
    const u = c?.trim().replace(/&amp;/g, '&');
    if (u && /^https?:\/\/\S+$/i.test(u)) return u;
  }
  return null;
}
