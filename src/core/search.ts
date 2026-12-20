/** Fuzzy search over titles, URLs and notes, for quick search. */

export interface Match {
  score: number;
  /** [start, end) ranges in the text that matched, for highlighting. */
  ranges: [number, number][];
}

const WORD_BREAK = /[\s\-_/.·:|,()[\]]/;

/** Score how well `query` matches `text`. Null when it does not. Higher is better. */
export function fuzzyMatch(query: string, text: string): Match | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, ranges: [] };
  const t = text.toLowerCase();
  // Contiguous match. Prefer an occurrence at the start of a word over the first one.
  let idx = -1;
  for (let i = t.indexOf(q); i !== -1; i = t.indexOf(q, i + 1)) {
    if (idx === -1) idx = i;
    if (i === 0 || WORD_BREAK.test(t[i - 1])) {
      idx = i;
      break;
    }
  }
  if (idx !== -1) {
    const atWord = idx === 0 || WORD_BREAK.test(t[idx - 1]);
    return { score: 100 + (idx === 0 ? 30 : atWord ? 20 : 0) - Math.min(idx, 40) / 4 + (q.length / t.length) * 10, ranges: [[idx, idx + q.length]] };
  }
  // Every query word appears somewhere.
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    const ranges: [number, number][] = [];
    for (const w of words) {
      const i = t.indexOf(w);
      if (i === -1) {
        ranges.length = 0;
        break;
      }
      ranges.push([i, i + w.length]);
    }
    if (ranges.length === words.length) return { score: 70 - ranges[0][0] / 10, ranges: ranges.sort((a, b) => a[0] - b[0]) };
  }
  // Initials and word starts, like "gd" for Google Docs or "ghstl" for GitHub · stella.
  // Each new word must be entered at its first letter; letters scattered across the middles
  // of other words don't count.
  let score = 0;
  let ti = 0;
  let prev = -2;
  const ranges: [number, number][] = [];
  for (const ch of q.replace(/\s+/g, '')) {
    if (prev >= 0 && t[prev + 1] === ch) {
      score += 3;
      ranges[ranges.length - 1][1] = prev + 2;
      prev += 1;
      ti = prev + 1;
      continue;
    }
    let found = -1;
    for (let i = t.indexOf(ch, ti); i !== -1; i = t.indexOf(ch, i + 1)) {
      const wordStart = i === 0 || WORD_BREAK.test(t[i - 1]);
      // Inside the word the last letter matched in, a skip is fine ("gh" in "github").
      const sameWord = prev >= 0 && !WORD_BREAK.test(t.slice(prev, i + 1));
      if (wordStart || sameWord) {
        found = i;
        break;
      }
    }
    if (found === -1) return null;
    score += 2 - Math.min(found - ti, 30) * 0.1;
    ranges.push([found, found + 1]);
    prev = found;
    ti = found + 1;
  }
  return { score: 20 + score, ranges };
}

export interface SearchItem {
  key: string;
  kind: 'tab' | 'parked' | 'archived';
  title: string;
  url: string;
  note?: string;
  group?: string;
}

export interface SearchHit<T extends SearchItem = SearchItem> {
  item: T;
  score: number;
  titleRanges: [number, number][];
  matchedNote: boolean;
}

const KIND_BONUS: Record<SearchItem['kind'], number> = { tab: 6, parked: 2, archived: 0 };

export function searchItems<T extends SearchItem>(items: T[], query: string, limit = 30): SearchHit<T>[] {
  if (!query.trim()) {
    return items.slice(0, limit).map((item) => ({ item, score: 0, titleRanges: [], matchedNote: false }));
  }
  const hits: SearchHit<T>[] = [];
  for (const item of items) {
    const title = fuzzyMatch(query, item.title);
    const url = fuzzyMatch(query, item.url.replace(/^https?:\/\/(www\.)?/, ''));
    const note = item.note ? fuzzyMatch(query, item.note) : null;
    const group = item.group ? fuzzyMatch(query, item.group) : null;
    const best = Math.max(title?.score ?? -1, (url?.score ?? -1) * 0.7, (note?.score ?? -1) * 0.6, (group?.score ?? -1) * 0.5);
    if (best < 0) continue;
    hits.push({
      item,
      score: best + KIND_BONUS[item.kind],
      titleRanges: title?.ranges ?? [],
      matchedNote: !!note && (note.score * 0.6 >= best - 0.001),
    });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
