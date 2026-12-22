import { useCallback, useEffect, useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import type { Board, Item, Shape } from './types';
import { contentCount, isShape, shapesOf, shootLabel } from './types';
import Links from './Links';
import { imageUrl, deleteImage } from './store';
import { extractPalette } from './colors';
import { imageUrlFrom, photoFromBlob, photoFromUrl } from './photos';
import PhotoImg from './PhotoImg';
import CropTool, { applyCrop, cropForRatio, fullBox } from './CropTool';
import type { Crop } from './types';
import { todoHeight } from './types';
import { TodoCard } from './Todo';
import { GRID, align, distribute, snapMove, snapResize, unionBox } from './layout';
import type { AlignMode, Box, Guide } from './layout';
import { online } from './store';
import SharePanel from './SharePanel';
import ChatWindow, { useMessages, useUnread } from './ChatWindow';
import { me } from './odoo';
import { boardCall, boardMeeting, cancelBoardMeeting, ownerComments, ownerReply } from './store';
import { nextMeeting } from './MeetingPicker';
import type { Comment } from './types';
import ToolRail, { glyphs } from './ToolRail';
import ShootMode from './ShootMode';
import type { Placeable } from './ToolRail';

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
  // Selected items. Most tools work on a single one (`selected`); alignment needs several.
  const [sel, setSel] = useState<string[]>([]);
  const selected = sel.length === 1 ? sel[0] : null;
  const setSelected = (id: string | null) => setSel(id ? [id] : []);
  const toggleSel = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  // Magnetic grid, remembered on this device.
  const [grid, setGridState] = useState(() => localStorage.getItem('stilla-grid') === '1');
  const gridRef = useRef(grid);
  const setGrid = (g: boolean) => { gridRef.current = g; setGridState(g); localStorage.setItem('stilla-grid', g ? '1' : '0'); };
  const [guides, setGuides] = useState<Guide[]>([]);
  // On touch screens (no Shift key): each tap adds to or removes from the selection.
  const [multi, setMulti] = useState(false);
  const [marquee, setMarquee] = useState<Box | null>(null);
  // Crop in progress: the kept part, the chosen format (null = free) and its orientation.
  const [cropping, setCropping] = useState<{ id: string; rect: Crop; ratio: number | null; preset: string | null; portrait: boolean } | null>(null);
  const beginCrop = (it: Shape) => {
    if (it.type !== 'photo') return;
    setCropping({ id: it.id, rect: it.crop ?? { x: 0, y: 0, w: 1, h: 1 }, ratio: null, preset: null, portrait: it.h > it.w });
  };
  const [zoom, setZoomState] = useState(1);
  const zoomRef = useRef(1);
  const setZoom = (z: number) => { zoomRef.current = z; setZoomState(z); };
  // Two fingers on the canvas: an item being dragged stops following.
  const pinching = useRef(false);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [chat, setChat] = useState<'open' | 'min' | 'closed'>('closed');
  const chatOn = online;
  const { msgs, reload: reloadChat } = useMessages(board.id, () => (chatOn ? ownerComments(board.id) : Promise.resolve([])));
  const meeting = nextMeeting(msgs);
  const isMine = (c: Comment) => c.from_owner && (c.author_id ? c.author_id === me?.id : board.role !== 'editor');
  const unread = useUnread(board.id, msgs, chat === 'open', isMine);
  const [shooting, setShooting] = useState(false);
  // Photo whose internal note is being written.
  const [annotating, setAnnotating] = useState<string | null>(null);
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

  // `at`: where it was dropped from the tool rail (its center); otherwise the middle of the view.
  const addNote = (drop?: { x: number; y: number }) => {
    const c = drop ?? viewCenter();
    const at = drop ? { x: Math.round(c.x - 140), y: Math.round(c.y - 70) } : freeSpot(c.x - 140, c.y - 70, 280, 140);
    const it: Item = { id: nanoid(10), type: 'note', text: '', ...at, w: 280, h: 140, z: topZ() };
    setItems((items) => [...items, it]);
    setSelected(it.id);
  };

  const addTodo = (drop?: { x: number; y: number }) => {
    const c = drop ?? viewCenter();
    const h = todoHeight(1);
    const at = drop ? { x: Math.round(c.x - 140), y: Math.round(c.y - h / 2) } : freeSpot(c.x - 140, c.y - h / 2, 280, h);
    const it: Item = { id: nanoid(10), type: 'todo', title: 'À faire', tasks: [{ id: nanoid(8), text: '', done: false }], ...at, w: 280, h, z: topZ() };
    setItems((items) => [...items, it]);
    setSelected(it.id);
    // Ready to type the first task.
    setTimeout(() => (document.querySelector(`[data-id="${it.id}"] .task input`) as HTMLInputElement | null)?.focus(), 50);
  };

  const addSection = (drop?: { x: number; y: number }) => {
    // With something selected, the section frames the selection.
    if (!drop && selShapes().length) { sectionFromSelection(); return; }
    const c = drop ?? viewCenter();
    const it: Item = { id: nanoid(10), type: 'section', title: 'Section', x: Math.round(c.x - 300), y: Math.round(c.y - 200), w: 600, h: 400, z: topZ() };
    setItems((items) => [...items, it]);
    setSelected(it.id);
  };

  /** A section framing the selected items, title ready to type. */
  const sectionFromSelection = () => {
    const shapes = selShapes();
    if (!shapes.length) return;
    const pad = 32;
    const u = unionBox(shapes);
    const it: Item = { id: nanoid(10), type: 'section', title: 'Section',
      x: Math.round(u.x - pad), y: Math.round(u.y - pad), w: Math.round(u.w + 2 * pad), h: Math.round(u.h + 2 * pad),
      z: Math.max(0, Math.min(...shapes.map((o) => o.z)) - 1) };
    setItems((items) => [...items, it]);
    setSelected(it.id);
    setTimeout(() => {
      const input = document.querySelector(`[data-id="${it.id}"] .section-title`) as HTMLInputElement | null;
      input?.focus(); input?.select();
    }, 50);
  };

  const addPalette = (colors = ['#1C1C1E', '#5D6066', '#8E9094', '#C6C8CC', '#F2F3F5'], label = 'Palette', near?: Shape, drop?: { x: number; y: number }) => {
    const w = Math.max(240, colors.length * 64);
    const c = near ? { x: near.x, y: near.y + near.h + 20 } : drop ?? viewCenter();
    const at = drop ? { x: Math.round(c.x - w / 2), y: Math.round(c.y - 60) } : freeSpot(near ? c.x : c.x - w / 2, near ? c.y : c.y - 60, w, 120);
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

  const removeItems = (ids: string[]) => {
    const gone = new Set(ids);
    boardRef.current.items.forEach((it) => { if (gone.has(it.id) && it.type === 'photo') deleteImage(it.blobId); });
    // An arrow goes with either of its ends.
    setItems((items) => items.filter((i) => !gone.has(i.id) && !(i.type === 'link' && (gone.has(i.from) || gone.has(i.to)))));
    setSel([]);
  };
  const removeItem = (id: string) => removeItems([id]);

  /** Everything that sits fully inside a section moves with it. */
  const carriedBy = (s: Shape, skip: Set<string>) => s.type !== 'section' ? [] : shapesOf(boardRef.current.items)
    .filter((o) => !skip.has(o.id) && o.type !== 'section' && o.x >= s.x && o.y >= s.y && o.x + o.w <= s.x + s.w && o.y + o.h <= s.y + s.h);

  /** Moves shapes to new positions, taking along what their sections contain. */
  const moveTo = (pos: Map<string, { x: number; y: number }>) => {
    const deltas = new Map<string, { dx: number; dy: number }>();
    const ids = new Set(pos.keys());
    for (const s of shapesOf(boardRef.current.items)) {
      const p = pos.get(s.id);
      if (!p) continue;
      const d = { dx: p.x - s.x, dy: p.y - s.y };
      deltas.set(s.id, d);
      carriedBy(s, ids).forEach((o) => { if (!deltas.has(o.id)) deltas.set(o.id, d); });
    }
    setItems((items) => items.map((o) => {
      const d = deltas.get(o.id);
      return d && isShape(o) ? { ...o, x: Math.round(o.x + d.dx), y: Math.round(o.y + d.dy) } : o;
    }));
  };
  const selShapes = () => shapesOf(boardRef.current.items).filter((s) => sel.includes(s.id));
  const doAlign = (mode: AlignMode) => moveTo(align(selShapes(), mode));
  const doDistribute = (axis: 'x' | 'y') => moveTo(distribute(selShapes(), axis));

  // Crop
  const startCrop = () => {
    if (selectedItem?.type !== 'photo') return;
    beginCrop(selectedItem);
  };
  const cropItem = cropping ? board.items.find((i) => i.id === cropping.id) : undefined;
  const finishCrop = (apply: boolean) => {
    if (apply && cropping && cropItem?.type === 'photo') patch(cropItem.id, applyCrop(cropItem, cropping.rect));
    setCropping(null);
  };

  // Keyboard: delete the selection, Escape to deselect.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable]')) return;
      if (shooting) return; // the shooting mode has its own keys
      if (cropping) {
        if (e.key === 'Enter') { e.preventDefault(); finishCrop(true); }
        if (e.key === 'Escape') finishCrop(false);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) { e.preventDefault(); removeItems(sel); }
      if (e.key === 'Escape') { setSel([]); setLinkFrom(null); }
      // Arrows nudge the selection by 1 (or by a grid step with Shift).
      const step = e.shiftKey ? (gridRef.current ? GRID : 10) : 1;
      const dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (dir && sel.length) {
        e.preventDefault();
        moveTo(new Map(selShapes().map((s) => [s.id, { x: s.x + dir[0], y: s.y + dir[1] }])));
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'a') { e.preventDefault(); setSel(shapesOf(boardRef.current.items).map((s) => s.id)); }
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
    if (e.button !== 0 || cropping) return;
    e.stopPropagation();
    if (linkFrom !== null) { e.preventDefault(); pickForLink(it.id); return; }
    // Shift (or Cmd) + click adds to or removes from the selection.
    if (mode === 'move' && (e.shiftKey || e.metaKey || multi)) { e.preventDefault(); toggleSel(it.id); return; }
    if (!lenient) e.preventDefault();
    const all = shapesOf(boardRef.current.items);
    // Dragging one of several selected items moves them all.
    const group = mode === 'move' && sel.length > 1 && sel.includes(it.id) ? all.filter((o) => sel.includes(o.id)) : [it];
    if (group.length === 1) setSelected(it.id);
    if (it.type !== 'section' && it.z < topZ() - 1) patch(it.id, { z: topZ() });
    const start = toWorld(e.clientX, e.clientY);
    const orig = { x: it.x, y: it.y, w: it.w, h: it.h };
    const ids = new Set(group.map((g) => g.id));
    const moving = [...group, ...group.flatMap((g) => carriedBy(g, ids))];
    const origins = new Map(moving.map((o) => [o.id, { x: o.x, y: o.y }]));
    const movingIds = new Set(origins.keys());
    // What the moved items can stick to: everything else (sections only by their edges).
    const others = all.filter((o) => !movingIds.has(o.id));
    const box0 = unionBox(group);
    const ratio = it.w / it.h;
    let moved = !lenient;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId || pinching.current) return;
      const p = toWorld(ev.clientX, ev.clientY);
      let dx = p.x - start.x, dy = p.y - start.y;
      if (!moved) {
        if (Math.hypot(dx, dy) * zoomRef.current < 5) return;
        moved = true;
        (document.activeElement as HTMLElement | null)?.blur();
      }
      const magnet = !ev.altKey; // Alt (Option) turns snapping off for this move
      const threshold = 6 / zoomRef.current;
      if (mode === 'move') {
        if (magnet) {
          const snap = snapMove({ ...box0, x: box0.x + dx, y: box0.y + dy }, others, threshold, gridRef.current);
          dx += snap.dx; dy += snap.dy;
          setGuides(snap.guides);
        } else setGuides([]);
        setItems((items) => items.map((o) => {
          const m = origins.get(o.id);
          return m && isShape(o) ? { ...o, x: Math.round(m.x + dx), y: Math.round(m.y + dy) } : o;
        }));
      }
      else {
        let w = Math.max(80, orig.w + dx);
        let h = it.type === 'photo' ? w / ratio : it.type === 'todo' ? orig.h : Math.max(it.type === 'palette' ? 110 : 60, orig.h + dy);
        if (magnet) {
          const snap = snapResize({ x: orig.x, y: orig.y, w, h }, others, threshold, gridRef.current, it.type === 'photo' ? ratio : undefined);
          if (snap.w >= 80) { w = snap.w; h = snap.h; setGuides(snap.guides); }
        } else setGuides([]);
        patch(it.id, { w: Math.round(w), h: Math.round(h) });
      }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      setGuides([]);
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

  /** Mouse drag on the empty canvas draws a selection frame. */
  const startMarquee = (e: React.PointerEvent) => {
    const add = e.shiftKey || e.metaKey;
    const base = add ? sel : [];
    const a = toWorld(e.clientX, e.clientY);
    let box: Box | null = null;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const b = toWorld(ev.clientX, ev.clientY);
      if (!box && Math.hypot(b.x - a.x, b.y - a.y) * zoomRef.current < 4) return;
      box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
      setMarquee(box);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      setMarquee(null);
      if (!box) { if (!add) setSel([]); return; }
      const m = box;
      // Touching an item selects it; a section only when the frame holds all of it.
      const hit = shapesOf(boardRef.current.items).filter((o) => o.type === 'section'
        ? o.x >= m.x && o.y >= m.y && o.x + o.w <= m.x + m.w && o.y + o.h <= m.y + m.h
        : o.x < m.x + m.w && o.x + o.w > m.x && o.y < m.y + m.h && o.y + o.h > m.y);
      setSel([...new Set([...base, ...hit.map((o) => o.id)])]);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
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
      {shooting && <ShootMode board={board} onChange={onChange} onClose={() => setShooting(false)} />}
      <header className="board-head">
        <div className="bar label">
          <a href="#/">← Boards</a>
          <span className="count">{contentCount(board.items)} éléments · {busy ? 'Import…' : saved ? 'Enregistré' : 'Enregistrement…'}</span>
          <span className="gap board-zoom">
            <button onClick={() => changeZoom(-1)} aria-label="Dézoomer">−</button>
            <span className="zoom-pct">{Math.round(zoom * 100)}{'\u00a0'}%</span>
            <button onClick={() => changeZoom(1)} aria-label="Zoomer">+</button>
            <button onClick={fit} title="Tout voir">Ajuster</button>
          </span>
          <span className="end gap board-actions">
            {board.role === 'editor'
              ? <button onClick={() => { if (confirm(`Quitter ce board ? ${board.ownerName ?? 'Son propriétaire'} pourra vous réinviter.`)) onDelete(); }}>Quitter</button>
              : <button onClick={() => { if (confirm('Supprimer ce board et ses photos ?')) onDelete(); }}>Supprimer</button>}
            <button onClick={() => { document.documentElement.requestFullscreen?.().catch(() => {}); setShooting(true); }} title="Plein écran pour le shooting">Plateau</button>
            <button onClick={() => setSharing(!sharing)} disabled={!online}
              title={online ? '' : 'Le partage demande la version en ligne'}>Partager</button>
          </span>
        </div>
        <BoardName value={board.name} onChange={(name) => onChange({ ...board, name })} />
        <div className="board-dates">
          <ShootDate value={board.shootDate ?? null} onChange={(shootDate) => onChange({ ...board, shootDate })} />
          {meeting && <button className="shoot-date label" onClick={() => setChat('open')} title="Voir dans la discussion">Rencontre {meetLabel(meeting.meeting_start!)}</button>}
        </div>
      </header>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden
        onChange={(e) => { const c = viewCenter(); addPhotos(Array.from(e.target.files ?? []), { x: c.x - 180, y: c.y - 120 }); e.target.value = ''; }} />
      {cropping && cropItem?.type === 'photo' ? (
        <div className="selbar label" role="toolbar" aria-label="Recadrer">
          <span className="dim2">Recadrer</span>
          {(() => {
            const F = fullBox(cropItem);
            const natural = F.w / F.h;
            // Formats are given landscape; Portrait turns them (5:4 → 4:5…). Original keeps the photo's own shape.
            const presets: [string, number | null][] = [['Libre', null], ['Original', natural], ['1:1', 1], ['5:4', 5 / 4], ['3:2', 3 / 2], ['16:9', 16 / 9]];
            const shown = (label: string) => cropping.portrait && /^\d+:\d+$/.test(label) ? label.split(':').reverse().join(':') : label;
            const ratioOf = (label: string | null, portrait: boolean) => {
              const base = presets.find(([l]) => l === label)?.[1] ?? null;
              if (base === null || label === 'Original' || label === '1:1') return base;
              return portrait ? 1 / base : base;
            };
            const choose = (label: string) => {
              const r = ratioOf(label === 'Libre' ? null : label, cropping.portrait);
              setCropping({ ...cropping, preset: label === 'Libre' ? null : label, ratio: r, rect: cropForRatio(cropItem, cropping.rect, r) });
            };
            const orient = (portrait: boolean) => {
              if (portrait === cropping.portrait) return;
              // Free format: turn the current frame; a format: use its other orientation.
              const current = (cropping.rect.w * F.w) / (cropping.rect.h * F.h);
              const r = cropping.preset ? ratioOf(cropping.preset, portrait) : 1 / current;
              const rect = cropForRatio(cropItem, cropping.rect, r);
              setCropping({ ...cropping, portrait, ratio: cropping.preset ? r : null, rect });
            };
            return (
              <>
                <button aria-pressed={!cropping.portrait} onClick={() => orient(false)}>Paysage</button>
                <button aria-pressed={cropping.portrait} onClick={() => orient(true)}>Portrait</button>
                <span className="dim2">Format</span>
                {presets.map(([label]) => (
                  <button key={label} aria-pressed={(cropping.preset ?? 'Libre') === label} onClick={() => choose(label)}>{shown(label)}</button>
                ))}
              </>
            );
          })()}
          <button onClick={() => setCropping({ ...cropping, rect: { x: 0, y: 0, w: 1, h: 1 }, ratio: null, preset: null })}>Tout</button>
          <span className="selbar-end">
            <button onClick={() => finishCrop(false)}>Annuler</button>
            <button onClick={() => finishCrop(true)}><u>Valider</u></button>
          </span>
        </div>
      ) : linkFrom !== null ? (
        <div className="selbar label" role="status">
          <span>{linkFrom ? 'Flèche : choisir l’élément d’arrivée' : 'Flèche : choisir l’élément de départ'}</span>
          <span className="selbar-end"><button onClick={() => setLinkFrom(null)}>Annuler</button></span>
        </div>
      ) : selectedItem?.type === 'photo' ? (
        <div className="selbar label" role="toolbar" aria-label="Photo">
          <span className="dim2">Photo</span>
          <button onClick={startCrop} title="Ou double-clic sur la photo">Recadrer</button>
          <button onClick={extract} disabled={busy}>Extraire les couleurs</button>
          <button aria-pressed={annotating === selectedItem.id} onClick={() => setAnnotating(annotating === selectedItem.id ? null : selectedItem.id)}
            title="Note pour le studio, affichée en mode Plateau, jamais montrée au client">Note interne</button>
          <button onClick={sectionFromSelection}>Créer une section</button>
          <span className="selbar-end"><button onClick={() => removeItem(selectedItem.id)}>Retirer</button></span>
        </div>
      ) : sel.length > 1 ? (
        <div className="selbar label" role="toolbar" aria-label="Aligner la sélection">
          <span className="dim2">{sel.length} sélectionnés</span>
          <span className="dim2">Aligner</span>
          <button onClick={() => doAlign('left')}>Gauche</button>
          <button onClick={() => doAlign('center')}>Centre</button>
          <button onClick={() => doAlign('right')}>Droite</button>
          <button onClick={() => doAlign('top')}>Haut</button>
          <button onClick={() => doAlign('middle')}>Milieu</button>
          <button onClick={() => doAlign('bottom')}>Bas</button>
          <span className="dim2">Répartir</span>
          <button onClick={() => doDistribute('x')} disabled={sel.length < 3} title={sel.length < 3 ? 'Sélectionner au moins 3 éléments' : ''}>Horizontalement</button>
          <button onClick={() => doDistribute('y')} disabled={sel.length < 3} title={sel.length < 3 ? 'Sélectionner au moins 3 éléments' : ''}>Verticalement</button>
          <span className="dim2">Grouper</span>
          <button onClick={sectionFromSelection}>Créer une section</button>
          <span className="selbar-end"><button onClick={() => removeItems(sel)}>Retirer</button></span>
        </div>
      ) : (
        // Keeps the bar's height when nothing is selected, so the canvas never jumps.
        <div className="selbar label selbar-idle" aria-hidden="true" />
      )}
      <div className={'board-body' + (linkFrom !== null ? ' linking' : '')}>
      <ToolRail
        tools={[
          { id: 'note', label: 'Note', glyph: glyphs.note, onClick: () => addNote(), place: 'note' },
          { id: 'todo', label: 'À faire', glyph: glyphs.todo, onClick: () => addTodo(), place: 'todo' },
          { id: 'arrow', label: 'Flèche', glyph: glyphs.arrow, pressed: linkFrom !== null,
            onClick: () => setLinkFrom(linkFrom === null ? '' : null), title: 'Relier deux éléments' },
          { id: 'palette', label: 'Palette', glyph: glyphs.palette, onClick: () => addPalette(), place: 'palette' },
          { id: 'section', label: 'Section', glyph: glyphs.section, onClick: () => addSection(), place: 'section' },
          { id: 'image', label: 'Image', glyph: glyphs.image, onClick: () => fileInput.current?.click(), title: 'Ajouter des photos (ou les glisser sur la toile)' },
        ]}
        bottom={[
          { id: 'multi', label: 'Plusieurs', glyph: glyphs.multi, pressed: multi, className: 'touch-only',
            onClick: () => { setMulti(!multi); if (multi) setSel([]); }, title: 'Sélection multiple' },
          ...(chatOn ? [{ id: 'chat', label: 'Discussion', glyph: glyphs.chat, pressed: chat !== 'closed', badge: unread,
            onClick: () => setChat(chat === 'open' ? 'closed' : 'open'),
            title: 'Discuter du board avec vos collaborateurs et le client' }] : []),
          { id: 'grid', label: 'Grille', glyph: glyphs.grid, pressed: grid, onClick: () => setGrid(!grid),
            title: 'Les éléments s’accrochent à la grille. Alt pendant le déplacement : pas d’aimant.' },
        ]}
        onPlace={(kind: Placeable, cx: number, cy: number) => {
          const r = stage.current!.getBoundingClientRect();
          if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return false;
          const at = toWorld(cx, cy);
          if (kind === 'note') addNote(at);
          if (kind === 'todo') addTodo(at);
          if (kind === 'palette') addPalette(undefined, undefined, undefined, at);
          if (kind === 'section') addSection(at);
          return true;
        }} />
      <div className="stage-wrap">
      {sharing && <SharePanel board={board} onChange={onChange} onClose={() => setSharing(false)}
        onChat={() => { setSharing(false); setChat('open'); }} />}
      {chatOn && <ChatWindow open={chat} onOpen={setChat} onClose={() => setChat('closed')}
        title={board.name || 'Sans titre'}
        subtitle={participants(board)}
        msgs={msgs} reload={reloadChat} isMine={isMine}
        send={(body) => ownerReply(board.id, body)}
        call={(announce) => boardCall(board.id, announce)}
        plan={(start, minutes, note) => boardMeeting(board.id, start, minutes, note)}
        cancelMeeting={(id) => cancelBoardMeeting(board.id, id)} />}
      <div ref={stage} className="stage"
        onPointerDown={(e) => {
          const t = e.target as HTMLElement;
          if (!(t === e.currentTarget || t.classList.contains('world'))) return;
          if (cropping) { finishCrop(true); return; }
          setAnnotating(null);
          setLinkFrom(null);
          if (e.pointerType === 'mouse' && e.button === 0 && linkFrom === null) startMarquee(e);
          else setSel([]);
        }}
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
          <div className={'world' + (grid ? ' grid' : '')} style={{ width: WORLD_W, height: WORLD_H, transform: `scale(${zoom})` }}>
            {board.items.length === 0 && (
              <p className="body empty" style={{ left: Math.max(20, (stage.current?.clientWidth ?? 800) / 2 - 200) / zoom }}>
                {isSmall() ? 'Ajouter des photos avec l’outil « Image ».' : 'Glisser des photos ici depuis votre ordinateur ou un autre onglet, ou les coller avec Ctrl+V.'}
              </p>
            )}
            <Links items={board.items} width={WORLD_W} height={WORLD_H} selected={selected}
              onSelect={(id) => { setLinkFrom(null); setSelected(id); }} />
            {shapesOf(board.items).map((it) => (
              <div key={it.id} data-id={it.id} className={'item item-' + it.type + (sel.includes(it.id) ? ' sel' : '') + (it.id === linkFrom ? ' link-start' : '')}
                style={{ left: it.x, top: it.y, width: it.w, height: it.h, zIndex: it.type === 'section' ? 1 + it.z % 1000 : 2000 + it.z,
                  visibility: cropping?.id === it.id ? 'hidden' : undefined }}
                onDoubleClick={it.type === 'photo' ? () => beginCrop(it) : undefined}
                onPointerDown={it.type === 'photo' || it.type === 'section' ? (e) => startGesture(e, it, 'move')
                  : it.type === 'palette' ? (e) => startGesture(e, it, 'move', true)
                  : (e) => { if (linkFrom !== null || e.shiftKey || e.metaKey || multi) startGesture(e, it, 'move'); else setSelected(it.id); }}>
                {it.type === 'section' && (
                  <input className="section-title label" value={it.title} aria-label="Titre de la section"
                    size={Math.max(6, it.title.length)}
                    onPointerDown={(e) => { if (linkFrom === null) e.stopPropagation(); }}
                    onChange={(e) => patch(it.id, { title: e.target.value })} />
                )}
                {it.type === 'photo' && <PhotoImg id={it.blobId} crop={it.crop} fallback={<span className="label ph">Photo</span>} />}
                {it.type === 'photo' && it.annotation?.trim() && annotating !== it.id && (
                  <button className="annot-tag label" onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => { setSelected(it.id); setAnnotating(it.id); }} title={it.annotation}>Note</button>
                )}
                {it.type === 'todo' && <TodoCard item={it} onChange={(p) => patch(it.id, p)} grip={(e) => startGesture(e, it, 'move')} />}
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
                {it.id === selected && linkFrom === null && !cropping && (
                  <>
                    <span className="handle" onPointerDown={(e) => startGesture(e, it, 'resize')} aria-hidden="true" />
                    <button className="remove label" onPointerDown={(e) => e.stopPropagation()} onClick={() => removeItem(it.id)}>Retirer</button>
                  </>
                )}
              </div>
            ))}
            {(() => {
              const a = annotating ? board.items.find((i) => i.id === annotating) : undefined;
              if (a?.type !== 'photo' || cropping) return null;
              return (
                <div className="annot-editor" style={{ left: a.x + a.w + 16, top: a.y, zIndex: 7000 }}
                  onPointerDown={(e) => e.stopPropagation()}>
                  <div className="label row"><span>Note interne</span><button className="label" onClick={() => setAnnotating(null)}>Fermer</button></div>
                  <textarea className="body" autoFocus value={a.annotation ?? ''} rows={5}
                    placeholder={'Titre\nSous-titre, réglages, consignes…'}
                    onChange={(e) => patch(a.id, { annotation: e.target.value } as Partial<Shape>)}
                    onKeyDown={(e) => { if (e.key === 'Escape') setAnnotating(null); }} />
                  <p className="label dim2">Visible en mode Plateau. Jamais montrée au client. La 1re ligne sert de titre.</p>
                </div>
              );
            })()}
            {guides.map((g, i) => (
              <span key={i} className="guide" style={{ left: g.x1, top: g.y1, width: Math.max(g.x2 - g.x1, 1 / zoom), height: Math.max(g.y2 - g.y1, 1 / zoom) }} />
            ))}
            {marquee && <span className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h, borderWidth: 1 / zoom }} />}
            {cropping && cropItem?.type === 'photo' && (
              <CropTool item={cropItem} rect={cropping.rect} ratio={cropping.ratio} zoom={zoom}
                onChange={(rect) => setCropping((c) => c && { ...c, rect })} />
            )}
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
    </div>
  );
}

/** « Vous, Léa et le client » : who reads this board's discussion. */
function participants(b: Board) {
  const people = [b.role === 'editor' ? (b.ownerName ?? 'Studio') : 'Vous',
    ...(b.members ?? []).map((m) => m.name ?? m.email.split('@')[0])];
  if (b.role === 'editor') people.unshift('Vous');
  const who = [...new Set(people)];
  if (b.shareToken && b.shareMode === 'comment') who.push('le client');
  return who.length > 1 ? who.slice(0, -1).join(', ') + ' et ' + who[who.length - 1] : 'Discussion du board';
}

/** The board's name as the page title, editable in place. Long names wrap: the hidden copy (::after) sets the height. */
function BoardName({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <h1 className="title accent board-name" data-value={value || 'Sans titre'}>
      <textarea rows={1} aria-label="Nom du board" value={value} placeholder="Sans titre" spellCheck={false}
        onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); } }} />
    </h1>
  );
}

/** « Shooting le 12 janv. 2027 »: click to pick the day, empty to remove it. */
function ShootDate({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <input type="date" className="shoot-date label" aria-label="Date du shooting" autoFocus defaultValue={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') setEditing(false); }} />
    );
  }
  return (
    <button className="shoot-date label" onClick={() => setEditing(true)} title="Date du shooting">
      {value ? 'Shooting le ' + shootLabel(value) : '+ Date du shooting'}
    </button>
  );
}


/** « le 8 janv. à 14 h 00 » */
function meetLabel(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' }) + ', ' + d.getHours() + ' h ' + String(d.getMinutes()).padStart(2, '0');
}
