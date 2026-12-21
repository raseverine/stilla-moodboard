export type Base = { id: string; x: number; y: number; w: number; h: number; z: number };
/** Part of the image that is shown, as fractions of its full width and height. */
export type Crop = { x: number; y: number; w: number; h: number };
/** `annotation`: internal note for the studio, shown in the shooting mode, never to clients. */
export type PhotoItem = Base & { type: 'photo'; blobId: string; crop?: Crop; annotation?: string };
export type NoteItem = Base & { type: 'note'; text: string };
export type Task = { id: string; text: string; done: boolean };
/** A checklist. Its height follows the number of tasks. */
export type TodoItem = Base & { type: 'todo'; title: string; tasks: Task[] };
export const todoHeight = (n: number) => 44 + Math.max(1, n) * 30 + 34;
export type PaletteItem = Base & { type: 'palette'; label: string; colors: string[] };
/** A titled frame. Moving it moves everything that sits fully inside it. */
export type SectionItem = Base & { type: 'section'; title: string };
/** Everything placed on the canvas. */
export type Shape = PhotoItem | NoteItem | PaletteItem | SectionItem | TodoItem;
/** An arrow from one shape to another. It has no position of its own. */
export type LinkItem = { id: string; type: 'link'; from: string; to: string };
export type Item = Shape | LinkItem;

export const isShape = (i: Item): i is Shape => i.type !== 'link';
export const shapesOf = (items: Item[]): Shape[] => items.filter(isShape);
/** What a person would count as "elements" (frames and arrows aside). */
export const contentCount = (items: Item[]) => items.filter((i) => i.type !== 'link' && i.type !== 'section').length;

export type Board = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  items: Item[];
  shareToken?: string | null;
  shareMode?: 'read' | 'comment';
  approvedAt?: string | null;
  /** Day of the shoot, 'YYYY-MM-DD'. */
  shootDate?: string | null;
  /** Server copy this version is based on (online only), to merge with other people's edits. */
  version?: number;
  /** 'editor' when someone else shared the board with you to edit it. */
  role?: 'owner' | 'editor';
  ownerName?: string;
  members?: Member[];
};

/** pending: invited by email, no account yet; invited: the request waits in their notifications. */
export type Member = { email: string; name: string | null; state: 'pending' | 'invited' | 'active' | 'declined' };

/** Someone asks you to collaborate on their board. */
export type Invitation = { id: number; board_id: string; board_name: string; from: string; item_count: number; created_at: string };
/** Someone answered a collaboration request you sent. */
export type InviteAnswer = { id: number; board_id: string; board_name: string; who: string; accepted: boolean; answered_at: string };

export type Comment = { id: number; author: string; from_owner: boolean; author_id?: number | null; kind?: 'text' | 'call' | 'meeting'; body: string; created_at: string;
  meeting_start?: string; meeting_minutes?: number; meeting_cancelled?: boolean };
export type SharedBoard = { id: string; name: string; items: Item[]; share_mode: 'read' | 'comment'; approved_at: string | null; shoot_date?: string | null; comments: Comment[] };

/** 12 janvier 2027, from 'YYYY-MM-DD'. */
export function shootLabel(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' });
}
