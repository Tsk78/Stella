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
  const idx = t.indexOf(q);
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
  // Subsequence, rewarding letters that start words and runs of adjacent letters.
  let score = 0;
  let ti = 0;
  let prev = -2;
  const ranges: [number, number][] = [];
  for (const ch of q.replace(/\s+/g, '')) {
    const found = t.indexOf(ch, ti);
    if (found === -1) return null;
    if (found === prev + 1) {
      score += 3;
      ranges[ranges.length - 1][1] = found + 1;
    } else {
      score += found === 0 || WORD_BREAK.test(t[found - 1]) ? 2 : 0;
      score -= Math.min(found - ti, 10) * 0.3;
      ranges.push([found, found + 1]);
    }
    prev = found;
    ti = found + 1;
  }
  if (ranges.length > Math.max(3, Math.ceil(q.length * 0.8))) return null; // too scattered to be useful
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
