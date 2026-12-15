import { useCallback, useEffect, useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import type { Board, Item, PhotoItem } from './types';
import { imageSize, imageUrl, putImage, deleteImage } from './store';
import { extractPalette } from './colors';
import { online } from './store';
import SharePanel from './SharePanel';

const WORLD_W = 5000;
const WORLD_H = 4000;
const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2];

type Props = { board: Board; onChange: (b: Board) => void; onDelete: () => void; saved: boolean };

export default function BoardView({ board, onChange, onDelete, saved }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);

  // Always work on the latest board, even inside pointer handlers.
  const boardRef = useRef(board);
  boardRef.current = board;
  const setItems = useCallback((fn: (items: Item[]) => Item[]) => {
    const b = boardRef.current;
    const next = { ...b, items: fn(b.items) };
    boardRef.current = next;
    onChange(next);
  }, [onChange]);
  const patch = useCallback((id: string, p: Partial<Item>) =>
    setItems((items) => items.map((it) => (it.id === id ? ({ ...it, ...p } as Item) : it))), [setItems]);

  const topZ = () => Math.max(0, ...boardRef.current.items.map((i) => i.z)) + 1;

  /** Converts a screen point to board coordinates. */
  const toWorld = (cx: number, cy: number) => {
    const el = stage.current!;
    const r = el.getBoundingClientRect();
    return { x: (cx - r.left + el.scrollLeft) / zoom, y: (cy - r.top + el.scrollTop) / zoom };
  };
  /** Moves a new box right until it overlaps nothing on the board. */
  const freeSpot = (x: number, y: number, w: number, h: number) => {
    const items = boardRef.current.items;
    for (let i = 0; i < 60; i++) {
      const hit = items.some((o) => x < o.x + o.w + 20 && x + w + 20 > o.x && y < o.y + o.h + 20 && y + h + 20 > o.y);
      if (!hit) break;
      x += 40;
    }
    return { x: Math.round(x), y: Math.round(y) };
  };
  const viewCenter = () => {
    const el = stage.current!;
    const r = el.getBoundingClientRect();
    return toWorld(r.left + r.width / 2, r.top + r.height / 2);
  };

  const addPhotos = async (files: File[], at: { x: number; y: number }) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    setBusy(true);
    const added: Item[] = [];
    let z = topZ();
    for (const [i, f] of imgs.entries()) {
      const { w, h } = await imageSize(f);
      let blobId: string;
      try { blobId = await putImage(f); } catch (e) { alert('Import impossible : ' + (e as Error).message); continue; }
      const scale = Math.min(1, 360 / Math.max(w, h));
      added.push({ id: nanoid(10), type: 'photo', blobId, x: at.x + i * 30, y: at.y + i * 30, w: Math.round(w * scale), h: Math.round(h * scale), z: z++ });
    }
    setBusy(false);
    if (!added.length) return;
    setItems((items) => [...items, ...added]);
    setSelected(added[added.length - 1].id);
  };

  const addNote = () => {
    const c = viewCenter();
    const at = freeSpot(c.x - 140, c.y - 70, 280, 140);
    const it: Item = { id: nanoid(10), type: 'note', text: '', ...at, w: 280, h: 140, z: topZ() };
    setItems((items) => [...items, it]);
    setSelected(it.id);
  };

  const addPalette = (colors = ['#1C1C1E', '#5D6066', '#8E9094', '#C6C8CC', '#F2F3F5'], label = 'Palette', near?: Item) => {
    const w = Math.max(240, colors.length * 64);
    const c = near ? { x: near.x, y: near.y + near.h + 20 } : viewCenter();
    const at = freeSpot(near ? c.x : c.x - w / 2, near ? c.y : c.y - 60, w, 120);
    const it: Item = { id: nanoid(10), type: 'palette', label, colors, ...at, w, h: 120, z: topZ() };
    setItems((items) => [...items, it]);
    setSelected(it.id);
  };

  const selectedItem = board.items.find((i) => i.id === selected);

  const extract = async () => {
    if (selectedItem?.type !== 'photo') return;
    const url = await imageUrl(selectedItem.blobId);
    if (!url) return;
    let colors: string[];
    try {
      setBusy(true);
      colors = await extractPalette(url, 5);
    } catch (e) {
      alert('Extraction impossible : ' + (e as Error).message);
      return;
    } finally {
      setBusy(false);
    }
    if (!colors.length) return;
    const n = board.items.filter((i) => i.type === 'photo').indexOf(selectedItem) + 1;
    addPalette(colors, 'Palette · Photo ' + String(n).padStart(2, '0'), selectedItem);
  };

  const removeItem = (id: string) => {
    const it = boardRef.current.items.find((i) => i.id === id);
    if (it?.type === 'photo') deleteImage(it.blobId);
    setItems((items) => items.filter((i) => i.id !== id));
    setSelected(null);
  };

  // Keyboard: delete the selection, Escape to deselect.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable]')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); removeItem(selected); }
      if (e.key === 'Escape') setSelected(null);
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  });

  // Paste images from the clipboard.
  useEffect(() => {
    const on = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) { e.preventDefault(); const c = viewCenter(); addPhotos(files, { x: c.x - 180, y: c.y - 120 }); }
    };
    addEventListener('paste', on);
    return () => removeEventListener('paste', on);
  });

  /** Starts a move or resize gesture on an item. */
  /**
   * With `lenient`, the item only starts moving once the pointer has travelled a few
   * pixels, so a plain click still reaches what is under it (e.g. a palette color).
   */
  const startGesture = (e: React.PointerEvent, it: Item, mode: 'move' | 'resize', lenient = false) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (!lenient) e.preventDefault();
    setSelected(it.id);
    if (it.z < topZ() - 1) patch(it.id, { z: topZ() });
    const start = toWorld(e.clientX, e.clientY);
    const orig = { x: it.x, y: it.y, w: it.w, h: it.h };
    const ratio = it.w / it.h;
    let moved = !lenient;
    const move = (ev: PointerEvent) => {
      const p = toWorld(ev.clientX, ev.clientY);
      const dx = p.x - start.x, dy = p.y - start.y;
      if (!moved) {
        if (Math.hypot(dx, dy) * zoom < 5) return;
        moved = true;
        (document.activeElement as HTMLElement | null)?.blur();
      }
      if (mode === 'move') patch(it.id, { x: Math.round(orig.x + dx), y: Math.round(orig.y + dy) });
      else {
        const w = Math.max(80, orig.w + dx);
        const h = it.type === 'photo' ? w / ratio : Math.max(60, orig.h + dy);
        patch(it.id, { w: Math.round(w), h: Math.round(h) });
      }
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      if (lenient && moved) {
        // Swallow the click that follows a drag, so it doesn't open a color picker.
        const stop = (ev: MouseEvent) => { ev.preventDefault(); ev.stopPropagation(); };
        addEventListener('click', stop, { capture: true, once: true });
        setTimeout(() => removeEventListener('click', stop, { capture: true }), 0);
      }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };

  const changeZoom = (dir: 1 | -1) => {
    const el = stage.current!;
    const c = viewCenter();
    const i = Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom) + dir));
    const z = ZOOMS[i];
    setZoom(z);
    requestAnimationFrame(() => {
      el.scrollLeft = c.x * z - el.clientWidth / 2;
      el.scrollTop = c.y * z - el.clientHeight / 2;
    });
  };

  return (
    <div className="board">
      <header className="bar label">
        <a href="#/">← Boards</a>
        <input className="name-input label" aria-label="Nom du board" value={board.name}
          onChange={(e) => onChange({ ...board, name: e.target.value })} />
        <span>{board.items.length} éléments · {busy ? 'Import…' : saved ? 'Enregistré' : 'Enregistrement…'}</span>
        <span className="end gap">
          <button onClick={() => changeZoom(-1)} aria-label="Dézoomer">−</button>
          <span>{Math.round(zoom * 100)} %</span>
          <button onClick={() => changeZoom(1)} aria-label="Zoomer">+</button>
          <button onClick={() => { if (confirm('Supprimer ce board et ses photos ?')) onDelete(); }}>Supprimer</button>
          <button onClick={() => setSharing(!sharing)} disabled={!online}
            title={online ? '' : 'Le partage demande la version en ligne'}>Partager</button>
        </span>
      </header>
      <div className="toolbar" role="toolbar" aria-label="Ajouter sur la toile">
        <button onClick={() => fileInput.current?.click()}>+ Photo</button>
        <button onClick={addNote}>+ Note</button>
        <button onClick={() => addPalette()}>+ Palette</button>
        <button onClick={extract} disabled={selectedItem?.type !== 'photo'}
          title={selectedItem?.type === 'photo' ? '' : 'Sélectionner une photo d’abord'}>Extraire couleurs</button>
        <input ref={fileInput} type="file" accept="image/*" multiple hidden
          onChange={(e) => { const c = viewCenter(); addPhotos(Array.from(e.target.files ?? []), { x: c.x - 180, y: c.y - 120 }); e.target.value = ''; }} />
      </div>
      <div style={{ position: 'relative', flex: 1, display: 'flex', minHeight: 0 }}>
      {sharing && <SharePanel board={board} onChange={onChange} onClose={() => setSharing(false)} />}
      <div ref={stage} className="stage"
        onPointerDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('world')) setSelected(null); }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const p = toWorld(e.clientX, e.clientY); addPhotos(Array.from(e.dataTransfer.files), { x: p.x - 100, y: p.y - 100 }); }}>
        <div style={{ width: WORLD_W * zoom, height: WORLD_H * zoom }}>
          <div className="world" style={{ width: WORLD_W, height: WORLD_H, transform: `scale(${zoom})` }}>
            {board.items.length === 0 && (
              <p className="body empty" style={{ left: (stage.current?.clientWidth ?? 800) / 2 / zoom - 200 }}>
                Glisser des photos ici depuis votre ordinateur, ou les coller avec Ctrl+V.
              </p>
            )}
            {board.items.map((it) => (
              <div key={it.id} className={'item item-' + it.type + (it.id === selected ? ' sel' : '')}
                style={{ left: it.x, top: it.y, width: it.w, height: it.type === 'photo' ? it.h : undefined, minHeight: it.type === 'photo' ? undefined : it.h, zIndex: it.z }}
                onPointerDown={it.type === 'photo' ? (e) => startGesture(e, it, 'move')
                  : it.type === 'palette' ? (e) => startGesture(e, it, 'move', true)
                  : () => setSelected(it.id)}>
                {it.type === 'photo' && <Photo item={it} />}
                {it.type === 'note' && (
                  <>
                    <div className="grip label" onPointerDown={(e) => startGesture(e, it, 'move')}>Note</div>
                    <textarea className="body" value={it.text} placeholder="Écrire une note…" aria-label="Texte de la note"
                      onChange={(e) => patch(it.id, { text: e.target.value })} />
                  </>
                )}
                {it.type === 'palette' && (
                  <>
                    <div className="grip label row" onPointerDown={(e) => startGesture(e, it, 'move')}>
                      <input className="label" value={it.label} aria-label="Nom de la palette" size={Math.max(4, it.label.length)}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => patch(it.id, { label: e.target.value })} />
                      <span className="gap" onPointerDown={(e) => e.stopPropagation()}>
                        <button onClick={() => patch(it.id, { colors: [...it.colors, '#8E9094'] })} aria-label="Ajouter une couleur">+</button>
                        <button onClick={() => it.colors.length > 1 && patch(it.id, { colors: it.colors.slice(0, -1) })} aria-label="Retirer une couleur">−</button>
                      </span>
                    </div>
                    <div className="swatches">
                      {it.colors.map((c, i) => (
                        <label key={i} className="swatch">
                          <span style={{ background: c }} />
                          <span className="label">{c.toUpperCase()}</span>
                          <input type="color" value={c} aria-label={'Couleur ' + (i + 1)}
                            onChange={(e) => patch(it.id, { colors: it.colors.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)) })} />
                        </label>
                      ))}
                    </div>
                  </>
                )}
                {it.id === selected && (
                  <>
                    <span className="handle" onPointerDown={(e) => startGesture(e, it, 'resize')} aria-hidden="true" />
                    <button className="remove label" onPointerDown={(e) => e.stopPropagation()} onClick={() => removeItem(it.id)}>Retirer</button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

function Photo({ item }: { item: PhotoItem }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { imageUrl(item.blobId).then(setUrl); }, [item.blobId]);
  return url ? <img src={url} alt="" draggable={false} /> : <span className="label ph">Photo</span>;
}
