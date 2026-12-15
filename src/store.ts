import { get, set, del } from 'idb-keyval';
import { nanoid } from 'nanoid';
import type { Board } from './types';

const BOARDS = 'boards';

export async function loadBoards(): Promise<Board[]> {
  return (await get<Board[]>(BOARDS)) ?? [];
}

export async function saveBoards(boards: Board[]): Promise<void> {
  await set(BOARDS, boards);
}

export function newBoard(name = 'Sans titre'): Board {
  const now = Date.now();
  return { id: nanoid(10), name, createdAt: now, updatedAt: now, items: [] };
}

// Images are kept as Blobs in IndexedDB, keyed by their own id.
export async function putImage(blob: Blob): Promise<string> {
  const id = nanoid(12);
  await set('img:' + id, blob);
  return id;
}

export async function deleteImage(id: string): Promise<void> {
  urlCache.delete(id);
  await del('img:' + id);
}

const urlCache = new Map<string, Promise<string | null>>();

export function imageUrl(id: string): Promise<string | null> {
  let p = urlCache.get(id);
  if (!p) {
    p = get<Blob>('img:' + id).then((b) => (b ? URL.createObjectURL(b) : null));
    urlCache.set(id, p);
  }
  return p;
}

/** Reads an image file's natural size. */
export function imageSize(blob: Blob): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { resolve({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = reject;
    img.src = url;
  });
}
