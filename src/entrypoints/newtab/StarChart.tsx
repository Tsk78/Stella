import { chartRows, starSize, type ChartTab } from '../../core/starChart';
import { timeAgo } from '../../ui/format';
import { hostOf } from '../../ui/tabActions';

/**
 * The last group as a star chart: one star per tab on a dashed line, newest first. Stars shrink
 * as tabs go unvisited. Tabs that share a long title start sit under that start, shown once.
 * Every row is a button: click goes to the tab, right-click opens the tab menu.
 */
export function StarChart({ tabs, max = 7, revealed, onPick, onMenu }: {
  tabs: ChartTab[];
  max?: number;
  revealed: boolean;
  onPick: (id: number) => void;
  onMenu: (e: MouseEvent, id: number) => void;
}) {
  const now = Date.now();
  const rows = chartRows(tabs);
  const newest = rows[0] ? (rows[0].kind === 'tab' ? rows[0].tab.id : rows[0].tabs[0].tab.id) : -1;
  // A group that is all one site doesn't need the site on every row.
  const oneSite = new Set(tabs.map((t) => hostOf(t.url))).size <= 1;
  const site = (url: string) => (oneSite ? '' : hostOf(url));
  let left = max;
  let i = 0;

  const star = (t: ChartTab, label: string, sub: boolean) => {
    const seen = t.lastAccessed;
    const size = seen ? starSize(now - seen) : 5;
    const host = site(t.url);
    const meta = [!sub && host, seen ? timeAgo(seen, now) : ''].filter(Boolean).join(' · ');
    return (
      <li style={{ '--i': i++ }}>
        <button
          class={`sc-row${t.id === newest ? ' sc-new' : ''}${sub ? ' sc-sub' : ''}`}
          onClick={(e) => { e.stopPropagation(); onPick(t.id); }}
          onContextMenu={(e) => onMenu(e, t.id)}
          title={t.title}
        >
          <span class="sc-mark" aria-hidden="true">
            <span class="sc-star" style={{ width: `${size}px`, height: `${size}px`, opacity: 0.45 + (size - 5) / 12.7 }} />
          </span>
          <span class="sc-text">
            <span class="sc-title">{label}</span>
            {meta && <span class="sc-meta">{meta}</span>}
          </span>
        </button>
      </li>
    );
  };

  const out = [];
  for (const r of rows) {
    if (left <= 0) break;
    if (r.kind === 'tab') {
      out.push(star(r.tab, r.label, false));
      left--;
      continue;
    }
    const first = r.tabs[0].tab;
    const shown = r.tabs.slice(0, Math.max(1, left));
    left -= shown.length;
    out.push(
      <li class="sc-cluster" style={{ '--i': i++ }}>
        <button
          class="sc-row sc-head"
          onClick={(e) => { e.stopPropagation(); onPick(first.id); }}
          onContextMenu={(e) => onMenu(e, first.id)}
          title={`${r.prefix}. Go to the newest of ${r.tabs.length}`}
        >
          <span class="sc-mark" aria-hidden="true"><span class="sc-ring" /></span>
          <span class="sc-text">
            <span class="sc-title">{r.prefix}</span>
            <span class="sc-meta">{[site(first.url), `${r.tabs.length} tabs`].filter(Boolean).join(' · ')}</span>
          </span>
        </button>
        <ul>{shown.map((x) => star(x.tab, x.label, true))}</ul>
      </li>,
    );
  }

  return <ul class={`sc${revealed ? ' sc-in' : ''}`}>{out}</ul>;
}
