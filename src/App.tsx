import { useEffect, useRef, useState } from 'react';
import { loadBoards, saveBoards, newBoard, deleteImage } from './store';
import type { Board } from './types';
import BoardList from './BoardList';
import BoardView from './BoardView';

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
  const [boards, setBoards] = useState<Board[] | null>(null);
  const hash = useHash();
  const saveTimer = useRef<number | undefined>(undefined);
  const [saved, setSaved] = useState(true);

  useEffect(() => { loadBoards().then(setBoards); }, []);

  // Save shortly after each change.
  useEffect(() => {
    if (!boards) return;
    setSaved(false);
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => saveBoards(boards).then(() => setSaved(true)), 300);
  }, [boards]);

  if (!boards) return <div className="page"><p className="label">Chargement…</p></div>;

  const create = () => {
    const b = newBoard();
    setBoards([b, ...boards]);
    location.hash = '#/b/' + b.id;
  };

  const update = (b: Board) =>
    setBoards((all) => all!.map((x) => (x.id === b.id ? { ...b, updatedAt: Date.now() } : x)));

  const remove = (id: string) => {
    const b = boards.find((x) => x.id === id);
    b?.items.forEach((it) => it.type === 'photo' && deleteImage(it.blobId));
    setBoards(boards.filter((x) => x.id !== id));
    location.hash = '#/';
  };

  const m = hash.match(/^#\/b\/([\w-]+)/);
  const current = m && boards.find((b) => b.id === m[1]);
  if (current) return <BoardView board={current} onChange={update} onDelete={() => remove(current.id)} saved={saved} />;
  return <BoardList boards={boards} onCreate={create} />;
}
