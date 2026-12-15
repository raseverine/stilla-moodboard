export type Base = { id: string; x: number; y: number; w: number; h: number; z: number };
export type PhotoItem = Base & { type: 'photo'; blobId: string };
export type NoteItem = Base & { type: 'note'; text: string };
export type PaletteItem = Base & { type: 'palette'; label: string; colors: string[] };
export type Item = PhotoItem | NoteItem | PaletteItem;

export type Board = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  items: Item[];
  shareToken?: string | null;
  shareMode?: 'read' | 'comment';
  approvedAt?: string | null;
};

export type Comment = { id: number; author: string; from_owner: boolean; body: string; created_at: string };
export type SharedBoard = { id: string; name: string; items: Item[]; share_mode: 'read' | 'comment'; approved_at: string | null; comments: Comment[] };
