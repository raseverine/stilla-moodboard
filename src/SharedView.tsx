import { useEffect, useRef, useState } from 'react';
import type { Item, PhotoItem, SectionItem, Shape, SharedBoard } from './types';
import { contentCount, shapesOf, shootLabel } from './types';
import Links from './Links';
import { loadShared, sharedApprove, sharedCall, sharedComment, sharedMeeting } from './store';
import { nextMeeting, whenLabel } from './MeetingPicker';
import PhotoImg from './PhotoImg';
import { StaticTodo } from './Todo';
import ChatWindow, { useMessages, useUnread } from './ChatWindow';
import { glyphs } from './ToolRail';
import type { Comment } from './types';

/** What a client sees from a share link: the board, read-only, with comments and approval. */
export default function SharedView({ token }: { token: string }) {
  const [board, setBoard] = useState<SharedBoard | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const [chat, setChat] = useState<'open' | 'min' | 'closed'>('closed');
  // One request every few seconds keeps both the board and its discussion fresh.
  const { msgs, reload: reloadChat } = useMessages(token, () => loadShared(token).then((b) => {
    if (b) setBoard(b);
    return b?.comments ?? [];
  }));
  const meeting = nextMeeting(msgs);
  const isMine = (c: Comment) => !c.from_owner && c.author === (localStorage.getItem('stilla-author') ?? '');
  const unread = useUnread('s:' + token, msgs, chat === 'open', isMine);

  const reload = () => loadShared(token).then(setBoard).catch((e) => setError(e.message));
  useEffect(() => { reload(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  if (board === undefined) return <div className="page"><p className="label">{error ?? 'Chargement…'}</p></div>;
  if (!board) return <div className="page"><p className="body hint">Ce lien n’existe pas ou n’est plus partagé.</p></div>;

  const canComment = board.share_mode === 'comment';
  const approve = async () => {
    setBusy(true);
    try { await sharedApprove(token, !board.approved_at); await reload(); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const fmt = (s: string) => new Date(s).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });
  // Shown inside another app (Jalon attaches boards to its cards): tighter, and the host already shows the name.
  const embedded = window.self !== window.top;

  return (
    <div className={'page' + (embedded ? ' embedded' : '')}>
      <header className="bar label">
        <span>Board partagé</span>
        <span>{board.name}</span>
        <span>{contentCount(board.items)} éléments</span>
        <span className="end">{board.approved_at ? 'Approuvé · ' + fmt(board.approved_at) : canComment ? 'En attente d’approbation' : 'Lecture seule'}</span>
      </header>
      {(!embedded || board.shoot_date || meeting) && (
        <h1 className="title accent">{board.name}{board.shoot_date && <span className="title-date">Shooting le {shootLabel(board.shoot_date)}</span>}
          {meeting && <span className="title-date">Rencontre : {whenLabel(meeting.meeting_start!, meeting.meeting_minutes ?? 60)}</span>}</h1>
      )}
      <StaticBoard items={board.items} onOpen={(id) => setViewing(photosOf(board.items).findIndex((p) => p.id === id))} />
      {viewing !== null && <Viewer photos={photosOf(board.items)} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />}
      {error && <p className="label" role="alert">{error}</p>}
      {canComment && (
        <section className="client-grid">
          <div className="label">Approbation</div>
          <div className="span3">
            <button className="approve" onClick={approve} disabled={busy}>
              {board.approved_at ? 'Approuvé — annuler' : 'Approuver le board →'}
            </button>
          </div>
        </section>
      )}
      {canComment && chat === 'closed' && (
        <button className="chat-launch" onClick={() => setChat('open')} aria-label="Ouvrir la discussion">
          {glyphs.chat}<span className="label">Discussion</span>
          {unread > 0 && <span className="tool-badge">{unread > 9 ? '9+' : unread}</span>}
        </button>
      )}
      {canComment && <ChatWindow open={chat} onOpen={setChat} onClose={() => setChat('closed')}
        title={board.name} subtitle="Vous et le studio" askName
        msgs={msgs} reload={reloadChat} isMine={isMine}
        send={(body, who) => sharedComment(token, who, body)}
        call={(announce, who) => sharedCall(token, announce, who)}
        plan={(start, minutes, note, who) => sharedMeeting(token, start, minutes, note, who)} />}
    </div>
  );
}

/** Lays the board's items out at a scale that fits the page width. */
export function StaticBoard({ items, onOpen }: { items: Item[]; onOpen: (photoId: string) => void }) {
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
  // Too small to read on a phone: show the items one under the other instead.
  if (width < 600 && scale < 0.6) return <div ref={box}><StackBoard items={items} onOpen={onOpen} /></div>;
  return (
    <div ref={box} className="static-board" style={{ height: (maxY - minY) * scale }}>
      <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0', position: 'relative' }}>
        {[...shapes].sort((a, b) => (a.type === 'section' ? 0 : 1) - (b.type === 'section' ? 0 : 1) || a.z - b.z).map((it) => (
          <div key={it.id} className={'item item-' + it.type}
            style={{ left: it.x - minX, top: it.y - minY, width: it.w, height: it.h, cursor: it.type === 'photo' ? 'zoom-in' : 'default' }}
            onClick={it.type === 'photo' ? () => onOpen(it.id) : undefined}>
            {it.type === 'section' && <span className="section-title label">{it.title}</span>}
            {it.type === 'photo' && <PhotoImg id={it.blobId} crop={it.crop} />}
            {it.type === 'note' && <><div className="label grip">Note</div><p className="body note-text">{it.text}</p></>}
            {it.type === 'todo' && <StaticTodo item={it} />}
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

/** Largest box of this aspect ratio that fits the viewer. */
function frame(ratio: number): React.CSSProperties {
  const maxW = innerWidth - 32, maxH = innerHeight - 110;
  const w = Math.min(maxW, maxH * ratio);
  return { width: w, height: w / ratio };
}

/** Photos in reading order: top to bottom, then left to right. */
export function photosOf(items: Item[]): PhotoItem[] {
  return items.filter((i): i is PhotoItem => i.type === 'photo').sort((a, b) => Math.round(a.y / 80) - Math.round(b.y / 80) || a.x - b.x);
}

export type PhotoGroup = { section: SectionItem | null; photos: PhotoItem[] };

/**
 * The photos grouped by the section they sit in (its smallest one when sections nest),
 * sections in reading order, photos outside any section last.
 */
export function photoGroups(items: Item[]): PhotoGroup[] {
  const sections = items.filter((i): i is SectionItem => i.type === 'section')
    .sort((a, b) => Math.round(a.y / 80) - Math.round(b.y / 80) || a.x - b.x);
  const groups = new Map<SectionItem | null, PhotoItem[]>([...sections.map((s) => [s, []] as [SectionItem, PhotoItem[]]), [null, []]]);
  for (const p of photosOf(items)) {
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const home = sections.filter((s) => cx >= s.x && cx <= s.x + s.w && cy >= s.y && cy <= s.y + s.h)
      .sort((a, b) => a.w * a.h - b.w * b.h)[0] ?? null;
    groups.get(home)!.push(p);
  }
  return [...groups].filter(([, photos]) => photos.length).map(([section, photos]) => ({ section, photos }));
}

/** Full-screen photo, one at a time; swipe or use the buttons to go through them. */
function Viewer({ photos, index, onIndex, onClose }: { photos: PhotoItem[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const go = (d: number) => onIndex((index + d + photos.length) % photos.length);
  const swipe = useRef<number | null>(null);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    addEventListener('keydown', on);
    document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', on); document.body.style.overflow = ''; };
  });
  const photo = photos[index];
  if (!photo) return null;
  return (
    <div className="viewer" role="dialog" aria-label="Photo"
      onPointerDown={(e) => { swipe.current = e.clientX; }}
      onPointerUp={(e) => {
        const dx = swipe.current === null ? 0 : e.clientX - swipe.current;
        swipe.current = null;
        if (Math.abs(dx) > 50 && photos.length > 1) go(dx < 0 ? 1 : -1);
      }}>
      <header className="viewer-bar label">
        <span>{String(index + 1).padStart(2, '0')} / {String(photos.length).padStart(2, '0')}</span>
        {photos.length > 1 && <button className="label" onClick={() => go(-1)}>Précédent</button>}
        {photos.length > 1 && <button className="label" onClick={() => go(1)}>Suivant</button>}
        <button className="label" onClick={onClose}>Fermer</button>
      </header>
      <div className="viewer-img" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <span className="viewer-frame" style={frame(photo.w / photo.h)}>
          <PhotoImg key={photo.id} id={photo.blobId} crop={photo.crop} />
        </span>
      </div>
    </div>
  );
}

/** Phone layout of a board: sections as headings, then their content, full width, in reading order. */
function StackBoard({ items, onOpen }: { items: Item[]; onOpen: (photoId: string) => void }) {
  const shapes = shapesOf(items);
  const order = (a: Shape, b: Shape) => Math.round(a.y / 80) - Math.round(b.y / 80) || a.x - b.x;
  const sections = shapes.filter((s) => s.type === 'section').sort(order);
  const inside = (o: Shape, s: Shape) => o.x >= s.x && o.y >= s.y && o.x + o.w <= s.x + s.w && o.y + o.h <= s.y + s.h;
  const used = new Set<string>();
  const groups = sections.map((s) => {
    const content = shapes.filter((o) => o.type !== 'section' && !used.has(o.id) && inside(o, s)).sort(order);
    content.forEach((o) => used.add(o.id));
    return { title: s.type === 'section' ? s.title : '', content };
  });
  const rest = shapes.filter((o) => o.type !== 'section' && !used.has(o.id)).sort(order);
  if (rest.length) groups.push({ title: groups.length ? 'Autres' : '', content: rest });
  return (
    <div className="stack">
      {groups.filter((g) => g.content.length).map((g, i) => (
        <section key={i} className="stack-group">
          {g.title && <h2 className="label stack-title">{g.title}</h2>}
          {g.content.map((it) => (
            <div key={it.id} className={'stack-item stack-' + it.type}>
              {it.type === 'photo' && (
                <button className="stack-photo" style={{ aspectRatio: `${it.w} / ${it.h}` }} onClick={() => onOpen(it.id)} aria-label="Voir la photo en grand">
                  <PhotoImg id={it.blobId} crop={it.crop} />
                </button>
              )}
              {it.type === 'note' && <><div className="label">Note</div><p className="body note-text">{it.text}</p></>}
              {it.type === 'todo' && <StaticTodo item={it} />}
              {it.type === 'palette' && (
                <>
                  <div className="label">{it.label}</div>
                  <div className="swatches">
                    {it.colors.map((c, j) => <span key={j} className="swatch"><span style={{ background: c }} /><span className="label">{c}</span></span>)}
                  </div>
                </>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
