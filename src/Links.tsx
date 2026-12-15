import type { Item, Shape } from './types';
import { isShape } from './types';

type Pt = { x: number; y: number };

/** Where the segment from a box's center toward `to` leaves the box, plus a small gap. */
function edgePoint(s: Shape, h: number, to: Pt, gap = 6): Pt {
  const c = { x: s.x + s.w / 2, y: s.y + h / 2 };
  const dx = to.x - c.x, dy = to.y - c.y;
  if (!dx && !dy) return c;
  const t = Math.min(
    dx ? (s.w / 2 + gap) / Math.abs(dx) : Infinity,
    dy ? (h / 2 + gap) / Math.abs(dy) : Infinity,
  );
  return { x: c.x + dx * Math.min(t, 1), y: c.y + dy * Math.min(t, 1) };
}

/**
 * Arrows between shapes, drawn in board coordinates. `heights` gives the rendered
 * height of shapes that grow with their content (notes, palettes).
 */
export default function Links({ items, heights = {}, selected, onSelect, width, height, offset = { x: 0, y: 0 } }: {
  items: Item[]; heights?: Record<string, number>; selected?: string | null;
  onSelect?: (id: string) => void; width: number; height: number; offset?: Pt;
}) {
  const byId = new Map(items.filter(isShape).map((s) => [s.id, s]));
  const hOf = (s: Shape) => heights[s.id] ?? s.h;
  return (
    <svg className="links" width={width} height={height} aria-hidden={onSelect ? undefined : true}
      style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none', zIndex: 1500 }}>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="#1c1c1e" />
        </marker>
      </defs>
      {items.map((l) => {
        if (l.type !== 'link') return null;
        const a = byId.get(l.from), b = byId.get(l.to);
        if (!a || !b) return null;
        const ca = { x: a.x + a.w / 2, y: a.y + hOf(a) / 2 }, cb = { x: b.x + b.w / 2, y: b.y + hOf(b) / 2 };
        const p = edgePoint(a, hOf(a), cb), q = edgePoint(b, hOf(b), ca);
        const d = `M${p.x - offset.x} ${p.y - offset.y} L${q.x - offset.x} ${q.y - offset.y}`;
        return (
          <g key={l.id}>
            {onSelect && (
              <path d={d} stroke="transparent" strokeWidth={16} fill="none" style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                onPointerDown={(e) => { e.stopPropagation(); onSelect(l.id); }} />
            )}
            <path d={d} stroke="#1c1c1e" strokeWidth={l.id === selected ? 2.5 : 1} fill="none" markerEnd="url(#arrow)" />
          </g>
        );
      })}
    </svg>
  );
}
