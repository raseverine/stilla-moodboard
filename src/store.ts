import { get, set, del } from 'idb-keyval';
import { nanoid } from 'nanoid';
import type { Board, Comment, SharedBoard } from './types';
import { odooOn, get as apiGet, post, upload } from './odoo';

/*
 * Two backends behind one set of functions:
 * - online (Odoo, module « stilla » on erp.biinome.app): boards, photos and share links in the ERP;
 * - local: everything in this browser's IndexedDB, no sharing.
 */
export const online = odooOn;

type Row = { id: string; name: string; items: Board['items']; share_token: string | null; share_mode: 'read' | 'comment'; approved_at: string | null; created_at: string; updated_at: string };
const fromRow = (r: Row): Board => ({
  id: r.id, name: r.name, items: r.items, shareToken: r.share_token, shareMode: r.share_mode,
  approvedAt: r.approved_at, createdAt: Date.parse(r.created_at), updatedAt: Date.parse(r.updated_at),
});

export async function loadBoards(): Promise<Board[]> {
  if (online) {
    const { boards } = await apiGet<{ boards: Row[] }>('/boards');
    return boards.map(fromRow);
  }
  return (await get<Board[]>('boards')) ?? [];
}

export async function saveBoard(b: Board, all: Board[]): Promise<void> {
  if (online) {
    await post('/boards/save', {
      id: b.id, name: b.name, items: b.items, share_token: b.shareToken ?? null,
      share_mode: b.shareMode ?? 'comment', updated_at: new Date(b.updatedAt).toISOString(),
    });
    return;
  }
  await set('boards', all);
}

export async function deleteBoard(id: string, all: Board[]): Promise<void> {
  if (online) {
    await post('/boards/delete', { id });
    return;
  }
  await set('boards', all);
}

export function newBoard(name = 'Sans titre'): Board {
  const now = Date.now();
  return { id: nanoid(10), name, createdAt: now, updatedAt: now, items: [], shareMode: 'comment' };
}

/* Photos. Online ids are "p/<key>", served by Odoo at /stilla/photo/<key>; local ids are IndexedDB keys. */

export async function putImage(blob: File | Blob): Promise<string> {
  if (online) return upload(blob);
  const id = nanoid(12);
  await set('img:' + id, blob);
  return id;
}

/** A photo kept as a link to an image on another website. */
export const isRemote = (id: string) => /^https?:\/\//.test(id);

export async function deleteImage(id: string): Promise<void> {
  urlCache.delete(id);
  if (isRemote(id)) return;
  if (id.includes('/')) { if (online) await post('/photos/delete', { id }); return; }
  await del('img:' + id);
}

const urlCache = new Map<string, Promise<string | null>>();

export function imageUrl(id: string): Promise<string | null> {
  let p = urlCache.get(id);
  if (!p) {
    p = isRemote(id) ? Promise.resolve(id) : id.includes('/')
      ? Promise.resolve(id.startsWith('p/') ? '/stilla/photo/' + id.slice(2) : null)
      : get<Blob>('img:' + id).then((b) => (b ? URL.createObjectURL(b) : null));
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

/* Sharing (online only). */

export const shareUrl = (token: string) => `${location.origin}${location.pathname}#/s/${token}`;
export const newShareToken = () => nanoid(14);

export async function ownerComments(boardId: string): Promise<Comment[]> {
  if (!online) return [];
  const { comments } = await apiGet<{ comments: Comment[] }>(`/boards/${encodeURIComponent(boardId)}/comments`);
  return comments;
}

export async function ownerReply(boardId: string, body: string): Promise<void> {
  if (!online) return;
  await post(`/boards/${encodeURIComponent(boardId)}/reply`, { body });
}

export async function loadShared(token: string): Promise<SharedBoard | null> {
  if (!online) return null;
  try {
    const { board } = await apiGet<{ board: SharedBoard }>(`/s/${encodeURIComponent(token)}`);
    return board;
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

export async function sharedComment(token: string, author: string, body: string): Promise<void> {
  await post(`/s/${encodeURIComponent(token)}/comment`, { author, body });
}

export async function sharedApprove(token: string, approved: boolean): Promise<void> {
  await post(`/s/${encodeURIComponent(token)}/approve`, { approved });
}
