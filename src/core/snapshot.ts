/**
 * The JSON file format. Used for snapshots, the interim sync file and export.
 * Import also reads OneTab text exports and Session Buddy style JSON.
 */
import type { GroupColor, Rule, Settings } from './types';

export interface SavedTab {
  url: string;
  title: string;
  pinned?: boolean;
}

export interface SavedGroup {
  title: string;
  color?: GroupColor;
  parked?: boolean;
  note?: string;
  tabs: SavedTab[];
}

export interface SavedWindow {
  groups: SavedGroup[];
  ungrouped: SavedTab[];
}

export interface StoredGroup extends SavedGroup {
  id: string;
  archivedAt: number;
  source: 'archive' | 'import';
}

export interface StellaFile {
  app: 'stella';
  version: 1;
  savedAt: string;
  profile: { id: string; name: string };
  windows: SavedWindow[];
  archived: StoredGroup[];
  rules: Rule[];
  settings: Settings;
}

export function isStellaFile(x: unknown): x is StellaFile {
  return !!x && typeof x === 'object' && (x as StellaFile).app === 'stella' && Array.isArray((x as StellaFile).windows);
}

export interface ImportedGroup {
  title: string;
  tabs: SavedTab[];
  note?: string;
}

const isHttp = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u);

/** OneTab export: one "url | title" per line, a blank line between groups. */
export function parseOneTab(text: string): ImportedGroup[] {
  const groups: ImportedGroup[] = [];
  let current: SavedTab[] = [];
  const flush = () => {
    if (current.length) groups.push({ title: `OneTab ${groups.length + 1}`, tabs: current });
    current = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const bar = line.indexOf(' | ');
    const url = bar === -1 ? line : line.slice(0, bar);
    if (!isHttp(url)) continue;
    current.push({ url, title: bar === -1 ? url : line.slice(bar + 3).trim() || url });
  }
  flush();
  return groups;
}

/** Walks any JSON and collects objects that look like tabs. Covers Session Buddy and similar exports. */
function collectTabs(node: unknown, groups: ImportedGroup[], titleHint: string): void {
  if (Array.isArray(node)) {
    const tabs = node.filter((x) => x && typeof x === 'object' && isHttp((x as { url?: unknown }).url)) as { url: string; title?: string }[];
    if (tabs.length) {
      groups.push({ title: titleHint || `Imported ${groups.length + 1}`, tabs: tabs.map((t) => ({ url: t.url, title: t.title || t.url })) });
    }
    for (const x of node) if (x && typeof x === 'object' && !isHttp((x as { url?: unknown }).url)) collectTabs(x, groups, titleHint);
    return;
  }
  if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const hint = typeof obj.title === 'string' ? obj.title : typeof obj.name === 'string' ? obj.name : titleHint;
    for (const v of Object.values(obj)) if (v && typeof v === 'object') collectTabs(v, groups, hint);
  }
}

export function parseImport(text: string): ImportedGroup[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let data: unknown;
    try {
      data = JSON.parse(trimmed);
    } catch {
      return [];
    }
    if (isStellaFile(data)) {
      const out: ImportedGroup[] = [];
      for (const w of data.windows) {
        for (const g of w.groups) out.push({ title: g.title || 'Untitled group', tabs: g.tabs, note: g.note });
        if (w.ungrouped.length) out.push({ title: 'Ungrouped', tabs: w.ungrouped });
      }
      for (const g of data.archived ?? []) out.push({ title: g.title, tabs: g.tabs, note: g.note });
      return out.filter((g) => g.tabs.length);
    }
    const groups: ImportedGroup[] = [];
    collectTabs(data, groups, '');
    return groups;
  }
  return parseOneTab(trimmed);
}
