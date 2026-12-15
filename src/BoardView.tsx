import { useCallback, useEffect, useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import type { Board, Item, PhotoItem, Shape } from './types';
import { contentCount, isShape, shapesOf } from './types';
import Links from './Links';
import { imageUrl, deleteImage } from './store';
import { extractPalette } from './colors';
import { imageUrlFrom, photoFromBlob, photoFromUrl } from './photos';
import { online } from './store';
import SharePanel from './SharePanel';

const WORLD_W = 5000;
const WORLD_H = 4000;
const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2];
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
/** Phones: smaller toolbar, the board opens fitted to the screen. */
const isSmall = () => matchMedia('(max-width: 700px)').matches;

type Props = { board: Board; onChange: (b: Board) => void; onDelete: () => void; saved: boolean };

export default function BoardView({ board, onChange, onDelete, saved }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoomState] = useState(1);
  const zoomRef = useRef(1);
  const setZoom = (z: number) => { zoomRef.current = z; setZoomState(z); };
  // Two fingers on the canvas: an item being dragged stops following.
  const pinching = useRef(false);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  // Link mode: null = off; '' = waiting for the start element; an id = waiting for the end.
  const [linkFrom, setLinkFrom] = useState<string | null>(null);

  // Always work on the latest board, even inside pointer handlers.
  const boardRef = useRef(board);
  boardRef.current = board;
  const setItems = useCallback((fn: (items: Item[]) => Item[]) => {
    const b = boardRef.current;
    const next = { ...b, items: fn(b.items) };
    boardRef.current = next;
    onChange(next);
  }, [onChange]);
  const patch = useCallback((id: string, p: Partial<Shape>) =>
    setItems((items) => items.map((it) => (it.id === id ? ({ ...it, ...p } as Item) : it))), [setItems]);

  const topZ = () => Math.max(0, ...shapesOf(boardRef.current.items).map((i) => i.z)) + 1;

  /** Converts a screen point to board coordinates. */
  const toWorld = (cx: number, cy: number) => {
    const el = stage.current!;
    const r = el.getBoundingClientRect();
    const z = zoomRef.current;
    return { x: (cx - r.left + el.scrollLeft) / z, y: (cy - r.top + el.scrollTop) / z };
  };
  /** Moves a new box right until it overlaps nothing on the board. */
  const freeSpot = (x: number, y: number, w: number, h: number) => {
    const items = shapesOf(boardRef.current.items).filter((o) => o.type !== 'section');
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
      try { added.push(await photoFromBlob(f, { x: at.x + i * 30, y: at.y + i * 30 }, z++)); }
      catch (e) { alert('Import impossible : ' + (e as Error).message); }
    }
    setBusy(false);
    if (!added.length) return;
    setItems((items) => [...items, ...added]);
    setSelected(added[added.length - 1].id);
  };

  /** An image dragged from another tab, or an image address pasted. */
  const addFromUrl = async (url: string, at: { x: number; y: number }) => {
    setBusy(true);
    try {
      const it = await photoFromUrl(url, at, topZ());
      setItems((items) => [...items, it]);
      setSelected(it.id);
    } catch (e) {
      alert('Import impossible : ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const addNote = () => {
    const c = viewCenter();
    const at = freeSpot(c.x - 140, c.y - 70, 280, 140);
    const it: Item = { id: nanoid(10), type: 'note', text: '', ...at, w: 280, h: 140, z: topZ() };
    setItems((items) => [...items, it]);
    setSelected(it.id);
  };

  const addSection = () => {
    const c = viewCenter();
    const it: Item = { id: nanoid(10), type: 'section', title: 'Section', x: Math.round(c.x - 300), y: Math.round(c.y - 200), w: 600, h: 400, z: topZ() };
    setItems((items) => [...items, it]);
    setSelected(it.id);
  };

  const addPalette = (colors = ['#1C1C1E', '#5D6066', '#8E9094', '#C6C8CC', '#F2F3F5'], label = 'Palette', near?: Shape) => {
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
    if (!isShape(selectedItem)) return;
    addPalette(colors, 'Palette · Photo ' + String(n).padStart(2, '0'), selectedItem);
  };

  const removeItem = (id: string) => {
    const it = boardRef.current.items.find((i) => i.id === id);
    if (it?.type === 'photo') deleteImage(it.blobId);
    // An arrow goes with either of its ends.
    setItems((items) => items.filter((i) => i.id !== id && !(i.type === 'link' && (i.from === id || i.to === id))));
    setSelected(null);
  };

  // Keyboard: delete the selection, Escape to deselect.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable]')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); removeItem(selected); }
      if (e.key === 'Escape') { setSelected(null); setLinkFrom(null); }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  });

  // Paste images from the clipboard.
  useEffect(() => {
    const on = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea')) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      const c = viewCenter();
      if (files.length) { e.preventDefault(); addPhotos(files, { x: c.x - 180, y: c.y - 120 }); return; }
      const url = imageUrlFrom(e.clipboardData);
      if (url) { e.preventDefault(); addFromUrl(url, { x: c.x - 180, y: c.y - 120 }); }
    };
    addEventListener('paste', on);
    return () => removeEventListener('paste', on);
  });

  /** Starts a move or resize gesture on an item. */
  /**
   * With `lenient`, the item only starts moving once the pointer has travelled a few
   * pixels, so a plain click still reaches what is under it (e.g. a palette color).
   */
  const startGesture = (e: React.PointerEvent, it: Shape, mode: 'move' | 'resize', lenient = false) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (linkFrom !== null) { e.preventDefault(); pickForLink(it.id); return; }
    if (!lenient) e.preventDefault();
    setSelected(it.id);
    if (it.type !== 'section' && it.z < topZ() - 1) patch(it.id, { z: topZ() });
    const start = toWorld(e.clientX, e.clientY);
    const orig = { x: it.x, y: it.y, w: it.w, h: it.h };
    // A section carries along everything that sits fully inside it.
    const carried = mode === 'move' && it.type === 'section'
      ? shapesOf(boardRef.current.items).filter((o) => o.id !== it.id && o.type !== 'section'
          && o.x >= it.x && o.y >= it.y && o.x + o.w <= it.x + it.w && o.y + o.h <= it.y + it.h)
        .map((o) => ({ id: o.id, x: o.x, y: o.y }))
      : [];
    const ratio = it.w / it.h;
    let moved = !lenient;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId || pinching.current) return;
      const p = toWorld(ev.clientX, ev.clientY);
      const dx = p.x - start.x, dy = p.y - start.y;
      if (!moved) {
        if (Math.hypot(dx, dy) * zoomRef.current < 5) return;
        moved = true;
        (document.activeElement as HTMLElement | null)?.blur();
      }
      if (mode === 'move') {
        const moves = new Map<string, { x: number; y: number }>([[it.id, orig], ...carried.map((c) => [c.id, c] as [string, { x: number; y: number }])]);
        setItems((items) => items.map((o) => {
          const m = moves.get(o.id);
          return m && isShape(o) ? { ...o, x: Math.round(m.x + dx), y: Math.round(m.y + dy) } : o;
        }));
      }
      else {
        const w = Math.max(80, orig.w + dx);
        const h = it.type === 'photo' ? w / ratio : Math.max(it.type === 'palette' ? 110 : 60, orig.h + dy);
        patch(it.id, { w: Math.round(w), h: Math.round(h) });
      }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      if (lenient && moved) {
        // Swallow the click that follows a drag, so it doesn't open a color picker.
        const stop = (ev: MouseEvent) => { ev.preventDefault(); ev.stopPropagation(); };
        addEventListener('click', stop, { capture: true, once: true });
        setTimeout(() => removeEventListener('click', stop, { capture: true }), 0);
      }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };

  const pickForLink = (id: string) => {
    if (!linkFrom) { setLinkFrom(id); setSelected(id); return; }
    if (id !== linkFrom) {
      const exists = boardRef.current.items.some((i) => i.type === 'link' && i.from === linkFrom && i.to === id);
      if (!exists) {
        const link: Item = { id: nanoid(10), type: 'link', from: linkFrom, to: id };
        setItems((items) => [...items, link]);
        setSelected(link.id);
      }
    }
    setLinkFrom(null);
  };

  /** Sets the zoom so that board point `w` ends up at screen offset (sx, sy) inside the stage. */
  const zoomTo = (z: number, w: { x: number; y: number }, sx: number, sy: number) => {
    const el = stage.current!;
    z = clampZoom(z);
    setZoom(z);
    const place = () => { el.scrollLeft = w.x * z - sx; el.scrollTop = w.y * z - sy; };
    place();
    requestAnimationFrame(place); // again once the world has its new size
  };

  const changeZoom = (dir: 1 | -1) => {
    const el = stage.current!;
    const z0 = zoomRef.current;
    const z = dir > 0 ? ZOOMS.find((s) => s > z0 + 0.01) ?? MAX_ZOOM : [...ZOOMS].reverse().find((s) => s < z0 - 0.01) ?? MIN_ZOOM;
    zoomTo(z, viewCenter(), el.clientWidth / 2, el.clientHeight / 2);
  };

  /** Zooms so that everything on the board is in view. */
  const fit = () => {
    const el = stage.current;
    const shapes = shapesOf(boardRef.current.items);
    if (!el || !shapes.length) return;
    const pad = 24;
    const minX = Math.min(...shapes.map((i) => i.x)), minY = Math.min(...shapes.map((i) => i.y - (i.type === 'section' ? 24 : 0)));
    const maxX = Math.max(...shapes.map((i) => i.x + i.w)), maxY = Math.max(...shapes.map((i) => i.y + i.h));
    const z = clampZoom(Math.min(1, (el.clientWidth - pad * 2) / (maxX - minX), (el.clientHeight - pad * 2) / (maxY - minY)));
    zoomTo(z, { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, el.clientWidth / 2, el.clientHeight / 2);
  };
  // On a phone, open the board with everything in view.
  useEffect(() => { if (isSmall()) fit(); }, [board.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Touch: one finger on the empty canvas pans, two fingers pinch to zoom (anywhere).
  // Trackpad pinch (ctrl + wheel) zooms around the pointer.
  useEffect(() => {
    const el = stage.current!;
    const touches = new Map<number, { x: number; y: number }>();
    let pan: { x: number; y: number; sl: number; st: number } | null = null;
    let pinch: { d: number; z: number; w: { x: number; y: number } } | null = null;
    const mid = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const t = e.target as HTMLElement;
      if (touches.size === 1 && (t === el || t.classList.contains('world') || t.parentElement === el)) {
        pan = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop };
      }
      if (touches.size === 2) {
        const m = mid();
        pinching.current = true;
        pan = null;
        (document.activeElement as HTMLElement | null)?.blur();
        pinch = { d: Math.max(m.d, 1), z: zoomRef.current, w: toWorld(m.x, m.y) };
      }
    };
    const move = (e: PointerEvent) => {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size >= 2) {
        const m = mid();
        const r = el.getBoundingClientRect();
        zoomTo(pinch.z * m.d / pinch.d, pinch.w, m.x - r.left, m.y - r.top);
      } else if (pan) {
        el.scrollLeft = pan.sl - (e.clientX - pan.x);
        el.scrollTop = pan.st - (e.clientY - pan.y);
      }
    };
    const up = (e: PointerEvent) => {
      if (!touches.delete(e.pointerId)) return;
      if (touches.size < 2) pinch = null;
      if (touches.size === 0) { pan = null; pinching.current = false; }
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomTo(zoomRef.current * Math.exp(-e.deltaY / 100), toWorld(e.clientX, e.clientY), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('pointerdown', down, { capture: true });
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down, { capture: true });
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="board">
      <header className="bar label">
        <a href="#/">← Boards</a>
        <input className="name-input label" aria-label="Nom du board" value={board.name}
          onChange={(e) => onChange({ ...board, name: e.target.value })} />
        <span className="count">{contentCount(board.items)} éléments · {busy ? 'Import…' : saved ? 'Enregistré' : 'Enregistrement…'}</span>
        <span className="end gap">
          <button onClick={() => changeZoom(-1)} aria-label="Dézoomer">−</button>
          <span>{Math.round(zoom * 100)} %</span>
          <button onClick={() => changeZoom(1)} aria-label="Zoomer">+</button>
          <button onClick={fit} title="Tout voir">Ajuster</button>
          <button onClick={() => { if (confirm('Supprimer ce board et ses photos ?')) onDelete(); }}>Supprimer</button>
          <button onClick={() => setSharing(!sharing)} disabled={!online}
            title={online ? '' : 'Le partage demande la version en ligne'}>Partager</button>
        </span>
      </header>
      <div className={'toolbar' + (linkFrom !== null ? ' linking' : '')} role="toolbar" aria-label="Ajouter sur la toile">
        <button onClick={() => fileInput.current?.click()}>+ Photo</button>
        <button onClick={addNote}>+ Note</button>
        <button onClick={() => addPalette()}>+ Palette</button>
        <button onClick={addSection}>+ Section</button>
        <button onClick={() => setLinkFrom(linkFrom === null ? '' : null)} aria-pressed={linkFrom !== null}>
          {linkFrom === null ? '+ Lien' : linkFrom ? 'Choisir l’arrivée…' : 'Choisir le départ…'}
        </button>
        <button onClick={extract} disabled={selectedItem?.type !== 'photo'}
          title={selectedItem?.type === 'photo' ? '' : 'Sélectionner une photo d’abord'}>Extraire couleurs</button>
        <input ref={fileInput} type="file" accept="image/*" multiple hidden
          onChange={(e) => { const c = viewCenter(); addPhotos(Array.from(e.target.files ?? []), { x: c.x - 180, y: c.y - 120 }); e.target.value = ''; }} />
      </div>
      <div style={{ position: 'relative', flex: 1, display: 'flex', minHeight: 0 }}>
      {sharing && <SharePanel board={board} onChange={onChange} onClose={() => setSharing(false)} />}
      <div ref={stage} className="stage"
        onPointerDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('world')) { setSelected(null); setLinkFrom(null); } }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const p = toWorld(e.clientX, e.clientY);
          const files = Array.from(e.dataTransfer.files);
          if (files.length) { addPhotos(files, { x: p.x - 100, y: p.y - 100 }); return; }
          const url = imageUrlFrom(e.dataTransfer);
          if (url) addFromUrl(url, { x: p.x - 100, y: p.y - 100 });
        }}>
        <div style={{ width: WORLD_W * zoom, height: WORLD_H * zoom }}>
          <div className="world" style={{ width: WORLD_W, height: WORLD_H, transform: `scale(${zoom})` }}>
            {board.items.length === 0 && (
              <p className="body empty" style={{ left: Math.max(20, (stage.current?.clientWidth ?? 800) / 2 - 200) / zoom }}>
                {isSmall() ? 'Ajouter des photos avec « + Photo ».' : 'Glisser des photos ici depuis votre ordinateur ou un autre onglet, ou les coller avec Ctrl+V.'}
              </p>
            )}
            <Links items={board.items} width={WORLD_W} height={WORLD_H} selected={selected}
              onSelect={(id) => { setLinkFrom(null); setSelected(id); }} />
            {shapesOf(board.items).map((it) => (
              <div key={it.id} className={'item item-' + it.type + (it.id === selected ? ' sel' : '') + (it.id === linkFrom ? ' link-start' : '')}
                style={{ left: it.x, top: it.y, width: it.w, height: it.h, zIndex: it.type === 'section' ? 1 + it.z % 1000 : 2000 + it.z }}
                onPointerDown={it.type === 'photo' || it.type === 'section' ? (e) => startGesture(e, it, 'move')
                  : it.type === 'palette' ? (e) => startGesture(e, it, 'move', true)
                  : (e) => { if (linkFrom !== null) startGesture(e, it, 'move'); else setSelected(it.id); }}>
                {it.type === 'section' && (
                  <input className="section-title label" value={it.title} aria-label="Titre de la section"
                    size={Math.max(6, it.title.length)}
                    onPointerDown={(e) => { if (linkFrom === null) e.stopPropagation(); }}
                    onChange={(e) => patch(it.id, { title: e.target.value })} />
                )}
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
                {it.id === selected && linkFrom === null && (
                  <>
                    <span className="handle" onPointerDown={(e) => startGesture(e, it, 'resize')} aria-hidden="true" />
                    <button className="remove label" onPointerDown={(e) => e.stopPropagation()} onClick={() => removeItem(it.id)}>Retirer</button>
                  </>
                )}
              </div>
            ))}
            {selectedItem?.type === 'link' && (() => {
              const a = shapesOf(board.items).find((s) => s.id === selectedItem.from);
              const b = shapesOf(board.items).find((s) => s.id === selectedItem.to);
              if (!a || !b) return null;
              const x = (a.x + a.w / 2 + b.x + b.w / 2) / 2, y = (a.y + a.h / 2 + b.y + b.h / 2) / 2;
              return (
                <button className="remove label" style={{ left: x - 30, top: y - 30, right: 'auto', zIndex: 5000 }}
                  onPointerDown={(e) => e.stopPropagation()} onClick={() => removeItem(selectedItem.id)}>Retirer</button>
              );
            })()}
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
