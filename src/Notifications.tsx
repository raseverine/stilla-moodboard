import { useCallback, useEffect, useRef, useState } from 'react';
import type { Board } from './types';
import { acceptInvitation, declineInvitation, dismissAnswers, loadInbox, online } from './store';
import type { Inbox } from './store';

const EMPTY: Inbox = { invitations: [], answers: [] };

/**
 * Collaboration requests in the app itself, so nobody has to wait for an email:
 * requests waiting for your answer, and the answers to the requests you sent.
 * Checked every 30 seconds while the app is open, and as soon as you come back to the tab.
 */
export function useInbox(onJoined: (b: Board) => void) {
  const [inbox, setInbox] = useState<Inbox>(EMPTY);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  const joined = useRef(onJoined);
  useEffect(() => { joined.current = onJoined; });

  const refresh = useCallback(() => {
    if (!online) return;
    loadInbox().then(setInbox).catch(() => { /* offline for a moment: next time */ });
  }, []);

  useEffect(() => {
    if (!online) return;
    refresh();
    const tick = window.setInterval(() => { if (!document.hidden) refresh(); }, 30000);
    const back = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', back);
    addEventListener('focus', back);
    return () => { clearInterval(tick); document.removeEventListener('visibilitychange', back); removeEventListener('focus', back); };
  }, [refresh]);

  // « (2) Stilla » in the browser tab while something waits.
  const count = inbox.invitations.length + inbox.answers.length;
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = count ? `(${count}) ${base}` : base;
  }, [count]);

  const act = async (id: number, fn: () => Promise<void>) => {
    setBusy(id); setError('');
    try { await fn(); } catch (e) { setError((e as Error).message); }
    setBusy(null);
    refresh();
  };

  return {
    inbox, busy, error, count, refresh,
    accept: (id: number) => act(id, async () => {
      const board = await acceptInvitation(id);
      setInbox((x) => ({ ...x, invitations: x.invitations.filter((i) => i.id !== id) }));
      joined.current(board);
    }),
    decline: (id: number) => act(id, async () => {
      await declineInvitation(id);
      setInbox((x) => ({ ...x, invitations: x.invitations.filter((i) => i.id !== id) }));
    }),
    dismiss: (ids: number[]) => act(ids[0] ?? 0, async () => {
      setInbox((x) => ({ ...x, answers: x.answers.filter((a) => !ids.includes(a.id)) }));
      await dismissAnswers(ids);
    }),
  };
}

export type InboxState = ReturnType<typeof useInbox>;

const ago = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return new Date(iso).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });
};

/** The notifications on the boards list. */
export function InboxPanel({ state }: { state: InboxState }) {
  const { inbox, busy, error, count } = state;
  if (!count) return null;
  return (
    <section className="inbox" aria-label="Notifications" aria-live="polite">
      <p className="label row">
        <span className="accent">Notifications · {String(count).padStart(2, '0')}</span>
        {inbox.answers.length > 1 && (
          <button className="label" onClick={() => state.dismiss(inbox.answers.map((a) => a.id))}>Tout marquer comme vu</button>
        )}
      </p>
      {inbox.invitations.map((i) => (
        <div key={'i' + i.id} className="inbox-row">
          <span className="body">
            <b>{i.from}</b> vous invite à collaborer sur « {i.board_name} »
            <span className="label dim2 inbox-meta">Demande de collaboration · {i.item_count} éléments · {ago(i.created_at)}</span>
          </span>
          <span className="inbox-actions">
            <button className="choice accent" disabled={busy === i.id} onClick={() => state.accept(i.id)}>Accepter →</button>
            <button className="label" disabled={busy === i.id} onClick={() => state.decline(i.id)}>Refuser</button>
          </span>
        </div>
      ))}
      {inbox.answers.map((a) => (
        <div key={'a' + a.id} className="inbox-row">
          <span className="body">
            <b>{a.who}</b> a {a.accepted ? 'accepté' : 'refusé'} votre invitation sur « {a.board_name} »
            <span className="label dim2 inbox-meta">{a.accepted ? 'Collabore maintenant sur ce board' : 'Vous pouvez l’inviter de nouveau depuis Partager'} · {ago(a.answered_at)}</span>
          </span>
          <span className="inbox-actions">
            {a.accepted && <a className="label" href={'#/b/' + a.board_id} onClick={() => state.dismiss([a.id])}>Ouvrir →</a>}
            <button className="label" onClick={() => state.dismiss([a.id])}>Vu</button>
          </span>
        </div>
      ))}
      {error && <p className="label inbox-error" role="alert">{error}</p>}
    </section>
  );
}

/** Inside a board: a small notice for a new request, so it is seen without going back to the list. */
export function InboxNotice({ state }: { state: InboxState }) {
  const [later, setLater] = useState<number[]>([]);
  const waiting = state.inbox.invitations.filter((i) => !later.includes(i.id));
  const first = waiting[0];
  if (!first) return null;
  return (
    <div className="inbox-notice" role="status">
      <span className="label accent">Demande de collaboration{waiting.length > 1 ? ` · 1 sur ${waiting.length}` : ''}</span>
      <span className="body"><b>{first.from}</b> vous invite sur « {first.board_name} »</span>
      <span className="inbox-actions">
        <button className="label accent" disabled={state.busy === first.id} onClick={() => state.accept(first.id)}>Accepter →</button>
        <button className="label" disabled={state.busy === first.id} onClick={() => state.decline(first.id)}>Refuser</button>
        <button className="label dim2" onClick={() => setLater([...later, first.id])}>Plus tard</button>
      </span>
      {state.error && <span className="label inbox-error">{state.error}</span>}
    </div>
  );
}
