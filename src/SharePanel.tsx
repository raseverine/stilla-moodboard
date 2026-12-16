import { useEffect, useState } from 'react';
import type { Board, Comment } from './types';
import { newShareToken, ownerComments, ownerReply, shareUrl } from './store';

/** The photographer's side of sharing: the link, its mode, and the client's comments. */
export default function SharePanel({ board, onChange, onClose }: { board: Board; onChange: (b: Board) => void; onClose: () => void }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [reply, setReply] = useState('');
  const [copied, setCopied] = useState(false);
  const [to, setTo] = useState('');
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
  // Opens the photographer's own mail app with the message ready; nothing is sent from the server.
  const mailTo = (e: React.FormEvent) => {
    e.preventDefault();
    let tok = token;
    if (!tok) { tok = newShareToken(); onChange({ ...board, shareToken: tok }); }
    const link = shareUrl(tok);
    const name = board.name || 'Mood board';
    const subject = `${name} · mood board`;
    const body = `Bonjour,\n\nVoici le mood board « ${name} » :\n${link}\n\n`
      + (mode === 'comment' ? 'Vous pouvez l\u2019ouvrir sans créer de compte, commenter les images et l\u2019approuver.\n\n' : 'Vous pouvez l\u2019ouvrir sans créer de compte.\n\n')
      + 'Au plaisir,';
    location.href = `mailto:${to.split(/[\s,;]+/).filter(Boolean).join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reply.trim()) return;
    await ownerReply(board.id, reply.trim());
    setReply('');
    reload();
  };

  const mailForm = (
          <form onSubmit={mailTo} className="comment-form share-mail">
            <div className="grow">
              <label htmlFor="share-to" className="label">Envoyer à · courriel</label>
              <input id="share-to" type="text" inputMode="email" autoComplete="email" placeholder="client@exemple.com"
                className="field choice share-to" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
            <button type="submit" className="choice" disabled={!/\S+@\S+\.\S+/.test(to)}>Envoyer →</button>
          </form>
  );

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
          {mailForm}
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
          {mailForm}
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
