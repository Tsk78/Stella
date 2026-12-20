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
export function Constellation({
  items,
  revealed,
  labels = true,
  small = false,
  onPick,
  onItemMenu,
}: {
  items: { id: number; title: string }[];
  revealed: boolean;
  labels?: boolean;
  small?: boolean;
  /** Each star (and its label) goes to its tab. */
  onPick?: (id: number) => void;
  onItemMenu?: (e: MouseEvent, id: number) => void;
}) {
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
      {onPick &&
        nodes.map((p, i) => (
          <button
            class="cons-hit"
            style={{ left: p.x, top: p.y }}
            aria-label={`Go to ${p.label}`}
            title={p.label}
            onClick={(e) => { e.stopPropagation(); onPick(items[i].id); }}
            onContextMenu={(e) => onItemMenu?.(e, items[i].id)}
          />
        ))}
      {labels &&
        nodes.map((p, i) => {
          const style = p.left ? { right: width - p.x + 0.75 * rem, top: p.y, maxWidth: Math.max(0, p.x - 0.75 * rem) } : { left: p.x + 0.75 * rem, top: p.y, maxWidth: Math.max(0, width - p.x - 0.75 * rem) };
          const cls = `cons-label${p.primary ? ' cons-primary' : ''}${p.left ? ' cons-left' : ''}`;
          return onPick ? (
            <button
              class={cls}
              style={style}
              tabIndex={-1}
              onClick={(e) => { e.stopPropagation(); onPick(items[i].id); }}
              onContextMenu={(e) => onItemMenu?.(e, items[i].id)}
            >
              {p.label}
            </button>
          ) : (
            <span class={cls} style={style}>{p.label}</span>
          );
        })}
    </div>
  );
}

const FAINT = 'rgba(215,225,255,.35)';

/**
 * A black hole in the same line-art hand: the far side of the accretion disk, the shadow that
 * hides it, the photon ring, the disk's near side crossing in front, and the far side's light
 * bent over the top. Warm, faded strokes for the disk so it reads apart from the star lines.
 */
export function BlackHole() {
  const disk = 'rgba(236,220,190,';
  return (
    <svg class="sky-art sky-hole" aria-hidden="true" viewBox="0 0 300 200" fill="none">
      <defs>
        <radialGradient id="bh-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0.3" stop-color="rgba(236,220,190,.14)" />
          <stop offset="1" stop-color="rgba(236,220,190,0)" />
        </radialGradient>
      </defs>
      <circle cx="150" cy="100" r="78" fill="url(#bh-glow)" />
      {/* The far side of the disk, bent by gravity into a halo over the top and under the bottom. */}
      <ellipse cx="150" cy="100" rx="58" ry="52" stroke={disk + '.75)'} stroke-width="1.1" class="glow" />
      <ellipse cx="150" cy="100" rx="70" ry="64" stroke={disk + '.3)'} stroke-dasharray="1.5 4" />
      <ellipse cx="150" cy="100" rx="46" ry="40" stroke={disk + '.4)'} />
      {/* The shadow, and the photon ring at its edge. */}
      <circle cx="150" cy="100" r="31" fill="#04060c" />
      <circle cx="150" cy="100" r="32" stroke="rgba(255,242,220,.9)" stroke-width="1.2" class="glow" />
      {/* The disk itself, nearly edge on, crossing in front of the shadow. */}
      <g stroke-width="1">
        <ellipse cx="150" cy="102" rx="136" ry="13" stroke={disk + '.55)'} />
        <ellipse cx="150" cy="102" rx="108" ry="9" stroke={disk + '.3)'} stroke-dasharray="2 4" />
        <path d="M70 102 A80 6 0 0 0 230 102" stroke={disk + '.85)'} stroke-width="1.3" />
      </g>
      <g fill="#fff" class="glow">
        <circle cx="14" cy="102" r="2" /><circle cx="286" cy="102" r="1.8" /><circle cx="230" cy="110" r="1.4" /><circle cx="64" cy="94" r="1.2" />
      </g>
    </svg>
  );
}

/**
 * A nebula: fractal noise, tinted and faded out at the edges. Rendered once, never animated.
 * `tone` picks the tint; the seed keeps each cloud's shape different but stable.
 */
export function Nebula({ id, tone, seed, class: cls }: { id: string; tone: 'violet' | 'teal' | 'rose'; seed: number; class: string }) {
  // Colour matrices that map noise to a dim, mostly transparent colour.
  const m = {
    violet: '0 0 0 0 0.38  0 0 0 0 0.36  0 0 0 0 0.98  0 0 0 2.6 -1.25',
    teal: '0 0 0 0 0.16  0 0 0 0 0.62  0 0 0 0 0.76  0 0 0 2.6 -1.25',
    rose: '0 0 0 0 0.86  0 0 0 0 0.38  0 0 0 0 0.66  0 0 0 2.6 -1.3',
  }[tone];
  return (
    <svg class={`sky-neb ${cls}`} aria-hidden="true" viewBox="0 0 600 400" preserveAspectRatio="none">
      <defs>
        <filter id={`${id}-f`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.0035 0.0075" numOctaves="4" seed={seed} />
          <feColorMatrix type="matrix" values={m.replace(/  /g, ' ')} />
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <radialGradient id={`${id}-g`} cx="50%" cy="50%" r="50%">
          <stop offset="0.25" stop-color="#fff" />
          <stop offset="1" stop-color="#000" />
        </radialGradient>
        <mask id={`${id}-m`}>
          <rect width="600" height="400" fill={`url(#${id}-g)`} />
        </mask>
      </defs>
      <rect width="600" height="400" filter={`url(#${id}-f)`} mask={`url(#${id}-m)`} />
    </svg>
  );
}

/** Small real constellations, drawn plainly: stars, and the lines between them. */
function Figure({ cls, w, h, stars, lines }: { cls: string; w: number; h: number; stars: [number, number, number][]; lines: string }) {
  return (
    <svg class={`sky-art sky-fig ${cls}`} aria-hidden="true" viewBox={`0 0 ${w} ${h}`} fill="none">
      <path d={lines} stroke={FAINT} stroke-width="1" />
      <g fill="#fff" class="glow">{stars.map(([x, y, r]) => <circle cx={x} cy={y} r={r} />)}</g>
    </svg>
  );
}

/** Cassiopeia, the W. */
export const Cassiopeia = () => (
  <Figure cls="sky-cas" w={180} h={90} stars={[[8, 30, 2.4], [52, 72, 2.8], [92, 38, 3], [134, 70, 2.4], [172, 14, 2.6]]} lines="M8 30L52 72L92 38L134 70L172 14" />
);

/** Lyra: Vega, and the small parallelogram below it. */
export const Lyra = () => (
  <Figure cls="sky-lyr" w={90} h={130} stars={[[30, 10, 3.6], [44, 40, 1.8], [24, 44, 1.6], [34, 78, 2], [62, 70, 2.2], [50, 118, 1.8]]} lines="M30 10L44 40L24 44L30 10M44 40L62 70L50 118M24 44L34 78L62 70" />
);

/** Cygnus, the Northern Cross. */
export const Cygnus = () => (
  <Figure cls="sky-cyg" w={170} h={190} stars={[[90, 8, 3.4], [86, 70, 2.6], [22, 52, 2.2], [150, 96, 2.2], [80, 128, 2], [70, 182, 2.8], [44, 58, 1.4]]} lines="M90 8L86 70L80 128L70 182M22 52L44 58L86 70L150 96" />
);

/** A distant spiral galaxy: two arms of dots, tilted. */
export function Galaxy({ cls }: { cls: string }) {
  const dots: [number, number, number][] = [];
  for (let arm = 0; arm < 2; arm++) {
    for (let i = 1; i < 26; i++) {
      const t = i / 25;
      const a = arm * Math.PI + t * Math.PI * 2.3;
      const r = 4 + t * 52;
      dots.push([60 + Math.cos(a) * r, 60 + Math.sin(a) * r, 0.5 + (1 - t) * 1.1]);
    }
  }
  return (
    <svg class={`sky-art sky-gal ${cls}`} aria-hidden="true" viewBox="0 0 120 120" fill="none">
      <g transform="rotate(-28 60 60) scale(1 .42) translate(0 82)">
        <circle cx="60" cy="60" r="9" fill="rgba(220,228,255,.22)" />
        <circle cx="60" cy="60" r="3" fill="#fff" class="glow" />
        <g fill="rgba(225,232,255,.75)">{dots.map(([x, y, r]) => <circle cx={x} cy={y} r={r} />)}</g>
      </g>
    </svg>
  );
}
