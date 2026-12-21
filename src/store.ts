import { get, set, del } from 'idb-keyval';
import { nanoid } from 'nanoid';
import type { Board, Comment, Invitation, InviteAnswer, Member, SharedBoard } from './types';
import { odooOn, get as apiGet, post, upload } from './odoo';
import type { ApiError } from './odoo';

/*
 * Two backends behind one set of functions:
 * - online (Odoo, module « stilla » on erp.biinome.app): boards, photos and share links in the ERP;
 * - local: everything in this browser's IndexedDB, no sharing.
 */
export const online = odooOn;

type Row = {
  id: string; name: string; items: Board['items']; share_token: string | null; share_mode: 'read' | 'comment';
  approved_at: string | null; shoot_date?: string | null; created_at: string; updated_at: string;
  version: number; role: 'owner' | 'editor'; owner_name: string; members: Member[];
};
const fromRow = (r: Row): Board => {
  // Remember what the server had, to merge if someone else saves in between.
  bases.set(r.id, r.items);
  return {
    id: r.id, name: r.name, items: r.items, shareToken: r.share_token, shareMode: r.share_mode,
    approvedAt: r.approved_at, shootDate: r.shoot_date ?? null, createdAt: Date.parse(r.created_at), updatedAt: Date.parse(r.updated_at),
    version: r.version, role: r.role, ownerName: r.owner_name, members: r.members,
  };
};
const bases = new Map<string, Board['items']>();

/**
 * Re-applies this browser's changes (since the last server copy) on top of the latest server copy:
 * items added or changed here win, items deleted here go, everything else comes from the server.
 */
export function merge(server: Board['items'], base: Board['items'], mine: Board['items']): Board['items'] {
  const key = (i: { id: string }) => i.id;
  const baseById = new Map(base.map((i) => [key(i), JSON.stringify(i)]));
  const mineById = new Map(mine.map((i) => [key(i), i]));
  const deleted = new Set([...baseById.keys()].filter((id) => !mineById.has(id)));
  const changed = new Map(mine.filter((i) => baseById.get(key(i)) !== JSON.stringify(i)).map((i) => [key(i), i]));
  const out = server.filter((i) => !deleted.has(key(i))).map((i) => changed.get(key(i)) ?? i);
  const have = new Set(out.map(key));
  for (const [id, i] of changed) if (!have.has(id)) out.push(i);
  return out;
}

export async function loadBoards(): Promise<Board[]> {
  if (online) {
    const { boards } = await apiGet<{ boards: Row[] }>('/boards');
    return boards.map(fromRow);
  }
  return (await get<Board[]>('boards')) ?? [];
}

/** Fetches one board from the server (online only). */
export async function loadBoard(id: string): Promise<Board> {
  return fromRow((await apiGet<{ board: Row }>(`/boards/${encodeURIComponent(id)}`)).board);
}

/** Saves a board. Online, returns the server's copy (merged with others' edits if needed). */
export async function saveBoard(b: Board, all: Board[]): Promise<Board | void> {
  if (online) {
    let cur = b;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { board } = await post<{ board: Row }>('/boards/save', {
          id: cur.id, name: cur.name, items: cur.items, share_token: cur.shareToken ?? null,
          share_mode: cur.shareMode ?? 'comment', shoot_date: cur.shootDate ?? null, updated_at: new Date(cur.updatedAt).toISOString(),
          base_version: cur.version ?? null,
        });
        return fromRow(board);
      } catch (e) {
        const err = e as ApiError & { data?: { board?: Row } };
        if (err.status !== 409 || !err.data?.board) throw e;
        const server = err.data.board;
        const items = merge(server.items, bases.get(cur.id) ?? [], cur.items);
        bases.set(cur.id, server.items);
        cur = { ...cur, items, version: server.version };
      }
    }
    throw new Error('Le board change trop vite ailleurs, réessayer.');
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

/** Invites someone (by email) to edit the board; returns the updated list. */
export async function inviteMember(boardId: string, email: string): Promise<Member[]> {
  const { board } = await post<{ board: Row }>(`/boards/${encodeURIComponent(boardId)}/members`, { email });
  return board.members;
}

export async function removeMember(boardId: string, email: string): Promise<Member[]> {
  const { board } = await post<{ board: Row }>(`/boards/${encodeURIComponent(boardId)}/members/remove`, { email });
  return board.members;
}

/* Notifications (online only): collaboration requests, and answers to the ones you sent. */

export type Inbox = { invitations: Invitation[]; answers: InviteAnswer[] };

export async function loadInbox(): Promise<Inbox> {
  if (!online) return { invitations: [], answers: [] };
  return apiGet<Inbox>('/notifications');
}

/** Accepts a request; returns the board, now in your list. */
export async function acceptInvitation(id: number): Promise<Board> {
  return fromRow((await post<{ board: Row }>('/notifications/accept', { id })).board);
}

export async function declineInvitation(id: number): Promise<void> {
  await post('/notifications/decline', { id });
}

export async function dismissAnswers(ids: number[]): Promise<void> {
  await post('/notifications/seen', { ids });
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

/** Address of the board's video room (Odoo Discuss). */
export async function boardCall(boardId: string, announce: boolean): Promise<string> {
  return (await post<{ url: string }>(`/boards/${encodeURIComponent(boardId)}/call`, { announce })).url;
}

export async function boardMeeting(boardId: string, start: Date, minutes: number, note: string): Promise<void> {
  await post(`/boards/${encodeURIComponent(boardId)}/meeting`, { start: start.toISOString(), minutes, note });
}

export async function cancelBoardMeeting(boardId: string, id: number): Promise<void> {
  await post(`/boards/${encodeURIComponent(boardId)}/meeting/cancel`, { id });
}

export async function sharedMeeting(token: string, start: Date, minutes: number, note: string, author: string): Promise<void> {
  await post(`/s/${encodeURIComponent(token)}/meeting`, { start: start.toISOString(), minutes, note, author });
}

export async function sharedCall(token: string, announce: boolean, author: string): Promise<string> {
  return (await post<{ url: string }>(`/s/${encodeURIComponent(token)}/call`, { announce, author })).url;
}
