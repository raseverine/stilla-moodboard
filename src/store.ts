import { get, set, del } from 'idb-keyval';
import { nanoid } from 'nanoid';
import type { Board, Comment, SharedBoard } from './types';
import { supabase } from './supabase';

/*
 * Two backends behind one set of functions:
 * - online (Supabase configured): boards in Postgres, photos in Storage, share links work;
 * - local: everything in this browser's IndexedDB, no sharing.
 */
export const online = !!supabase;

type Row = { id: string; name: string; items: Board['items']; share_token: string | null; share_mode: 'read' | 'comment'; approved_at: string | null; created_at: string; updated_at: string };
const fromRow = (r: Row): Board => ({
  id: r.id, name: r.name, items: r.items, shareToken: r.share_token, shareMode: r.share_mode,
  approvedAt: r.approved_at, createdAt: Date.parse(r.created_at), updatedAt: Date.parse(r.updated_at),
});

export async function loadBoards(): Promise<Board[]> {
  if (supabase) {
    const { data, error } = await supabase.from('boards').select('*').order('updated_at', { ascending: false });
    if (error) throw error;
    return (data as Row[]).map(fromRow);
  }
  return (await get<Board[]>('boards')) ?? [];
}

export async function saveBoard(b: Board, all: Board[]): Promise<void> {
  if (supabase) {
    const { error } = await supabase.from('boards').upsert({
      id: b.id, name: b.name, items: b.items, share_token: b.shareToken ?? null,
      share_mode: b.shareMode ?? 'comment', updated_at: new Date(b.updatedAt).toISOString(),
    });
    if (error) throw error;
    return;
  }
  await set('boards', all);
}

export async function deleteBoard(id: string, all: Board[]): Promise<void> {
  if (supabase) {
    const { error } = await supabase.from('boards').delete().eq('id', id);
    if (error) throw error;
    return;
  }
  await set('boards', all);
}

export function newBoard(name = 'Sans titre'): Board {
  const now = Date.now();
  return { id: nanoid(10), name, createdAt: now, updatedAt: now, items: [], shareMode: 'comment' };
}

/* Photos. Online ids are storage paths ("<user>/<file>"); local ids are IndexedDB keys. */

export async function putImage(blob: File | Blob): Promise<string> {
  if (supabase) {
    const { data: u } = await supabase.auth.getUser();
    const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    const path = `${u.user!.id}/${nanoid(16)}.${ext}`;
    const { error } = await supabase.storage.from('photos').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
    if (error) throw error;
    return path;
  }
  const id = nanoid(12);
  await set('img:' + id, blob);
  return id;
}

/** A photo kept as a link to an image on another website. */
export const isRemote = (id: string) => /^https?:\/\//.test(id);

export async function deleteImage(id: string): Promise<void> {
  urlCache.delete(id);
  if (isRemote(id)) return;
  if (id.includes('/')) { await supabase?.storage.from('photos').remove([id]); return; }
  await del('img:' + id);
}

const urlCache = new Map<string, Promise<string | null>>();

export function imageUrl(id: string): Promise<string | null> {
  let p = urlCache.get(id);
  if (!p) {
    p = isRemote(id) ? Promise.resolve(id) : id.includes('/')
      ? Promise.resolve(supabase ? supabase.storage.from('photos').getPublicUrl(id).data.publicUrl : null)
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
  if (!supabase) return [];
  const { data } = await supabase.from('comments').select('*').eq('board_id', boardId).order('created_at');
  return (data as Comment[]) ?? [];
}

export async function ownerReply(boardId: string, body: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('comments').insert({ board_id: boardId, author: 'Studio', from_owner: true, body });
  if (error) throw error;
}

export async function loadShared(token: string): Promise<SharedBoard | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('shared_board', { token });
  if (error) throw error;
  return data as SharedBoard | null;
}

export async function sharedComment(token: string, author: string, body: string): Promise<void> {
  const { error } = await supabase!.rpc('shared_comment', { token, author, body });
  if (error) throw error;
}

export async function sharedApprove(token: string, approved: boolean): Promise<void> {
  const { error } = await supabase!.rpc('shared_approve', { token, approved });
  if (error) throw error;
}
