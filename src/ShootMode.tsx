import { useEffect, useRef, useState } from 'react';
import type { Board, TodoItem } from './types';
import { contentCount } from './types';
import PhotoImg from './PhotoImg';
import { StaticBoard, photosOf } from './SharedView';
import { TodoCard } from './Todo';

type View = 'photos' | 'board';

/**
 * Full-screen mode for use on set: the board's photos one at a time (or the whole board),
 * the to-do lists at hand to tick shots off, and a screen that stays on.
 */
export default function ShootMode({ board, onChange, onClose }: {
  board: Board; onChange: (b: Board) => void; onClose: () => void;
}) {
  const photos = photosOf(board.items);
  const todos = board.items.filter((i): i is TodoItem => i.type === 'todo');
  const [view, setView] = useState<View>(photos.length ? 'photos' : 'board');
  const [index, setIndex] = useState(0);
  const [list, setList] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem('stilla-shoot-dark') === '1');
  const [awake, setAwake] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const swipe = useRef<number | null>(null);

  const go = (d: number) => photos.length && setIndex((i) => (i + d + photos.length) % photos.length);

  // The button that opens the mode asks for full screen; here: keep the screen on.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const wake = async () => {
      try {
        lock = await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null;
        setAwake(!!lock);
      } catch { setAwake(false); }
    };
    wake();
    const onVis = () => { if (document.visibilityState === 'visible') wake(); };
    document.addEventListener('visibilitychange', onVis);
    // Leaving the browser's full screen (Esc) leaves the mode too.
    const onFs = () => { if (!document.fullscreenElement) onClose(); };
    document.addEventListener('fullscreenchange', onFs);
    document.body.style.overflow = 'hidden';
    (document.activeElement as HTMLElement | null)?.blur();
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('fullscreenchange', onFs);
      lock?.release().catch(() => {});
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      document.body.style.overflow = '';
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(1); }
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'l' || e.key === 'L') setList((v) => !v);
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  });

  const toggleDark = () => { localStorage.setItem('stilla-shoot-dark', dark ? '0' : '1'); setDark(!dark); };
  const patchTodo = (id: string, p: Partial<TodoItem>) =>
    onChange({ ...board, items: board.items.map((i) => (i.id === id ? ({ ...i, ...p } as TodoItem) : i)) });
  const done = todos.reduce((n, t) => n + t.tasks.filter((x) => x.done).length, 0);
  const total = todos.reduce((n, t) => n + t.tasks.length, 0);
  const photo = photos[index];

  // Largest box with the photo's shape that fits the stage.
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => {
    const on = () => setSize({ w: innerWidth, h: innerHeight });
    addEventListener('resize', on);
    return () => removeEventListener('resize', on);
  }, []);
  const strip = photos.length > 1 ? 76 : 0;
  const note = photo?.annotation?.trim() ?? '';
  const stageW = size.w - (list ? Math.min(360, size.w * 0.9) : 0);
  const narrow = stageW < 700;
  // With a note (wide screens): two equal halves, the note centred in the left one, the photo centred in the right one.
  const availW = (note && !narrow ? stageW * 0.66 - Math.min(stageW * 0.04, 64) : stageW) - 32;
  const availH = size.h - 56 - strip - (note && !narrow ? 72 : 32) - (note && narrow ? 120 : 0);
  const frame = photo ? (() => { const r = photo.w / photo.h; const w = Math.min(availW, availH * r); return { width: w, height: w / r }; })() : undefined;
  const [title, ...rest] = note.split('\n');
  const subtitle = rest.join('\n').trim();

  return (
    <div ref={root} className={'shoot' + (dark ? ' dark' : '')} role="dialog" aria-label="Mode plateau">
      <header className="shoot-bar label">
        <span className="shoot-name">{board.name || 'Sans titre'}</span>
        <span className="shoot-tabs">
          <button aria-pressed={view === 'photos'} disabled={!photos.length} onClick={() => setView('photos')}>Photos{photos.length ? ` · ${String(index + 1).padStart(2, '0')}/${String(photos.length).padStart(2, '0')}` : ''}</button>
          <button aria-pressed={view === 'board'} onClick={() => setView('board')}>Toile</button>
          {todos.length > 0 && <button aria-pressed={list} onClick={() => setList(!list)}>À faire · {done}/{total}</button>}
        </span>
        <span className="shoot-end">
          {awake && <span className="dim2" title="L’écran ne se mettra pas en veille">Écran allumé</span>}
          <button onClick={toggleDark}>{dark ? 'Clair' : 'Sombre'}</button>
          <button onClick={onClose}>Quitter</button>
        </span>
      </header>
      <div className="shoot-body">
        <main className="shoot-main">
          {view === 'photos' && photo && (
            <>
              <div className="shoot-stage"
                onPointerDown={(e) => { swipe.current = e.clientX; }}
                onPointerUp={(e) => {
                  const dx = swipe.current === null ? 0 : e.clientX - swipe.current;
                  swipe.current = null;
                  if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
                  else if (Math.abs(dx) < 6) go(e.clientX > (e.currentTarget.getBoundingClientRect().left + e.currentTarget.clientWidth / 2) ? 1 : -1);
                }}>
                {note ? (
                  <div className={'shoot-annotated' + (narrow ? ' narrow' : '')}>
                    <div className="shoot-note">
                      <div className="shoot-note-block">
                        <span className="shoot-note-title">{title}</span>
                        {subtitle && <span className="shoot-note-sub">{subtitle}</span>}
                      </div>
                    </div>
                    <div className="shoot-photo-half">
                      <span className="shoot-photo" style={frame}><PhotoImg key={photo.id} id={photo.blobId} crop={photo.crop} /></span>
                    </div>
                  </div>
                ) : (
                  <span className="shoot-photo" style={frame}><PhotoImg key={photo.id} id={photo.blobId} crop={photo.crop} /></span>
                )}
              </div>
              {photos.length > 1 && (
                <nav className="shoot-strip" aria-label="Photos">
                  {photos.map((p, i) => (
                    <button key={p.id} className={'shoot-thumb' + (i === index ? ' on' : '')} style={{ width: 56 * Math.min(2, p.w / p.h) }}
                      aria-label={'Photo ' + (i + 1)} onClick={() => setIndex(i)}>
                      <PhotoImg id={p.blobId} crop={p.crop} />
                    </button>
                  ))}
                </nav>
              )}
            </>
          )}
          {view === 'board' && (
            <div className="shoot-board">
              {contentCount(board.items) ? <StaticBoard items={board.items} onOpen={(id) => { setIndex(photos.findIndex((p) => p.id === id)); setView('photos'); }} />
                : <p className="body dim2">Ce board est vide.</p>}
            </div>
          )}
        </main>
        {list && (
          <aside className="shoot-list" aria-label="À faire">
            {todos.map((t) => (
              <section key={t.id} className="item-todo shoot-todo">
                <TodoCard item={t} onChange={(p) => patchTodo(t.id, p)} grip={() => {}} />
              </section>
            ))}
          </aside>
        )}
      </div>
    </div>
  );
}
