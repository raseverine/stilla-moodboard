import { useEffect, useRef, useState } from 'react';
import type { Board, Comment, Member } from './types';
import { inviteMember, newShareToken, ownerComments, ownerReply, removeMember, shareUrl } from './store';

/**
 * Sharing a board: collaborators who edit it with you, the client link, and one discussion
 * that you, your collaborators and the client all see.
 */
export default function SharePanel({ board, onChange, onClose }: { board: Board; onChange: (b: Board) => void; onClose: () => void }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [reply, setReply] = useState('');
  const [copied, setCopied] = useState(false);
  const [to, setTo] = useState('');
  const [invite, setInvite] = useState('');
  const [members, setMembers] = useState<Member[]>(board.members ?? []);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const owner = board.role !== 'editor';
  const reload = () => ownerComments(board.id).then(setComments).catch(() => {});
  useEffect(() => {
    reload();
    // The discussion is live: new messages show up without reopening the panel.
    const t = window.setInterval(() => { if (!document.hidden) reload(); }, 4000);
    return () => clearInterval(t);
  }, [board.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setMembers(board.members ?? []); }, [board.members]);
  const chat = useRef<HTMLDivElement>(null);
  useEffect(() => { chat.current?.scrollTo(0, chat.current.scrollHeight); }, [comments.length]);

  const doInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const list = await inviteMember(board.id, invite.trim());
      setMembers(list);
      onChange({ ...board, members: list });
      setInvite('');
    } catch (error) { setErr((error as Error).message); }
    setBusy(false);
  };
  const doRemove = async (email: string) => {
    if (!confirm(`Retirer ${email} de ce board ?`)) return;
    try {
      const list = await removeMember(board.id, email);
      setMembers(list);
      onChange({ ...board, members: list });
    } catch (error) { setErr((error as Error).message); }
  };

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
    setBusy(true);
    try {
      await ownerReply(board.id, reply.trim());
      setReply('');
      await reload();
    } catch (error) { setErr((error as Error).message); }
    setBusy(false);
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

  const collaborate = (
    <section className="share-section">
      <p className="label share-head">Collaborer</p>
      {owner ? (
        <>
          <p className="body">Inviter quelqu’un à modifier ce board avec vous. Il reçoit un courriel et le retrouve dans sa liste.</p>
          <form onSubmit={doInvite} className="comment-form share-mail">
            <div className="grow">
              <label htmlFor="invite" className="label">Courriel</label>
              <input id="invite" type="email" autoComplete="email" placeholder="assistant@exemple.com"
                className="field choice share-to" value={invite} onChange={(e) => setInvite(e.target.value)} />
            </div>
            <button type="submit" className="choice" disabled={busy || !/\S+@\S+\.\S+/.test(invite)}>Inviter →</button>
          </form>
        </>
      ) : (
        <p className="body">Board de {board.ownerName ?? 'quelqu’un d’autre'}, partagé avec vous pour le modifier.</p>
      )}
      {members.map((m) => (
        <div key={m.email} className="member">
          <span className="body">{m.name ?? m.email}</span>
          <span className="label dim2">{m.state === 'active' ? (m.name ? m.email : 'Actif') : 'Invitation envoyée'}</span>
          {owner && <button className="label" onClick={() => doRemove(m.email)}>Retirer</button>}
        </div>
      ))}
    </section>
  );

  const discussion = (
    <section className="share-section">
      <p className="label share-head">
        Discussion · {String(comments.length).padStart(2, '0')}
        {token && <> · {board.approvedAt ? 'Approuvé par le client' : 'Pas encore approuvé'}</>}
      </p>
      <p className="label dim2">Vue par vous, vos collaborateurs{token && mode === 'comment' ? ' et le client (lien)' : ''}.</p>
      <div className="chat" ref={chat}>
        {comments.map((c) => (
          <div key={c.id} className={'chat-msg' + (c.from_owner ? ' studio' : '')}>
            <span className="label">{c.author}{c.from_owner ? '' : ' · Client'} · {new Date(c.created_at).toLocaleString('fr-CA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            <span className="body">{c.body}</span>
          </div>
        ))}
        {comments.length === 0 && <p className="body dim2">Aucun message pour l’instant.</p>}
      </div>
      <form onSubmit={send} className="comment-form">
        <div className="grow">
          <label htmlFor="reply" className="label">Message</label>
          <input id="reply" className="field choice" value={reply} maxLength={2000} onChange={(e) => setReply(e.target.value)} />
        </div>
        <button type="submit" className="choice" disabled={busy || !reply.trim()}>Envoyer</button>
      </form>
    </section>
  );

  const clientLink = !token ? (
    <section className="share-section">
      <p className="label share-head">Lien client</p>
      <p className="body">Créer un lien pour le client. Il ouvre le board sans créer de compte.</p>
      <button className="action" onClick={() => onChange({ ...board, shareToken: newShareToken() })}>Créer le lien →</button>
      {mailForm}
    </section>
  ) : (
    <section className="share-section">
      <p className="label share-head">Lien client</p>
      <p className="body">Le client voit le board{mode === 'comment' ? ', écrit dans la discussion et approuve.' : ', sans pouvoir écrire.'}</p>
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
    </section>
  );

  return (
    <aside className="share-panel" aria-label="Partager le board">
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h2>Partager</h2>
        <button className="label" onClick={onClose}>Fermer</button>
      </div>
      {err && <p className="label login-err" role="alert">{err}</p>}
      {collaborate}
      {owner && clientLink}
      {discussion}
    </aside>
  );
}
