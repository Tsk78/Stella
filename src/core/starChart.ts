/**
 * The "last group" star chart on the new tab: tabs listed newest first, with tabs that share a
 * long title start (chapters of one novel, issues of one repo) folded under that start once.
 */

export interface ChartTab {
  id: number;
  title: string;
  url: string;
  lastAccessed?: number;
}

export type ChartRow<T extends ChartTab = ChartTab> =
  | { kind: 'tab'; tab: T; label: string }
  /** A shared title start. `tabs` follow it, each labelled with only the part that differs. */
  | { kind: 'cluster'; prefix: string; tabs: { tab: T; label: string }[] };

// Characters that join a title to its site name or chapter: "Novel · Ch. 2", "Issue - GitHub".
const EDGE_START = /^[\s·•|:\-–—/,]+/;
const EDGE_END = /[\s·•|:\-–—/,]+$/;

/** Words with the separators that follow them kept, so a prefix can be cut back to a word end. */
function words(s: string): string[] {
  return s.match(/[^\s·•|:\-–—/,]+[\s·•|:\-–—/,]*/g) ?? [];
}

/** The longest run of whole words two titles start with. */
export function sharedStart(a: string, b: string): string {
  const wa = words(a);
  const wb = words(b);
  let out = '';
  for (let i = 0; i < Math.min(wa.length, wb.length); i++) {
    if (wa[i].replace(EDGE_END, '') !== wb[i].replace(EDGE_END, '')) break;
    out += wa[i];
  }
  return out;
}

/** A shared start worth folding: three words or more, at least 12 letters, something left over. */
function worthFolding(prefix: string, titles: string[]): boolean {
  const core = prefix.replace(EDGE_END, '');
  if (core.length < 12 || words(core).length < 3) return false;
  return titles.every((t) => t.slice(prefix.length).replace(EDGE_START, '').trim().length > 0);
}

/** A site name every title in the cluster ends with (" - GitHub", " | Webnovel"). */
function sharedEnd(titles: string[]): string {
  const rev = (s: string) => [...s].reverse().join('');
  let end = rev(sharedStart(rev(titles[0]), rev(titles[1] ?? titles[0])));
  for (const t of titles.slice(2)) end = rev(sharedStart(rev(end), rev(t)));
  // Only a real site suffix: it must start at a separator and leave each title something.
  const m = end.match(/\s[·•|\-–—]\s.*$/);
  return m ? m[0] : '';
}

const tidy = (s: string) => s.replace(EDGE_START, '').replace(EDGE_END, '').trim();

/**
 * Rows for the chart, newest first. A cluster sits where its newest tab would be; its tabs keep
 * newest-first order inside it.
 */
export function chartRows<T extends ChartTab>(tabs: T[]): ChartRow<T>[] {
  const sorted = [...tabs].sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
  const used = new Set<number>();
  const rows: ChartRow<T>[] = [];
  for (const t of sorted) {
    if (used.has(t.id)) continue;
    used.add(t.id);
    const title = t.title || t.url;
    let prefix = '';
    const mates: T[] = [];
    for (const o of sorted) {
      if (used.has(o.id)) continue;
      const p = sharedStart(prefix || title, o.title || o.url);
      if (worthFolding(p, [title, o.title || o.url, ...mates.map((m) => m.title || m.url)])) {
        prefix = p;
        mates.push(o);
      }
    }
    if (!mates.length) {
      rows.push({ kind: 'tab', tab: t, label: title });
      continue;
    }
    mates.forEach((m) => used.add(m.id));
    const members = [t, ...mates];
    const titles = members.map((m) => m.title || m.url);
    // "Ch. 212", "Part 3", "#41": a number keeps the word in front of it.
    if (titles.every((x) => /^\s*\d/.test(x.slice(prefix.length)))) {
      const ws = words(prefix);
      const last = ws[ws.length - 1] ?? '';
      if (ws.length > 3 && last.replace(EDGE_END, '').length <= 8) prefix = prefix.slice(0, -last.length);
    }
    const end = sharedEnd(titles.map((x) => x.slice(prefix.length)));
    rows.push({
      kind: 'cluster',
      prefix: tidy(prefix),
      tabs: members.map((m, i) => {
        let rest = titles[i].slice(prefix.length);
        if (end && rest.endsWith(end) && rest.length > end.length) rest = rest.slice(0, -end.length);
        return { tab: m, label: tidy(rest) || titles[i] };
      }),
    });
  }
  return rows;
}

/**
 * Star size in px for a tab last seen `ageMs` ago: 12 when fresh, shrinking on a log scale to 5
 * at eight hours. Recent minutes matter more than the difference between five and six hours.
 */
export function starSize(ageMs: number): number {
  const min = Math.max(0, ageMs / 60_000);
  const k = Math.min(1, Math.log10(1 + min) / Math.log10(1 + 480));
  return Math.round((12 - 7 * k) * 2) / 2;
}
