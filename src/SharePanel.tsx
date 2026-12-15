import { useEffect, useState } from 'react';
import type { Board, Comment } from './types';
import { newShareToken, ownerComments, ownerReply, shareUrl } from './store';

/** The photographer's side of sharing: the link, its mode, and the client's comments. */
export default function SharePanel({ board, onChange, onClose }: { board: Board; onChange: (b: Board) => void; onClose: () => void }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [reply, setReply] = useState('');
  const [copied, setCopied] = useState(false);
  const reload = () => ownerComments(board.id).then(setComments);
  useEffect(() => { reload(); }, [board.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const token = board.shareToken;
  const url = token ? shareUrl(token) : '';
  const mode = board.shareMode ?? 'comment';

  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reply.trim()) return;
    await ownerReply(board.id, reply.trim());
    setReply('');
    reload();
  };

  return (
    <aside className="share-panel" aria-label="Partager le board">
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h2>Partager</h2>
        <button className="label" onClick={onClose}>Fermer</button>
      </div>
      {!token ? (
        <>
          <p className="body">Créer un lien pour le client. Il ouvre le board sans créer de compte.</p>
          <button className="action" onClick={() => onChange({ ...board, shareToken: newShareToken() })}>Créer le lien →</button>
        </>
      ) : (
        <>
          <p className="body">Le client voit le board{mode === 'comment' ? ', peut commenter et approuver.' : ', sans pouvoir commenter.'}</p>
          <label htmlFor="share-link" className="label">Lien</label>
          <input id="share-link" className="field choice" readOnly value={url} onFocus={(e) => e.target.select()} />
          <div className="choices" style={{ marginTop: 14 }}>
            <button aria-pressed={mode === 'read'} onClick={() => onChange({ ...board, shareMode: 'read' })} className="choice">Lecture</button>
            <button aria-pressed={mode === 'comment'} onClick={() => onChange({ ...board, shareMode: 'comment' })} className="choice">Commenter</button>
          </div>
          <div style={{ borderTop: '1px solid var(--line)', marginTop: 6 }}>
            <button className="action" onClick={copy}>{copied ? 'Lien copié' : 'Copier le lien'}</button>
            <a className="action" href={url} target="_blank" rel="noreferrer">Voir comme le client →</a>
            <button className="action" onClick={() => onChange({ ...board, shareToken: null })}>Arrêter le partage</button>
          </div>
          <p className="label" style={{ marginTop: 22 }}>
            {board.approvedAt ? 'Approuvé par le client' : 'Pas encore approuvé'} · Commentaires {String(comments.length).padStart(2, '0')}
          </p>
          {comments.map((c) => (
            <div key={c.id} className="comment" style={{ gridTemplateColumns: '1fr', gap: 6 }}>
              <span className="label">{c.author}{c.from_owner ? ' · Studio' : ''}</span>
              <span className="body">{c.body}</span>
            </div>
          ))}
          <form onSubmit={send} className="comment-form">
            <div className="grow">
              <label htmlFor="reply" className="label">Répondre</label>
              <input id="reply" className="field choice" value={reply} onChange={(e) => setReply(e.target.value)} />
            </div>
            <button type="submit" className="choice" disabled={!reply.trim()}>Envoyer</button>
          </form>
        </>
      )}
    </aside>
  );
}
