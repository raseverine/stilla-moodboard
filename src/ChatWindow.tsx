import { useEffect, useRef, useState } from 'react';
import type { Comment } from './types';
import MeetingPicker, { downloadIcs, whenLabel } from './MeetingPicker';

/**
 * Floating discussion window, bottom right: the board's conversation between the studio,
 * its collaborators and the client. Works for both sides; `load` and `send` say which.
 */
export default function ChatWindow({ title, subtitle, isMine, msgs, reload, send, call, plan, cancelMeeting, open, onOpen, onClose, askName }: {
  title: string;
  subtitle: string;
  /** True for messages written from this side (shown on the right). */
  isMine: (c: Comment) => boolean;
  msgs: Comment[];
  reload: () => Promise<void>;
  send: (body: string, author: string) => Promise<void>;
  /** Returns the address of the board's video room; `announce` posts « a lancé un appel » in the discussion. */
  call?: (announce: boolean, author: string) => Promise<string>;
  /** Plans a meeting (start, length in minutes, subject); posted in the discussion. */
  plan?: (start: Date, minutes: number, note: string, author: string) => Promise<void>;
  /** Studio side only: cancels a planned meeting. */
  cancelMeeting?: (id: number) => Promise<void>;
  open: 'open' | 'min' | 'closed';
  onOpen: (state: 'open' | 'min' | 'closed') => void;
  onClose: () => void;
  /** The client has no account: ask their name once. */
  askName?: boolean;
}) {
  const [draft, setDraft] = useState('');
  const [author, setAuthor] = useState(() => localStorage.getItem('stilla-author') ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  /** Address of the video room shown inside the window, while a call is on. */
  const [room, setRoom] = useState('');
  const [big, setBig] = useState(false);
  const [picking, setPicking] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { list.current?.scrollTo(0, list.current.scrollHeight); }, [msgs.length, open]);
  useEffect(() => { if (open === 'open') input.current?.focus(); }, [open]);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body) return;
    if (askName && !author.trim()) { setErr('Indiquer votre nom.'); return; }
    // The field empties at once, so the next message can be typed while this one goes out.
    setDraft(''); setErr(''); setBusy(true);
    try {
      if (askName) localStorage.setItem('stilla-author', author.trim());
      await send(body, author.trim());
      await reload();
    } catch (error) {
      setDraft((d) => (d ? body + '\n' + d : body));
      setErr((error as Error).message);
    }
    setBusy(false);
  };

  // The call opens inside the window, so everyone stays on the board.
  const joinCall = async (announce: boolean) => {
    if (!call) return;
    if (askName && !author.trim()) { onOpen('open'); setErr('Indiquer votre nom pour rejoindre l’appel.'); return; }
    setErr('');
    try {
      if (askName) localStorage.setItem('stilla-author', author.trim());
      const url = await call(announce && !room, author.trim());
      setRoom(url);
      onOpen('open');
      reload();
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  const planMeeting = async (start: Date, minutes: number, note: string) => {
    if (!plan) return;
    if (askName && !author.trim()) throw new Error('Indiquer votre nom plus bas, puis planifier.');
    if (askName) localStorage.setItem('stilla-author', author.trim());
    await plan(start, minutes, note, author.trim());
    setPicking(false);
    await reload();
  };

  const hangUp = () => { setRoom(''); setBig(false); };

  // Fallback when the browser refuses camera or microphone inside the page.
  const popOut = () => {
    window.open(room, 'stilla-appel', 'popup,width=1180,height=760');
    hangUp();
  };

  if (open === 'closed') return null;

  const cls = 'chat-win' + (open === 'min' ? ' min' : '') + (picking && open === 'open' ? ' picking' : '') + (room ? ' calling' : '') + (room && big ? ' big' : '');

  return (
    <section className={cls} aria-label="Discussion">
      <header className="chat-win-head">
        <button className="chat-win-who" onClick={() => onOpen(open === 'min' ? 'open' : 'min')}
          aria-expanded={open === 'open'}>
          <span className="chat-avatar" aria-hidden="true">{initials(title)}</span>
          <span className="chat-win-names">
            <span className="chat-win-title">{title}</span>
            <span className="label dim2">{subtitle}</span>
          </span>
        </button>
        {plan && (
          <button className={'chat-win-btn' + (picking ? ' on' : '')} onClick={() => { setPicking(!picking); onOpen('open'); }}
            title="Planifier une rencontre" aria-label="Planifier une rencontre">
            <svg viewBox="0 0 16 16" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
              <rect x="1.5" y="3" width="13" height="11.5" /><path d="M1.5 6.5h13M5 1.5v3M11 1.5v3" />
            </svg>
          </button>
        )}
        {call && (
          <button className={'chat-win-btn' + (room ? ' on' : '')} onClick={() => (room ? hangUp() : joinCall(true))}
            title={room ? 'Raccrocher' : 'Appel vidéo'} aria-label={room ? 'Raccrocher' : 'Lancer un appel vidéo'}>
            <svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
              <rect x="1.5" y="4" width="9" height="8" /><path d="M10.5 7l4-2.5v7l-4-2.5" />
            </svg>
          </button>
        )}
        <button className="chat-win-btn" onClick={() => onOpen(open === 'min' ? 'open' : 'min')}
          title={open === 'min' ? 'Agrandir' : 'Réduire'} aria-label={open === 'min' ? 'Agrandir' : 'Réduire'}>
          <svg viewBox="0 0 16 16" width="16" height="16" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
            {open === 'min' ? <path d="M3 10l5-5 5 5" fill="none" /> : <path d="M3 8h10" />}
          </svg>
        </button>
        <button className="chat-win-btn" onClick={() => { hangUp(); onClose(); }} title="Fermer" aria-label="Fermer">
          <svg viewBox="0 0 16 16" width="16" height="16" stroke="currentColor" strokeWidth="1.25" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
        </button>
      </header>
      {room && (
        // Stays mounted while the window is reduced, so the call goes on.
        <div className="chat-call-pane" hidden={open === 'min'}>
          <iframe src={room} title="Appel vidéo"
            allow="camera; microphone; display-capture; autoplay; fullscreen; clipboard-write" allowFullScreen />
          <div className="chat-call-bar">
            <button className="label" onClick={() => setBig(!big)}>{big ? 'Réduire l’appel' : 'Agrandir l’appel'}</button>
            <button className="label" onClick={popOut}>Ouvrir à part</button>
            <button className="label chat-hangup" onClick={hangUp}>Raccrocher</button>
          </div>
        </div>
      )}
      {open === 'open' && picking && plan && <MeetingPicker onPlan={planMeeting} onCancel={() => setPicking(false)} />}
      {open === 'open' && <>
        <div className={'chat-win-list' + (picking ? ' squeezed' : '')} ref={list}>
          {msgs.length === 0 && <p className="body dim2 chat-empty">Aucun message pour l’instant. Écrivez le premier.</p>}
          {msgs.map((c, i) => {
            const prev = msgs[i - 1];
            const next = msgs[i + 1];
            const mine = isMine(c);
            const newDay = !prev || gap(prev, c) > 3600_000;
            const sameNext = next && !gap2(c, next) && next.author === c.author && isMine(next) === mine;
            const samePrev = prev && !newDay && prev.author === c.author && isMine(prev) === mine;
            if (c.kind === 'meeting' && c.meeting_start) {
              return (
                <div key={c.id}>
                  {newDay && <p className="chat-stamp label dim2">{stamp(c.created_at)}</p>}
                  <div className={'chat-meet' + (c.meeting_cancelled ? ' off' : '')}>
                    <span className="label accent">Rencontre{c.meeting_cancelled ? ' · annulée' : ''}</span>
                    <span className="chat-meet-when">{whenLabel(c.meeting_start, c.meeting_minutes ?? 60)}</span>
                    {c.body !== 'Rencontre' && <span className="body">{c.body}</span>}
                    <span className="label dim2">Planifiée par {mine ? 'vous' : c.author}</span>
                    {!c.meeting_cancelled && (
                      <span className="chat-meet-actions label">
                        <button onClick={() => downloadIcs(c, title)}>Ajouter au calendrier</button>
                        {call && <button onClick={() => joinCall(false)}>Appel vidéo →</button>}
                        {cancelMeeting && <button className="dim2" onClick={() => { if (confirm('Annuler cette rencontre ?')) cancelMeeting(c.id).then(reload); }}>Annuler</button>}
                      </span>
                    )}
                  </div>
                </div>
              );
            }
            if (c.kind === 'call') {
              return (
                <div key={c.id}>
                  {newDay && <p className="chat-stamp label dim2">{stamp(c.created_at)}</p>}
                  <div className="chat-call">
                    <span className="label">{mine ? 'Vous avez' : c.author} {mine ? 'lancé un appel vidéo' : c.body} · {time(c.created_at)}</span>
                    {call && !room && <button className="label" onClick={() => joinCall(false)}>Rejoindre →</button>}
                  </div>
                </div>
              );
            }
            return (
              <div key={c.id}>
                {newDay && <p className="chat-stamp label dim2">{stamp(c.created_at)}</p>}
                <div className={'chat-row' + (mine ? ' mine' : '')}>
                  {!mine && <span className={'chat-avatar small' + (sameNext ? ' ghost' : '')} aria-hidden="true">{initials(c.author)}</span>}
                  <div className="chat-bubble-wrap">
                    {!mine && !samePrev && <span className="label dim2 chat-author">{c.author}{c.from_owner ? '' : ' · Client'}</span>}
                    <p className="chat-bubble" title={new Date(c.created_at).toLocaleString('fr-CA')}>{c.body}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <form className="chat-win-form" onSubmit={submit}>
          {askName && !localStorage.getItem('stilla-author') && (
            <input className="chat-name" placeholder="Votre nom" value={author} maxLength={80}
              onChange={(e) => setAuthor(e.target.value)} />
          )}
          <div className="chat-win-send">
            <textarea ref={input} rows={1} placeholder="Message" value={draft} maxLength={2000}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
            <button type="submit" className="label" disabled={!draft.trim()}>{busy ? 'Envoi…' : 'Envoyer'}</button>
          </div>
          {err && <p className="label login-err" role="alert">{err}</p>}
        </form>
      </>}
    </section>
  );
}

const gap = (a: Comment, b: Comment) => Date.parse(b.created_at) - Date.parse(a.created_at);
const gap2 = (a: Comment, b: Comment) => gap(a, b) > 3600_000;

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'S';
}

function time(iso: string) {
  return new Date(iso).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
}

function stamp(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const time = d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return 'Aujourd’hui, ' + time;
  return d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + time;
}

/** The board's messages, kept fresh every few seconds while the page is visible. */
export function useMessages(key: string, load: () => Promise<Comment[]>) {
  const [msgs, setMsgs] = useState<Comment[]>([]);
  const reload = () => load().then(setMsgs).catch(() => {});
  useEffect(() => {
    reload();
    const t = window.setInterval(() => { if (!document.hidden) reload(); }, 4000);
    return () => clearInterval(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { msgs, reload };
}

/** Messages from the others not yet seen in this browser (remembered per board). */
export function useUnread(key: string, msgs: Comment[], open: boolean, isMine: (c: Comment) => boolean) {
  const [seen, setSeen] = useState(() => Number(localStorage.getItem('stilla-seen:' + key) ?? 0));
  const newest = msgs.length ? msgs[msgs.length - 1].id : 0;
  useEffect(() => {
    if (open && newest > seen) { localStorage.setItem('stilla-seen:' + key, String(newest)); setSeen(newest); }
  }, [open, newest, key, seen]);
  return open ? 0 : msgs.filter((m) => m.id > seen && !isMine(m)).length;
}
