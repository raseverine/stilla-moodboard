import { useEffect, useState } from 'react';
import type { Board } from './types';
import { imageUrl, online } from './store';
import { contentCount, shootLabel } from './types';
import { logout } from './odoo';

const fmt = (t: number) => {
  const d = new Date(t);
  return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0');
};

export default function BoardList({ boards, onCreate, inbox }: { boards: Board[]; onCreate: () => void; inbox?: React.ReactNode }) {
  const today = new Date().toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'short' });
  return (
    <div className="page">
      <header className="bar label">
        <span>Stilla · Studio</span>
        <span>Boards{online && <> · <button className="label" onClick={() => {
          window.postMessage({ type: 'stilla-signed-out' }, location.origin);
          logout().finally(() => location.reload());
        }}>Déconnexion</button> · <a className="label" href="#/mot-de-passe">Mot de passe</a></>} · <a className="label" href="#/extension">Extension</a></span>
        <span>{today} · {String(boards.length).padStart(2, '0')} boards</span>
        <button className="end" onClick={onCreate}>+ Nouveau board</button>
      </header>
      {inbox}
      <h1 className="title">Mood boards</h1>
      <nav className="thumbs" aria-label="Liste des boards">
        {boards.map((b, i) => (
          <a key={b.id} href={'#/b/' + b.id} className="thumb">
            <Preview board={b} />
            <span className="label row dim2">
              <span>{String(i + 1).padStart(2, '0')} · {fmt(b.updatedAt)}</span>
              <span>{contentCount(b.items)} éléments</span>
            </span>
            <span className="choice accent">{b.name}</span>
            {b.shootDate && <span className="label accent">Shooting le {shootLabel(b.shootDate)}</span>}
            <span className="label">{b.role === 'editor' ? `Partagé par ${b.ownerName ?? '…'}`
              : [b.shareToken ? (b.approvedAt ? 'Lien client · Approuvé' : 'Lien client') : '',
                 collaborators(b)]
                .filter(Boolean).join(' · ') || 'Privé'}</span>
          </a>
        ))}
        <button className="thumb-new choice" onClick={onCreate}>+ Nouveau board</button>
      </nav>
      {boards.length === 0 && (
        <p className="body hint">Créer un board, puis glisser des photos dessus depuis votre ordinateur.</p>
      )}
    </div>
  );
}

/** « 2 collaborateurs », or « 1 invitation en attente » while nobody has answered yet. */
function collaborators(b: Board) {
  const active = b.members?.filter((m) => m.state === 'active').length ?? 0;
  const waiting = b.members?.filter((m) => m.state === 'pending' || m.state === 'invited').length ?? 0;
  return [active ? `${active} collaborateur${active > 1 ? 's' : ''}` : '',
          waiting ? `${waiting} invitation${waiting > 1 ? 's' : ''} en attente` : ''].filter(Boolean).join(' · ');
}

/** Mosaic of the board's first photos, or of its first palette, as a thumbnail. */
function Preview({ board }: { board: Board }) {
  const photos = board.items.filter((i) => i.type === 'photo').slice(0, 3);
  const palette = board.items.find((i) => i.type === 'palette');
  const paletteColors = palette?.type === 'palette' ? palette.colors : undefined;
  const [urls, setUrls] = useState<(string | null)[]>([]);
  useEffect(() => {
    Promise.all(photos.map((p) => (p.type === 'photo' ? imageUrl(p.blobId) : null))).then(setUrls);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.items]);
  const cells = [0, 1, 2].map((i) => {
    const u = urls[i];
    if (u) return <span key={i} style={{ backgroundImage: `url(${u})` }} />;
    const c = paletteColors?.[i + 1] ?? ['#dfe0e3', '#d4d5d9', '#e6e7ea'][i];
    return <span key={i} style={{ background: c }} />;
  });
  return <span className="mosaic" aria-hidden="true">{cells}</span>;
}
