import { useEffect, useRef, useState } from 'preact/hooks';
import { shortTitle } from '../../core/url';

/** Line-art constellations from Suraj's new tab mockup: an atom, a compass and an anchor. */

export function Atom() {
  return (
    <svg class="glow sky-art sky-atom" aria-hidden="true" width="260" height="260" viewBox="0 0 260 260" fill="none" stroke="rgba(215,225,255,.7)" stroke-width="1">
      <ellipse cx="130" cy="130" rx="118" ry="44" />
      <ellipse cx="130" cy="130" rx="118" ry="44" transform="rotate(60 130 130)" />
      <ellipse cx="130" cy="130" rx="118" ry="44" transform="rotate(-60 130 130)" />
      <circle cx="130" cy="130" r="46" stroke-dasharray="2 4" stroke="rgba(215,225,255,.35)" />
      <g fill="#fff" stroke="none">
        <circle cx="12" cy="130" r="3" /><circle cx="71" cy="26" r="3.2" /><circle cx="189" cy="26" r="2.4" /><circle cx="248" cy="130" r="2.2" /><circle cx="189" cy="234" r="3.2" /><circle cx="71" cy="234" r="2.6" /><circle cx="130" cy="88" r="2" /><circle cx="168" cy="150" r="2.4" /><circle cx="96" cy="152" r="2" /><circle cx="204" cy="96" r="3.6" />
      </g>
    </svg>
  );
}

export function Compass() {
  return (
    <svg class="glow sky-art sky-compass" aria-hidden="true" width="260" height="260" viewBox="0 0 260 260" fill="none" stroke="rgba(215,225,255,.7)" stroke-width="1">
      <circle cx="130" cy="130" r="88" />
      <circle cx="130" cy="130" r="76" stroke-dasharray="2 5" stroke="rgba(215,225,255,.4)" />
      <path d="M130 6L142 118L254 130L142 142L130 254L118 142L6 130L118 118Z" />
      <path d="M130 6V254M6 130H254" stroke-dasharray="2 4" stroke="rgba(215,225,255,.4)" />
      <path d="M74 74L136 124M186 74L136 136M186 186L124 136M74 186L124 124" />
      <g fill="#fff" stroke="none">
        <circle cx="130" cy="6" r="3" /><circle cx="254" cy="130" r="3" /><circle cx="130" cy="254" r="3" /><circle cx="6" cy="130" r="3" /><circle cx="130" cy="130" r="4.5" /><circle cx="74" cy="74" r="2.2" /><circle cx="186" cy="74" r="2.2" /><circle cx="186" cy="186" r="2.2" /><circle cx="74" cy="186" r="2.2" />
      </g>
    </svg>
  );
}

export function Anchor() {
  return (
    <svg class="glow sky-art sky-anchor" aria-hidden="true" width="220" height="220" viewBox="0 0 220 220" fill="none" stroke="rgba(215,225,255,.7)" stroke-width="1">
      <circle cx="110" cy="30" r="14" />
      <path d="M110 44V196M76 68H144" />
      <path d="M30 140C40 182 76 200 110 200C144 200 180 182 190 140" />
      <path d="M30 140L22 156M30 140L44 150M190 140L198 156M190 140L176 150" />
      <path d="M150 18L200 50L196 110" stroke-dasharray="2 4" stroke="rgba(215,225,255,.4)" />
      <g fill="#fff" stroke="none">
        <circle cx="110" cy="16" r="2.4" /><circle cx="76" cy="68" r="2.6" /><circle cx="144" cy="68" r="2.6" /><circle cx="110" cy="120" r="2" /><circle cx="110" cy="200" r="3.2" /><circle cx="30" cy="140" r="3" /><circle cx="190" cy="140" r="3" /><circle cx="60" cy="186" r="2" /><circle cx="160" cy="186" r="2" /><circle cx="150" cy="18" r="2.4" /><circle cx="200" cy="50" r="2.8" /><circle cx="196" cy="110" r="2.4" />
      </g>
    </svg>
  );
}

/** Deterministic pseudo-random in [0, 1) from a number. */
function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export interface Node {
  x: number;
  y: number;
  label: string;
  primary: boolean;
  /** Label sits left of the point on the left half, so labels fan outwards and do not collide. */
  left: boolean;
}

/**
 * Lay tabs out as a constellation: points around a loose ellipse, jittered by tab id so the
 * shape is stable between visits, joined in order into a closed outline.
 */
export function layout(items: { id: number; title: string }[], w: number, h: number, pad = 40, labelRoom = 0): Node[] {
  const n = items.length;
  if (!n) return [];
  if (n === 1) return [{ x: w * 0.3, y: h * 0.5, label: shortTitle(items[0].title, 60), primary: true, left: false }];
  const cx = w / 2;
  const cy = h / 2;
  // Leave room on both sides for labels, so they stay inside the panel.
  const rx = Math.max(w * 0.12, w / 2 - pad - labelRoom);
  const ry = h / 2 - pad / 2;
  const start = Math.PI * (0.92 + rand(items[0].id) * 0.16);
  const step = (Math.PI * 2) / n;
  return items.map((t, i) => {
    // Jitter stays inside a third of the gap, so neighbours never swap or touch.
    const a = start + i * step + (rand(t.id + i) - 0.5) * step * 0.33;
    const r = 0.8 + rand(t.id * 7) * 0.2;
    const x = cx + Math.cos(a) * rx * r;
    return { x, y: cy + Math.sin(a) * ry * r, label: shortTitle(t.title, 60), primary: i === 0, left: x < cx - 8 };
  });
}

/** The size of an element, kept up to date. */
function useSize(): [preact.RefObject<HTMLDivElement>, { w: number; h: number }] {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/**
 * Tabs drawn as a constellation that fills its box. Sizes come from CSS (rem), so it grows
 * with the page. Labels fan outwards and are cut off with an ellipsis at the box's edge.
 */
export function Constellation({ items, revealed, labels = true, small = false }: { items: { id: number; title: string }[]; revealed: boolean; labels?: boolean; small?: boolean }) {
  const [ref, { w: width, h: height }] = useSize();
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const nodes = width && height ? layout(items, width, height, small ? 10 : 2.5 * rem, labels ? Math.min(width * 0.26, 12 * rem) : 0) : [];
  const d = nodes.length > 1 ? 'M' + nodes.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L') + (nodes.length > 2 && !small ? 'Z' : '') : '';
  const dot = (small ? 2.6 : 3.4) * (rem / 16);
  return (
    <div class="cons" ref={ref}>
      {width > 0 && (
        <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none">
          <g class={`draw${revealed ? '' : ' undrawn'}`} stroke={small ? 'rgba(220,228,255,.4)' : 'rgba(220,228,255,.55)'} stroke-width="1">
            <path d={d} pathLength={1200} />
          </g>
          <g fill="#fff" class="glow">
            {nodes.map((p) => <circle cx={p.x} cy={p.y} r={p.primary ? dot * 1.5 : dot} />)}
          </g>
        </svg>
      )}
      {labels &&
        nodes.map((p) => (
          <span
            class={`cons-label${p.primary ? ' cons-primary' : ''}${p.left ? ' cons-left' : ''}`}
            style={p.left ? { right: width - p.x + 0.75 * rem, top: p.y, maxWidth: Math.max(0, p.x - 0.75 * rem) } : { left: p.x + 0.75 * rem, top: p.y, maxWidth: Math.max(0, width - p.x - 0.75 * rem) }}
          >
            {p.label}
          </span>
        ))}
    </div>
  );
}
