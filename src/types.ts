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
};
