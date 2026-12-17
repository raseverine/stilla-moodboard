import { useRef, useState } from 'react';

/** Things that can be dragged from the rail onto the canvas. */
export type Placeable = 'note' | 'todo' | 'palette' | 'section';

export type Tool = {
  id: string;
  label: string;
  /** Hairline pictogram, drawn on a 28 × 28 grid. */
  glyph: React.ReactNode;
  onClick: () => void;
  /** Can be dragged onto the canvas to be placed where it is dropped. */
  place?: Placeable;
  pressed?: boolean;
  title?: string;
  className?: string;
  /** Small count on the tile (unread messages). */
  badge?: number;
};

const G = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">{children}</svg>
);

export const glyphs = {
  note: <G><rect x="4.5" y="5.5" width="19" height="17" /><path d="M8 10.5h12M8 14h12M8 17.5h7" /></G>,
  todo: <G><rect x="4.5" y="6.5" width="5" height="5" fill="currentColor" /><path d="M12.5 9h11" /><rect x="4.5" y="16.5" width="5" height="5" /><path d="M12.5 19h11" /></G>,
  arrow: <G><path d="M6 22L21.5 6.5" /><path d="M13.5 6.5h8v8" /></G>,
  palette: <G><rect x="3.5" y="9.5" width="5.25" height="9" fill="currentColor" /><rect x="8.75" y="9.5" width="5.25" height="9" fill="currentColor" fillOpacity=".6" /><rect x="14" y="9.5" width="5.25" height="9" fill="currentColor" fillOpacity=".3" /><rect x="19.25" y="9.5" width="5.25" height="9" /></G>,
  section: <G><rect x="3.5" y="7.5" width="21" height="16" strokeDasharray="2 2" /><path d="M3.5 4.5h9" /></G>,
  image: <G><rect x="3.5" y="5.5" width="21" height="17" /><path d="M3.5 19l6-6 4.5 4.5 3-3 7.5 7.5" /><circle cx="18.5" cy="10.5" r="1.75" /></G>,
  grid: <G><rect x="4.5" y="4.5" width="19" height="19" /><path d="M10.83 4.5v19M17.17 4.5v19M4.5 10.83h19M4.5 17.17h19" strokeWidth=".75" /></G>,
  chat: <G><path d="M4.5 5.5h19v13h-11l-5 4.5v-4.5h-3z" /><path d="M8.5 10.5h11M8.5 13.5h7" /></G>,
  multi: <G><rect x="4.5" y="4.5" width="13" height="13" /><rect x="10.5" y="10.5" width="13" height="13" fill="var(--bg)" /></G>,
};

/**
 * Vertical tool rail on the left of the canvas (along the bottom on phones).
 * A click adds the element in the middle of the view; dragging a tool onto the
 * canvas puts it where it is dropped.
 */
export default function ToolRail({ tools, bottom, onPlace }: {
  tools: Tool[]; bottom: Tool[];
  onPlace: (kind: Placeable, clientX: number, clientY: number) => boolean;
}) {
  const [ghost, setGhost] = useState<{ x: number; y: number; label: string } | null>(null);
  const dragged = useRef(false);

  const down = (e: React.PointerEvent, t: Tool) => {
    if (!t.place || e.button !== 0) return;
    const sx = e.clientX, sy = e.clientY;
    dragged.current = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!dragged.current && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      dragged.current = true;
      setGhost({ x: ev.clientX, y: ev.clientY, label: t.label });
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      setGhost(null);
      if (dragged.current && ev.type === 'pointerup') onPlace(t.place!, ev.clientX, ev.clientY);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };

  const tile = (t: Tool) => (
    <button key={t.id} className={'tool' + (t.className ? ' ' + t.className : '')} aria-pressed={t.pressed} title={t.title}
      onPointerDown={(e) => down(e, t)}
      onClick={() => { if (dragged.current) { dragged.current = false; return; } t.onClick(); }}>
      <span className="tool-tile">{t.glyph}{!!t.badge && <span className="tool-badge">{t.badge > 9 ? '9+' : t.badge}</span>}</span>
      <span className="tool-label">{t.label}</span>
    </button>
  );

  return (
    <nav className="rail" aria-label="Outils">
      <div className="rail-group">{tools.map(tile)}</div>
      <div className="rail-group rail-bottom">{bottom.map(tile)}</div>
      {ghost && <span className="tool-ghost label" style={{ left: ghost.x, top: ghost.y }}>{ghost.label}</span>}
    </nav>
  );
}
