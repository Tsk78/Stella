import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { searchItems, type SearchHit } from '../core/search';
import { send, type SearchEntry } from '../lib/messages';
import { Favicon, SearchIcon } from './icons';
import { DOT, hostLabel, isMac, plural } from './format';
import { Menu, useMenu, type MenuEntry } from './Menu';

const SECTION: Record<SearchEntry['kind'], string> = { tab: 'Open tabs', parked: 'Parked', archived: 'Saved' };

function Highlight({ text, ranges }: { text: string; ranges: [number, number][] }) {
  if (!ranges.length) return <>{text}</>;
  const out: preact.ComponentChildren[] = [];
  let i = 0;
  ranges.forEach(([a, b], k) => {
    if (a > i) out.push(text.slice(i, a));
    out.push(<mark key={k}>{text.slice(a, b)}</mark>);
    i = b;
  });
  if (i < text.length) out.push(text.slice(i));
  return <>{out}</>;
}

export interface SearchProps {
  onClose?: () => void;
  /** Called after a result opens. Pages close themselves; the new tab page stays. */
  onOpened?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  /** Show results only once there is a query (new tab page). */
  quietWhenEmpty?: boolean;
  shortcut?: string;
  compact?: boolean;
  onQueryChange?: (q: string) => void;
}

export function Search({ onClose, onOpened, placeholder = 'Search tabs, groups, notes', autoFocus = true, quietWhenEmpty, shortcut, compact, onQueryChange }: SearchProps) {
  const [entries, setEntries] = useState<SearchEntry[]>([]);
  const [all, setAll] = useState(false);
  const [rev, setRev] = useState(0);
  const [menu, openMenu, closeMenu] = useMenu();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    send({ type: 'searchData', allProfiles: all }).then(setEntries).catch(() => setEntries([]));
  }, [all, rev]);
  useEffect(() => {
    if (autoFocus) setTimeout(() => input.current?.focus(), 0);
  }, [autoFocus]);

  const hits = useMemo(() => {
    const h = searchItems(entries, q, 40);
    // Keep sections together, in the order open > parked > saved, best first inside each.
    const order = { tab: 0, parked: 1, archived: 2 } as const;
    return [...h].sort((a, b) => order[a.item.kind] - order[b.item.kind] || b.score - a.score);
  }, [entries, q]);

  useEffect(() => setSel(0), [q, all]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const open = async (hit: SearchHit<SearchEntry> | undefined) => {
    if (!hit) return;
    await send({ type: 'openResult', entry: hit.item });
    onOpened?.();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, hits.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void open(hits[sel]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (q) {
        setQ('');
        onQueryChange?.('');
      } else onClose?.();
    }
    e.stopPropagation();
  };

  const showList = !(quietWhenEmpty && !q.trim());

  // Right-click on a result: open it, rename its group, or copy its link.
  const menuFor = (e: SearchEntry): MenuEntry[] => {
    const items: MenuEntry[] = [{ label: e.kind === 'tab' ? 'Go to tab' : e.kind === 'parked' ? 'Wake group' : 'Reopen', onSelect: () => void open({ item: e } as SearchHit<SearchEntry>) }];
    const gid = e.groupId;
    const title = e.kind === 'tab' ? e.group : e.groupTitle;
    if (gid != null && title) {
      items.push({
        label: e.kind === 'tab' ? `Rename ${title}` : 'Rename group',
        prompt: {
          placeholder: 'Group name',
          value: title,
          onSubmit: (t) => void send({ type: 'editGroup', groupId: gid, title: t }).then(() => setRev((r) => r + 1)),
        },
      });
    }
    if (e.kind === 'tab' && e.url) items.push({ label: 'Copy link', onSelect: () => void navigator.clipboard?.writeText(e.url).catch(() => undefined) });
    return items;
  };
  let lastKind = '';

  return (
    <>
    <div class={`st-search${compact ? ' st-compact' : ''}`} onKeyDown={onKey}>
      <label class="st-field">
        <SearchIcon size={compact ? 14 : 16} />
        <input
          ref={input}
          value={q}
          onInput={(e) => {
            const v = (e.target as HTMLInputElement).value;
            setQ(v);
            onQueryChange?.(v);
          }}
          placeholder={placeholder}
          aria-label="Search tabs, parked groups and notes"
          role="combobox"
          aria-expanded={showList}
          aria-controls="st-results"
          aria-activedescendant={hits[sel] ? `st-r-${sel}` : undefined}
          spellcheck={false}
          autocomplete="off"
        />
        {shortcut ? <span class="st-kbd">{shortcut}</span> : null}
      </label>
      {showList && (
        <>
          <div class="st-scope" role="radiogroup" aria-label="Search scope">
            <button type="button" role="radio" aria-checked={!all} onClick={() => setAll(false)}>This profile</button>
            <button type="button" role="radio" aria-checked={all} onClick={() => setAll(true)}>All</button>
          </div>
          <ul class="st-results" id="st-results" role="listbox" ref={list}>
            {hits.length === 0 && <li class="st-empty">{q ? 'Nothing matches. Try part of a title or a site.' : 'No tabs yet.'}</li>}
            {hits.map((h, i) => {
              const head = h.item.kind !== lastKind ? SECTION[h.item.kind] : null;
              lastKind = h.item.kind;
              const e = h.item;
              const meta =
                e.kind === 'tab'
                  ? e.group ?? 'Ungrouped'
                  : e.kind === 'parked'
                    ? `${plural(e.tabCount ?? 0, 'tab')} · wakes the group`
                    : `${plural(e.tabCount ?? 0, 'tab')}${e.profileName ? ' · ' + e.profileName : ''} · reopens`;
              return (
                <>
                  {head && <li class="st-head" role="presentation">{head}</li>}
                  <li
                    id={`st-r-${i}`}
                    role="option"
                    aria-selected={i === sel}
                    class={`st-row${e.groupColor ? ' st-row-g' : ''}`}
                    style={e.groupColor ? { '--gc': DOT[e.groupColor] } : undefined}
                    onMouseMove={() => setSel(i)}
                    onClick={() => void open(h)}
                    onContextMenu={(ev) => openMenu(ev, e.title, menuFor(e))}
                  >
                    {e.kind === 'tab' ? <Favicon url={e.favIconUrl} page={e.url} /> : <span class={`st-glyph st-${e.kind}`} aria-hidden="true" />}
                    <span class="st-main">
                      <span class="st-title"><Highlight text={e.title || hostLabel(e.url)} ranges={h.titleRanges} /></span>
                      <span class="st-meta">
                        {e.kind === 'tab' && e.group ? <span class="st-group">{meta}</span> : meta}
                        {e.kind === 'tab' && e.url ? <> · {hostLabel(e.url)}</> : null}
                      </span>
                      {h.matchedNote && e.note ? <span class="st-note">Note: {e.note}</span> : null}
                    </span>
                    {i === sel ? <span class="st-enter" aria-hidden="true">↵</span> : null}
                  </li>
                </>
              );
            })}
          </ul>
          <div class="st-foot">
            <span><b>↑↓</b> move</span>
            <span><b>↵</b> open</span>
            {onClose ? <span><b>esc</b> close</span> : null}
            <span class="st-foot-r">Matches titles, URLs and notes</span>
          </div>
        </>
      )}
    </div>
    {menu && <Menu at={menu} onClose={closeMenu} />}
    </>
  );
}

export const SEARCH_SHORTCUT = isMac ? '⌘⇧K' : 'Ctrl+Shift+K';
