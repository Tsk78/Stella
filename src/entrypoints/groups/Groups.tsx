import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { send, type GroupView, type MoveTarget } from '../../lib/messages';
import { age, DOT, plural, timeAgo } from '../../ui/format';
import { useOverview } from '../../ui/hooks';
import { Favicon, Mark, SearchIcon } from '../../ui/icons';
import { Menu, useMenu, type MenuEntry } from '../../ui/Menu';
import { groupMenu, hostOf, move, openPage, parkedTab, tabMenu, type TabRef } from '../../ui/tabActions';
import { More } from '../popup/GroupDetail';

type Row = TabRef & { favIconUrl?: string };
type Drop = number | 'new' | 'loose';
const CAP = 8;

/**
 * Every group on one page, Toby style: drag tabs between groups, right-click for the rest.
 * Cmd/Ctrl-click picks several tabs, Shift-click a run of them, and they move together.
 */
export function Groups() {
  const [data] = useOverview();
  const [menu, openMenu, closeMenu] = useMenu();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number[] | null>(null);
  const [over, setOver] = useState<Drop | null>(null);
  const [flash, setFlash] = useState<Set<number>>(new Set());
  const [renaming, setRenaming] = useState<number | null>(null);
  const [naming, setNaming] = useState<number[] | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const chip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !menu) setPicked(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  if (!data) return null;

  const open = data.groups.filter((g) => !g.parked).sort((a, b) => b.lastUsed - a.lastUsed);
  const parked = data.groups.filter((g) => g.parked).sort((a, b) => (b.parkedAt ?? 0) - (a.parkedAt ?? 0));
  const windows = new Set([...data.groups.map((g) => g.windowId), ...data.loose.map((t) => t.windowId)]);
  const winLabel = (id: number) => (windows.size > 1 ? `Window ${[...windows].sort((a, b) => a - b).indexOf(id) + 1}` : '');
  const needle = q.trim().toLowerCase();
  const matches = (t: Row) => !needle || t.title.toLowerCase().includes(needle) || t.url.toLowerCase().includes(needle);
  const show = (g: GroupView) => (needle && g.title.toLowerCase().includes(needle) ? g.tabs : g.tabs.filter(matches));
  const openTabs = data.groups.reduce((n, g) => n + g.tabs.filter((t) => t.id > 0).length, 0) + data.loose.length;

  const doMove = async (ids: number[], to: MoveTarget) => {
    setPicked(new Set());
    await move(ids, to);
    setFlash(new Set(ids));
    setTimeout(() => setFlash(new Set()), 1000);
  };

  const dropOn = (target: Drop) => {
    const ids = dragging;
    setDragging(null);
    setOver(null);
    if (!ids?.length) return;
    if (target === 'new') return setNaming(ids);
    void doMove(ids, target === 'loose' ? { ungroup: true } : { groupId: target });
  };

  const pick = (e: MouseEvent, t: Row, list: Row[]) => {
    const next = new Set(picked);
    if (e.shiftKey && anchor != null) {
      const a = list.findIndex((x) => x.id === anchor);
      const b = list.findIndex((x) => x.id === t.id);
      if (a >= 0 && b >= 0) for (const x of list.slice(Math.min(a, b), Math.max(a, b) + 1)) if (x.id > 0) next.add(x.id);
    } else if (next.has(t.id)) next.delete(t.id);
    else next.add(t.id);
    setAnchor(t.id);
    setPicked(next);
  };

  const startDrag = (e: DragEvent, t: Row) => {
    const ids = picked.has(t.id) ? [...picked] : [t.id];
    setDragging(ids);
    const dt = e.dataTransfer!;
    dt.effectAllowed = 'move';
    dt.setData('text/uri-list', t.url);
    dt.setData('text/plain', t.url);
    if (chip.current) {
      chip.current.textContent = ids.length === 1 ? t.title || hostOf(t.url) : `${ids.length} tabs`;
      dt.setDragImage(chip.current, 12, 14);
    }
  };

  const dropProps = (target: Drop, own?: number) => ({
    onDragOver: (e: DragEvent) => {
      if (!dragging || target === own) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'move';
      if (over !== target) setOver(target);
    },
    onDragLeave: (e: DragEvent) => {
      if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver((o) => (o === target ? null : o));
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      dropOn(target);
    },
  });

  const rows = (list: Row[], groupId: number | null) => {
    const asleep = groupId != null && !!data.groups.find((g) => g.id === groupId)?.parked;
    return list.map((t) => {
      const live = t.id > 0;
      const items = () => (picked.size > 1 && picked.has(t.id) ? pickedMenu() : tabMenu(t, data, groupId));
      return (
        <li
          class={`gp-row${picked.has(t.id) ? ' picked' : ''}${flash.has(t.id) ? ' flash' : ''}${dragging?.includes(t.id) ? ' lifted' : ''}${live ? '' : ' stored'}`}
          draggable={live}
          onDragStart={(e) => startDrag(e, t)}
          onDragEnd={() => { setDragging(null); setOver(null); }}
          onContextMenu={(e) => openMenu(e, t.title, items())}
        >
          <button
            class="gp-row-main"
            title={asleep ? `Wake just this tab: ${t.url}` : t.url}
            onClick={(e) => {
              if (live && (e.metaKey || e.ctrlKey || e.shiftKey)) return pick(e, t, list);
              if (picked.size) return setPicked(new Set());
              // In a parked group, a click wakes just that tab.
              if (asleep) return void parkedTab(groupId!, t.id, 'wake');
              void send({ type: 'focusTab', tabId: t.id });
            }}
          >
            <Favicon url={t.favIconUrl} page={t.url} size={16} />
            <span class="truncate gp-row-title">{t.title || hostOf(t.url)}</span>
            {hostOf(t.url) && <span class="truncate gp-row-host">{hostOf(t.url)}</span>}
            {live && t.discarded && <span class="gp-asleep">Asleep</span>}
          </button>
          {asleep && (
            <button class="btn-ghost gp-row-x" aria-label={`Remove ${t.title} from parked`} title="Remove from parked" onClick={() => void parkedTab(groupId!, t.id, 'remove')}>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" /></svg>
            </button>
          )}
          <button class="btn-ghost gp-row-more" aria-label={`More for ${t.title}`} aria-haspopup="menu" onClick={(e) => openMenu(e, t.title, items())}>
            <More size={14} />
          </button>
        </li>
      );
    });
  };

  const pickedMenu = (): MenuEntry[] => {
    const ids = [...picked];
    return [
      {
        label: `Move ${ids.length} tabs to`,
        submenu: [
          ...open.map((g) => ({ label: g.title, dot: DOT[g.color], hint: String(g.tabCount), onSelect: () => void doMove(ids, { groupId: g.id }) })),
          'sep',
          { label: 'New group…', prompt: { placeholder: 'Name the new group', onSubmit: (name: string) => void doMove(ids, { newGroup: name }) } },
        ],
      },
      { label: 'Take out of groups', onSelect: () => void doMove(ids, { ungroup: true }) },
      ...(data.caps.discard ? [{ label: 'Sleep tabs', onSelect: () => void send({ type: 'sleepTabs', tabIds: ids }) } as MenuEntry] : []),
      'sep',
      { label: `Close ${ids.length} tabs`, danger: true, onSelect: () => { setPicked(new Set()); void send({ type: 'closeTabs', tabIds: ids }); } },
    ];
  };

  const card = (g: GroupView) => {
    const list = show(g);
    if (needle && !list.length) return null;
    // Long groups fold, so one big group does not push the rest off the page. A filter unfolds.
    const long = !needle && list.length > CAP + 2;
    const more = (e: MouseEvent) =>
      openMenu(e, g.title, groupMenu(g, { onPark: () => void send({ type: 'park', groupId: g.id }) }));
    return (
      <article
        class={`gp-card${g.parked ? ' gp-parked' : ''}${over === g.id ? ' over' : ''}`}
        aria-label={g.title}
        {...(g.parked ? {} : dropProps(g.id, dragging && g.tabs.some((t) => dragging.includes(t.id)) && dragging.every((id) => g.tabs.some((t) => t.id === id)) ? g.id : undefined))}
      >
        <header class="gp-card-head" onContextMenu={more}>
          <span class={`dot${g.parked ? ' gp-ring' : ''}`} style={g.parked ? { borderColor: DOT[g.color] } : { background: DOT[g.color] }} />
          {renaming === g.id ? (
            <input
              class="input gp-rename"
              aria-label="Group name"
              value={g.title}
              autoFocus
              onFocus={(e) => (e.target as HTMLInputElement).select()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); }
              }}
              onBlur={(e) => {
                const v = (e.target as HTMLInputElement).value.trim();
                setRenaming(null);
                if (v && v !== g.title) void send({ type: 'editGroup', groupId: g.id, title: v });
              }}
            />
          ) : (
            <h3 class="gp-card-title" onDblClick={() => setRenaming(g.id)} title="Double-click to rename">{g.title}</h3>
          )}
          <span class="gp-count">{g.tabCount}</span>
          <button class="btn-ghost gp-more" aria-label={`More for ${g.title}`} aria-haspopup="menu" onClick={more}>
            <More size={14} />
          </button>
        </header>
        <p class="gp-card-meta">
          {g.parked ? `Parked ${g.parkedAt ? age(g.parkedAt) : ''} ago` : `Used ${timeAgo(g.lastUsed)}`}
          {winLabel(g.windowId) && ` · ${winLabel(g.windowId)}`}
        </p>
        {g.note && <p class="gp-note">{g.note}</p>}
        <ul class="gp-rows">{rows(long && !expanded.has(g.id) ? list.slice(0, CAP) : list, g.id)}</ul>
        {long && (
          <button class="gp-showmore" onClick={() => setExpanded((x) => { const n = new Set(x); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}>
            {expanded.has(g.id) ? 'Show fewer' : `Show ${list.length - CAP} more`}
          </button>
        )}
        {g.parked && (
          <div class="gp-card-foot">
            <button class="btn btn-sm" onClick={() => void send({ type: 'wake', groupId: g.id })}>Wake all {plural(g.tabCount, 'tab')}</button>
          </div>
        )}
      </article>
    );
  };

  const loose = data.loose.filter(matches);
  const hits = needle ? data.groups.reduce((n, g) => n + show(g).length, 0) + loose.length : 0;

  return (
    <div class="gp" onDragEnd={() => { setDragging(null); setOver(null); }}>
      <nav class="gp-nav" aria-label="Stella">
        <div class="gp-brand"><Mark /> Stella</div>
        <a href="#open">Open groups <span>{open.length}</span></a>
        <a href="#loose">Not in a group <span>{data.loose.length}</span></a>
        {parked.length > 0 && <a href="#parked">Parked <span>{parked.length}</span></a>}
        <div class="gp-nav-sep" />
        <button class="gp-nav-b" onClick={() => void openPage('review')}>Weekly review {data.reviewCount > 0 && <span>{data.reviewCount}</span>}</button>
        <button class="gp-nav-b" onClick={() => void browser.runtime.openOptionsPage()}>Settings and rules</button>
        <p class="gp-nav-foot">Profile: {data.profile.name}</p>
      </nav>

      <main class="gp-main">
        <header class="gp-head">
          <div>
            <h1>Groups</h1>
            <p class="muted">
              {plural(openTabs, 'open tab')} in {plural(open.length, 'group')}
              {parked.length ? `, ${parked.length} parked` : ''}. Drag tabs between groups, or right-click one.
            </p>
          </div>
          <label class="gp-filter">
            <SearchIcon size={14} />
            <input type="search" placeholder="Filter tabs" aria-label="Filter tabs" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
            {needle && <span class="gp-hits">{hits}</span>}
          </label>
        </header>

        <section id="open" aria-label="Open groups">
          <div class="gp-board">
            {open.map(card)}
            {!needle && (
              <div class={`gp-new${over === 'new' ? ' over' : ''}${dragging ? ' live' : ''}`} {...dropProps('new')}>
                {naming ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = (e.currentTarget.elements.namedItem('n') as HTMLInputElement).value.trim() || 'New group';
                      const ids = naming;
                      setNaming(null);
                      void doMove(ids, { newGroup: v });
                    }}
                  >
                    <label class="lbl" for="gp-newname">Name the group for {plural(naming.length, 'tab')}</label>
                    <input id="gp-newname" name="n" class="input" autoFocus placeholder="Thesis, chapter 3" onKeyDown={(e) => e.key === 'Escape' && setNaming(null)} />
                    <div class="gp-new-actions">
                      <button class="btn-p" type="submit" style={{ height: 30 }}>Start group</button>
                      <button class="btn" type="button" style={{ height: 30 }} onClick={() => setNaming(null)}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <p>Drop tabs here to start a new group</p>
                )}
              </div>
            )}
          </div>
          {!open.length && !needle && <p class="muted gp-empty">No groups yet. Sort now in the toolbar popup makes them from your open tabs, or drag tabs onto the box above.</p>}
        </section>

        <section id="loose" aria-label="Not in a group">
          <h2 class="gp-h2">Not in a group</h2>
          <div class={`gp-card gp-loose${over === 'loose' ? ' over' : ''}`} {...dropProps('loose')}>
            {loose.length ? <ul class="gp-rows gp-rows-wide">{rows(loose, null)}</ul> : <p class="muted gp-empty-in">{needle ? 'No loose tabs match.' : 'Every tab is in a group. Drop one here to take it out.'}</p>}
          </div>
        </section>

        {parked.length > 0 && (
          <section id="parked" aria-label="Parked groups">
            <h2 class="gp-h2">Parked</h2>
            <p class="muted gp-lede">Parked groups use no memory. Wake one to open its tabs again.</p>
            <div class="gp-board">{parked.map(card)}</div>
          </section>
        )}
      </main>

      {picked.size > 0 && (
        <div class="gp-bar" role="toolbar" aria-label="Selected tabs">
          <span>{plural(picked.size, 'tab')} selected</span>
          <button class="btn btn-sm" onClick={(e) => openMenu(e, 'Selected tabs', pickedMenu())}>Move or close</button>
          <button class="btn-ghost gp-bar-x" onClick={() => setPicked(new Set())}>Clear</button>
        </div>
      )}
      <div ref={chip} class="gp-chip" aria-hidden="true" />
      {menu && <Menu at={menu} onClose={closeMenu} />}
    </div>
  );
}
