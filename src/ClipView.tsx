import { useEffect, useState } from 'react';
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
  const [clip, setClip] = useState<Clip | null>(() => {
    const src = new URLSearchParams(location.hash.split('?')[1] ?? '').get('src');
    return src ? { src } : null;
  });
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
      location.hash = '#/b/' + board.id;
    } catch (e) {
      setError('Ajout impossible : ' + (e as Error).message);
      setBusy(false);
    }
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
            <nav aria-label="Choisir le board" className="clip-boards">
              <button className="action" disabled={busy}
                onClick={() => addTo(onCreate(clip.title?.slice(0, 60) || 'Nouveau board'))}>+ Nouveau board</button>
              {boards.map((b) => (
                <button key={b.id} className="action" disabled={busy} onClick={() => addTo(b)}>{b.name}</button>
              ))}
            </nav>
            {busy && <p className="label">Ajout…</p>}
          </div>
        </div>
      )}
    </div>
  );
}
