import { useEffect, useRef, useState } from 'react';
import type { Board, Item } from './types';
import { shapesOf } from './types';
import { photoFromBlob, photoFromUrl } from './photos';

/** What the browser extension sends: the image bytes it fetched, and where they came from. */
type Clip = { dataUrl?: string; src: string; page?: string; title?: string };

/**
 * "Add to…" page, opened by the Stilla browser extension (or by #/clip?src=<image url>).
 * The person picks a board and the image is placed on it.
 */
export default function ClipView({ boards, onAdd, onCreate }: {
  boards: Board[];
  onAdd: (board: Board, item: Item) => void;
  onCreate: (name: string) => Board;
}) {
  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  // ?board=<id> adds straight to that board, ?board=new asks only for a name.
  const target = params.get('board');
  const [clip, setClip] = useState<Clip | null>(() => {
    const src = params.get('src');
    return src ? { src } : null;
  });
  const [naming, setNaming] = useState(target === 'new');
  const [name, setName] = useState('');
  const started = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The extension's helper script answers this with the image it clipped.
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== location.origin) return;
      const d = e.data as { type?: string } & Clip;
      if (d?.type === 'stilla-clip' && typeof d.src === 'string') setClip({ dataUrl: d.dataUrl, src: d.src, page: d.page, title: d.title });
    };
    addEventListener('message', on);
    window.postMessage({ type: 'stilla-clip-ready' }, location.origin);
    return () => removeEventListener('message', on);
  }, []);

  const addTo = async (board: Board) => {
    if (!clip) return;
    setBusy(true);
    setError(null);
    try {
      // Place it to the right of what is already on the board.
      const shapes = shapesOf(board.items);
      const at = shapes.length
        ? { x: Math.max(...shapes.map((s) => s.x + s.w)) + 40, y: Math.min(...shapes.map((s) => s.y)) }
        : { x: 200, y: 200 };
      const z = Math.max(0, ...shapes.map((s) => s.z)) + 1;
      const item = clip.dataUrl
        ? await photoFromBlob(await (await fetch(clip.dataUrl)).blob(), at, z)
        : await photoFromUrl(clip.src, at, z);
      onAdd(board, item);
      window.postMessage({ type: 'stilla-clip-done', board: board.name }, location.origin);
      location.hash = '#/b/' + board.id;
    } catch (e) {
      const msg = 'Ajout impossible : ' + (e as Error).message;
      window.postMessage({ type: 'stilla-clip-error', error: msg }, location.origin);
      setError(msg);
      setBusy(false);
    }
  };

  // Board chosen in the extension's menu: add as soon as the image is here.
  useEffect(() => {
    if (!clip || !target || target === 'new' || started.current) return;
    const board = boards.find((b) => b.id === target);
    started.current = true;
    if (board) addTo(board);
    else window.postMessage({ type: 'stilla-clip-error', error: 'Board introuvable' }, location.origin);
  }, [clip]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (clip?.title && !name) setName(clip.title.slice(0, 60)); }, [clip]); // eslint-disable-line react-hooks/exhaustive-deps

  const createAndAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    addTo(onCreate(name.trim() || 'Nouveau board'));
  };

  return (
    <div className="page">
      <header className="bar label">
        <a href="#/">← Boards</a>
        <span>Ajouter une image</span>
        <span>{clip?.page ? new URL(clip.page).hostname : ''}</span>
        <span />
      </header>
      <h1 className="title">Ajouter à…</h1>
      {!clip && <p className="body hint">En attente de l’image… Utilisez le clic droit « Ajouter à Stilla » sur une image.</p>}
      {clip && (
        <div className="clip">
          <img src={clip.dataUrl ?? clip.src} alt="Image à ajouter" className="clip-preview" />
          <div>
            {error && <p className="label" role="alert">{error}</p>}
            {naming ? (
              <form className="clip-new" onSubmit={createAndAdd}>
                <label className="label" htmlFor="clip-name">Nom du nouveau board</label>
                <input id="clip-name" className="body" autoFocus value={name} disabled={busy}
                  onChange={(e) => setName(e.target.value)} placeholder="Nouveau board" />
                <button className="action" disabled={busy}>Créer et ajouter</button>
              </form>
            ) : (
            <nav aria-label="Choisir le board" className="clip-boards">
              <button className="action" disabled={busy} onClick={() => setNaming(true)}>+ Nouveau board</button>
              {boards.map((b) => (
                <button key={b.id} className="action" disabled={busy} onClick={() => addTo(b)}>{b.name}</button>
              ))}
            </nav>
            )}
            {busy && <p className="label">Ajout…</p>}
          </div>
        </div>
      )}
    </div>
  );
}
