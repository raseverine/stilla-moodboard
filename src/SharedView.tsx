import { useEffect, useRef, useState } from 'react';
import type { Item, SharedBoard } from './types';
import { contentCount, shapesOf } from './types';
import Links from './Links';
import { loadShared, sharedApprove, sharedComment, imageUrl } from './store';

/** What a client sees from a share link: the board, read-only, with comments and approval. */
export default function SharedView({ token }: { token: string }) {
  const [board, setBoard] = useState<SharedBoard | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [author, setAuthor] = useState(() => localStorage.getItem('stilla-author') ?? '');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = () => loadShared(token).then(setBoard).catch((e) => setError(e.message));
  useEffect(() => { reload(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  if (board === undefined) return <div className="page"><p className="label">{error ?? 'Chargement…'}</p></div>;
  if (!board) return <div className="page"><p className="body hint">Ce lien n’existe pas ou n’est plus partagé.</p></div>;

  const canComment = board.share_mode === 'comment';
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    try {
      localStorage.setItem('stilla-author', author);
      await sharedComment(token, author, draft);
      setDraft('');
      await reload();
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const approve = async () => {
    setBusy(true);
    try { await sharedApprove(token, !board.approved_at); await reload(); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const fmt = (s: string) => new Date(s).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });

  return (
    <div className="page">
      <header className="bar label">
        <span>Board partagé</span>
        <span>{board.name}</span>
        <span>{contentCount(board.items)} éléments</span>
        <span className="end">{board.approved_at ? 'Approuvé · ' + fmt(board.approved_at) : canComment ? 'En attente d’approbation' : 'Lecture seule'}</span>
      </header>
      <h1 className="title">{board.name}</h1>
      <StaticBoard items={board.items} />
      {error && <p className="label" role="alert">{error}</p>}
      <section className="client-grid">
        <div className="label">Commentaires · {String(board.comments.length).padStart(2, '0')}</div>
        <div className="span3">
          {board.comments.map((c) => (
            <div key={c.id} className="comment">
              <span className="label">{c.author}{c.from_owner ? ' · Studio' : ''}</span>
              <span className="body">{c.body}</span>
            </div>
          ))}
          {board.comments.length === 0 && <p className="body dim2">Aucun commentaire pour l’instant.</p>}
          {canComment && (
            <>
              <form onSubmit={send} className="comment-form">
                <div>
                  <label htmlFor="who" className="label">Votre nom</label>
                  <input id="who" className="field choice" value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={80} />
                </div>
                <div className="grow">
                  <label htmlFor="com" className="label">Votre commentaire</label>
                  <input id="com" className="field choice" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} />
                </div>
                <button type="submit" className="choice" disabled={busy || !draft.trim()}>Envoyer</button>
              </form>
              <button className="approve" onClick={approve} disabled={busy}>
                {board.approved_at ? 'Approuvé — annuler' : 'Approuver le board →'}
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

/** Lays the board's items out at a scale that fits the page width. */
function StaticBoard({ items }: { items: Item[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const shapes = shapesOf(items);
  if (!shapes.length) return <div ref={box} className="body dim2">Ce board est encore vide.</div>;
  const minX = Math.min(...shapes.map((i) => i.x)), minY = Math.min(...shapes.map((i) => i.y));
  const maxX = Math.max(...shapes.map((i) => i.x + i.w)), maxY = Math.max(...shapes.map((i) => i.y + i.h));
  const scale = Math.min(1, width / (maxX - minX));
  return (
    <div ref={box} className="static-board" style={{ height: (maxY - minY) * scale }}>
      <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0', position: 'relative' }}>
        {[...shapes].sort((a, b) => (a.type === 'section' ? 0 : 1) - (b.type === 'section' ? 0 : 1) || a.z - b.z).map((it) => (
          <div key={it.id} className={'item item-' + it.type}
            style={{ left: it.x - minX, top: it.y - minY, width: it.w, height: it.h, cursor: 'default' }}>
            {it.type === 'section' && <span className="section-title label">{it.title}</span>}
            {it.type === 'photo' && <StaticPhoto id={it.blobId} />}
            {it.type === 'note' && <><div className="label grip">Note</div><p className="body note-text">{it.text}</p></>}
            {it.type === 'palette' && (
              <>
                <div className="label grip">{it.label}</div>
                <div className="swatches">
                  {it.colors.map((c, i) => <span key={i} className="swatch"><span style={{ background: c }} /><span className="label">{c}</span></span>)}
                </div>
              </>
            )}
          </div>
        ))}
        <Links items={items} width={maxX - minX} height={maxY - minY} offset={{ x: minX, y: minY }} />
      </div>
    </div>
  );
}

function StaticPhoto({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { imageUrl(id).then(setUrl); }, [id]);
  return url ? <img src={url} alt="" /> : null;
}
