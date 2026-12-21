import { useEffect, useRef, useState } from 'react';
import { loadBoards, loadBoard, saveBoard, deleteBoard, newBoard, deleteImage, online, merge } from './store';
import * as api from './odoo';
import type { Board } from './types';
import BoardList from './BoardList';
import BoardView from './BoardView';
import SharedView from './SharedView';
import Login, { SetPassword } from './Login';
import ClipView from './ClipView';
import ExtensionPage from './ExtensionPage';
import { InboxNotice, InboxPanel, useInbox } from './Notifications';
import type { Item } from './types';

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export default function App() {
  const hash = useHash();
  const shared = hash.match(/^#\/s\/([\w-]+)/);
  // A client opening a share link never needs an account.
  if (shared) return <SharedView token={shared[1]} />;
  // Download page for the browser extension: public, so the link can be sent to anyone.
  if (hash === '#/extension') return <ExtensionPage />;
  return online ? <AuthGate /> : <Studio />;
}

function AuthGate() {
  const [state, setState] = useState<{ user: api.User | null; signupOpen: boolean } | undefined>(undefined);
  const [error, setError] = useState('');
  const hash = useHash();
  useEffect(() => {
    const check = () => api.session()
      .then((s) => setState({ user: s.user, signupOpen: s.signup_open }))
      .catch((e) => setError(e.message));
    check();
    // Odoo answered 401 somewhere: the session ended, back to the login page.
    addEventListener(api.SESSION_LOST, check);
    return () => removeEventListener(api.SESSION_LOST, check);
  }, []);
  if (error) return <div className="page"><p className="label">Serveur injoignable : {error}</p></div>;
  if (state === undefined) return <div className="page"><p className="label">Chargement…</p></div>;
  if (!state.user) {
    // Tells the browser extension to stop offering this account's boards.
    window.postMessage({ type: 'stilla-signed-out' }, location.origin);
    return <Login signupOpen={state.signupOpen} onUser={(user) => setState({ ...state, user })} />;
  }
  // From « Mot de passe » on the boards list.
  if (hash === '#/mot-de-passe') return <SetPassword onDone={() => { location.hash = '#/'; }} />;
  return <Studio key={state.user.id} />;
}

function Studio() {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const hash = useHash();
  const dirty = useRef(new Set<string>());
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef<Board[]>([]);

  useEffect(() => { loadBoards().then(setBoards).catch((e) => setError(e.message)); }, []);

  // Collaboration requests: accepting one adds the board to the list and opens it.
  const inbox = useInbox((b) => {
    const next = [b, ...latest.current.filter((x) => x.id !== b.id)];
    latest.current = next;
    setBoards(next);
    location.hash = '#/b/' + b.id;
  });

  // The browser extension added a photo in the background: take the server's version of
  // every board, except those with changes not yet saved here.
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== window || e.data?.type !== 'stilla-reload') return;
      loadBoards().then((fresh) => {
        const mine = latest.current.filter((b) => dirty.current.has(b.id));
        const next = [...mine, ...fresh.filter((b) => !dirty.current.has(b.id))];
        latest.current = next;
        setBoards(next);
      }).catch(() => {});
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, []);

  // Let the browser extension list the boards in its right-click menu.
  const boardList = JSON.stringify((boards ?? []).map((b) => ({ id: b.id, name: b.name })));
  useEffect(() => {
    if (!boards) return;
    window.postMessage({ type: 'stilla-boards', boards: JSON.parse(boardList) }, location.origin);
  }, [boardList]); // eslint-disable-line react-hooks/exhaustive-deps

  const flush = async () => {
    const ids = [...dirty.current];
    dirty.current.clear();
    try {
      for (const id of ids) {
        const b = latest.current.find((x) => x.id === id);
        if (!b) continue;
        const server = await saveBoard(b, latest.current);
        if (!server) continue;
        // Keep the server's version number; if others' edits were merged in, take them too,
        // on top of anything typed here while saving.
        const now = latest.current.find((x) => x.id === id);
        if (!now) continue;
        const merged = JSON.stringify(server.items) !== JSON.stringify(b.items);
        const items = merged ? merge(server.items, b.items, now.items) : now.items;
        const next = latest.current.map((x) => (x.id === id ? { ...now, items, version: server.version, members: server.members } : x));
        latest.current = next;
        setBoards(next);
        if (merged && now.items !== b.items) dirty.current.add(id);
      }
      setSaved(dirty.current.size === 0);
      setError(null);
    } catch (e) {
      ids.forEach((id) => dirty.current.add(id));
      setError('Enregistrement impossible : ' + (e as Error).message);
    }
  };

  const commit = (next: Board[], changedId?: string) => {
    latest.current = next;
    setBoards(next);
    if (changedId) {
      dirty.current.add(changedId);
      setSaved(false);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 400);
    }
  };

  // A board shared with collaborators: pick up their changes every few seconds.
  const openId = hash.match(/^#\/b\/([\w-]+)/)?.[1];
  const openBoard = openId ? boards?.find((b) => b.id === openId) : undefined;
  const collaborative = !!openBoard && online && (openBoard.role === 'editor' || (openBoard.members?.length ?? 0) > 0);
  useEffect(() => {
    if (!collaborative || !openId) return;
    const tick = window.setInterval(async () => {
      if (dirty.current.has(openId) || document.hidden) return;
      try {
        const fresh = await loadBoard(openId);
        const cur = latest.current.find((b) => b.id === openId);
        if (!cur || dirty.current.has(openId) || (fresh.version ?? 0) <= (cur.version ?? 0)) return;
        const next = latest.current.map((b) => (b.id === openId ? { ...fresh, updatedAt: cur.updatedAt } : b));
        latest.current = next;
        setBoards(next);
      } catch { /* offline for a moment: try again next time */ }
    }, 4000);
    return () => clearInterval(tick);
  }, [collaborative, openId]);

  if (!boards) return <div className="page"><p className="label">{error ?? 'Chargement…'}</p></div>;
  latest.current = boards;

  const create = () => {
    const b = newBoard();
    commit([b, ...boards], b.id);
    location.hash = '#/b/' + b.id;
  };

  const update = (b: Board) => {
    const nb = { ...b, updatedAt: Date.now() };
    commit(latest.current.map((x) => (x.id === b.id ? nb : x)), b.id);
  };

  const remove = async (id: string) => {
    const b = boards.find((x) => x.id === id);
    const rest = boards.filter((x) => x.id !== id);
    dirty.current.delete(id);
    commit(rest);
    location.hash = '#/';
    try {
      await deleteBoard(id, rest);
      // A collaborator only leaves the board: its photos stay for the others.
      if (b?.role !== 'editor') b?.items.forEach((it) => it.type === 'photo' && deleteImage(it.blobId));
    } catch (e) { setError((e as Error).message); }
  };

  if (hash.startsWith('#/clip')) {
    return (
      <>
        {error && <p className="error label" role="alert">{error}</p>}
        <ClipView boards={boards}
          onCreate={(name) => { const b = { ...newBoard(), name }; commit([b, ...latest.current], b.id); return b; }}
          onAdd={(b: Board, item: Item) => {
            const cur = latest.current.find((x) => x.id === b.id) ?? b;
            update({ ...cur, items: [...cur.items, item] });
          }} />
      </>
    );
  }

  const m = hash.match(/^#\/b\/([\w-]+)/);
  const current = m && boards.find((b) => b.id === m[1]);
  return (
    <>
      {error && <p className="error label" role="alert">{error}</p>}
      {current
        ? <><BoardView board={current} onChange={update} onDelete={() => remove(current.id)} saved={saved} /><InboxNotice state={inbox} /></>
        : <BoardList boards={boards} onCreate={create} inbox={<InboxPanel state={inbox} />} />}
    </>
  );
}
