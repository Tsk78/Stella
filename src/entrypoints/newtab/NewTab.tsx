import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { send, type GroupView, type Overview, type WorkingSetView } from '../../lib/messages';
import { syncStatus, resumeSync, type SyncStatus } from '../../lib/fileSync';
import { Search, SEARCH_SHORTCUT } from '../../ui/Search';
import { age, DOT, plural, timeAgo } from '../../ui/format';
import { useOverview } from '../../ui/hooks';
import { Anchor, Atom, BlackHole, Cassiopeia, Compass, Constellation, Cygnus, Galaxy, Lyra, Nebula } from './Sky';
import { WORDMARK } from './wordmark';
import { Menu, useMenu } from '../../ui/Menu';
import { groupMenu, hostOf, openPage, parkedTab, tabMenu } from '../../ui/tabActions';
import { Favicon } from '../../ui/icons';

type GroupMenu = (e: MouseEvent, g?: GroupView) => void;

const DRAW_MS = 950;
/** The wordmark's outlines, one per subpath, drawn one after another. */
const PARTS = WORDMARK.d.split(/(?=M)/).filter(Boolean);

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function NewTab() {
  const [data] = useOverview();
  const [revealed, setRevealed] = useState(false);
  const below = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = () => {
      if (el.scrollTop > 24) setRevealed(true);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  const reveal = () => {
    setRevealed(true);
    below.current?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' });
  };

  if (data && !data.settings.newTabPage) return <PlainPage />;

  return (
    <div
      class="sky"
      ref={scroller}
      onClick={(e) => {
        const t = e.target as HTMLElement;
        if (!revealed && !t.closest('.nt-search, a, button, input')) reveal();
      }}
    >
      <div class="sky-band" aria-hidden="true" />
      <section class="nt-hero">
        <Nebula id="n1" tone="violet" seed={7} class="neb-a" />
        <Nebula id="n2" tone="teal" seed={23} class="neb-b" />
        <Nebula id="n3" tone="rose" seed={41} class="neb-c" />
        <Atom />
        <Compass />
        <Anchor />
        <BlackHole />
        <Cassiopeia />
        <Lyra />
        <Galaxy cls="gal-a" />
        <div class="nt-brand">
          <Wordmark />
        </div>
        <div class="nt-search st-dark">
          <Search quietWhenEmpty placeholder="Search" shortcut={SEARCH_SHORTCUT} />
        </div>
        <button class={`nt-cue${revealed ? ' gone' : ''}`} onClick={reveal}>
          Scroll or click anywhere for your tabs
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
            <path d="M3 4.5l3 3 3-3" />
          </svg>
        </button>
      </section>
      <section ref={below} class={`nt-below reveal${revealed ? '' : ' hide'}`} aria-label="Your tabs">
        <Nebula id="n4" tone="violet" seed={88} class="neb-d" />
        <Cygnus />
        <Galaxy cls="gal-b" />
        {data ? <Below data={data} revealed={revealed} /> : null}
      </section>
    </div>
  );
}

/**
 * "Stella" written out in script. The full draw plays on the first new tab of a browser
 * session only; later tabs show it finished, so opening many tabs never drags. It never
 * holds up the search field, which has focus from the start.
 */
function Wordmark() {
  const [mode, setMode] = useState<'wait' | 'draw' | 'done'>('wait');
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (reduced()) return setMode('done');
    browser.storage.session
      .get('drewWordmark')
      .then(({ drewWordmark }) => {
        setMode(drewWordmark ? 'done' : 'draw');
        if (!drewWordmark) void browser.storage.session.set({ drewWordmark: true });
      })
      .catch(() => setMode('done'));
  }, []);
  // One pen moving at an eased pace through every outline in order, so the long sweep of
  // the S takes longer than the dot of the e. Times come from each outline's real length.
  useLayoutEffect(() => {
    if (mode !== 'draw' || !svg.current) return;
    const paths = [...svg.current.querySelectorAll<SVGPathElement>('.nt-ink')];
    const lens = paths.map((p) => p.getTotalLength());
    const total = lens.reduce((a, b) => a + b, 0) || 1;
    const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
    let cum = 0;
    paths.forEach((p, i) => {
      const a = ease(cum / total);
      cum += lens[i];
      const b = ease(cum / total);
      p.style.animationDelay = `${Math.round(a * DRAW_MS)}ms`;
      p.style.animationDuration = `${Math.max(16, Math.round((b - a) * DRAW_MS))}ms`;
    });
  }, [mode]);
  return (
    <h1 class={`nt-word nt-word-${mode}`}>
      <span class="sr">Stella</span>
      <svg ref={svg} viewBox={WORDMARK.viewBox} aria-hidden="true">
        {/* The fill is one path, so the letters' counters stay open. The pen draws over it. */}
        <path class="nt-fillpath" d={WORDMARK.d} />
        {PARTS.map((d) => <path class="nt-ink" d={d} pathLength={1} />)}
      </svg>
    </h1>
  );
}

function Below({ data, revealed }: { data: Overview; revealed: boolean }) {
  const [working, ...others] = data.workingSets;
  // Groups that are a working set's own group already show as that set.
  const setNames = new Set(data.workingSets.map((w) => w.name));
  const live = data.groups.filter((g) => !g.parked && !setNames.has(g.title)).sort((a, b) => b.lastUsed - a.lastUsed);
  const parked = data.groups.filter((g) => g.parked).sort((a, b) => (b.parkedAt ?? 0) - (a.parkedAt ?? 0));
  const next: WorkingSetView | GroupView | undefined = others[0] ?? (working ? live[0] : live[1]);
  const [menu, openMenu, closeMenu] = useMenu();
  const [sheet, setSheet] = useState<number | null>(null);
  const groupOf = (item?: WorkingSetView | GroupView) => (!item ? undefined : 'frozen' in item ? data.groups.find((g) => g.title === item.name) : item);

  // Right-click any group on this page to rename it, recolour it, park or wake it.
  const gm: GroupMenu = (e, g) => {
    if (!g) return;
    openMenu(e, g.title, groupMenu(g, { onPark: () => void send({ type: 'park', groupId: g.id }) }));
  };
  // Right-click a tab: the same menu as everywhere else.
  const tm = (e: MouseEvent, tabId: number, g?: GroupView) => {
    const t = (g?.tabs ?? data.groups.flatMap((x) => x.tabs)).find((x) => x.id === tabId);
    if (t) openMenu(e, t.title, tabMenu(t, data, g?.id ?? null));
  };
  const goTab = (id: number) => void send({ type: 'focusTab', tabId: id });
  const act: Acts = { gm, tm, goTab, open: (g) => g && setSheet(g.id) };
  const shown = sheet != null ? data.groups.find((g) => g.id === sheet) : undefined;

  return (
    <div class="nt-grid">
      {menu && <Menu at={menu} onClose={closeMenu} />}
      {shown && <GroupSheet g={shown} data={data} onClose={() => setSheet(null)} onMenu={(e, id) => tm(e, id, shown)} onGroupMenu={(e) => gm(e, shown)} />}
      <WorkingCard working={working} fallback={live[0]} revealed={revealed} act={act} group={groupOf(working) ?? live[0]} />
      <div class="nt-right">
        <ParkedCard parked={parked} act={act} />
        <div class="nt-pair">
          <AlsoOpen item={next} revealed={revealed} act={act} group={groupOf(next)} />
          <div class="frost3 nt-small">
            <div class="nt-kicker">Up next from iPhone</div>
            <p class="nt-soft">Tabs you send from your phone land here.</p>
            <div class="nt-small-art"><Orbit /></div>
            <div class="nt-faint">Arrives with sync, phase 3</div>
          </div>
        </div>
      </div>
      <div class="nt-bottom">
        {data.reviewDue ? (
          <div class="frost3 nt-pill">
            Weekly cleanup is due: {plural(data.reviewCount, 'item')} to decide
            <button class="nt-link" onClick={() => void send({ type: 'openPage', page: 'review' })}>Review</button>
          </div>
        ) : (
          <SyncNote />
        )}
        <span class="nt-faint">
          Using another new tab extension?{' '}
          <button class="nt-link-soft" onClick={() => void send({ type: 'setSettings', settings: { newTabPage: false } })}>Turn this page off</button>
        </span>
      </div>
    </div>
  );
}

interface Acts {
  gm: GroupMenu;
  tm: (e: MouseEvent, tabId: number, g?: GroupView) => void;
  goTab: (id: number) => void;
  open: (g?: GroupView) => void;
}

/** A group name that opens the group's tab list, and takes the group menu on right-click. */
function GroupName({ g, act, children, class: cls }: { g?: GroupView; act: Acts; children: preact.ComponentChildren; class?: string }) {
  if (!g) return <span class={cls}>{children}</span>;
  return (
    <button class={`nt-gname ${cls ?? ''}`} onClick={(e) => { e.stopPropagation(); act.open(g); }} onContextMenu={(e) => act.gm(e, g)} title="Show this group's tabs">
      {children}
    </button>
  );
}

function WorkingCard({ working, fallback, revealed, act, group }: { working?: WorkingSetView; fallback?: GroupView; revealed: boolean; act: Acts; group?: GroupView }) {
  if (!working && !fallback) {
    return (
      <div class="frost1 nt-working">
        <div class="nt-kicker">Working now</div>
        <h2>Nothing grouped yet</h2>
        <p class="nt-sub">Switch between a few tabs while you work and Stella will offer to keep them together. Or sort what's open now.</p>
        <div class="nt-actions">
          <button class="nt-primary" onClick={() => void browser.action.openPopup().catch(() => undefined)}>Sort now</button>
        </div>
      </div>
    );
  }
  const title = working ? working.name : fallback!.title;
  const tabs = working ? working.tabs : fallback!.tabs;
  const sub = working
    ? working.frozen
      ? `Last touched ${timeAgo(working.lastTouched)}. Stella won't sort these while you work.`
      : `Last touched ${timeAgo(working.lastTouched)}.`
    : `The group you used last, ${timeAgo(fallback!.lastUsed)}.`;
  return (
    <div class="frost1 nt-working">
      <div class="nt-kicker">{working ? 'Working now' : 'Last group'}</div>
      <h2><GroupName g={group} act={act}>{title}</GroupName></h2>
      <p class="nt-sub">{sub}</p>
      <div class="nt-cons">
        <Constellation
          items={tabs.slice(0, 6).map((t) => ({ id: t.id, title: t.title }))}
          revealed={revealed}
          onPick={act.goTab}
          onItemMenu={(e, id) => act.tm(e, id, group)}
        />
      </div>
      <div class="nt-actions">
        <button class="nt-primary" onClick={() => tabs[0] && act.goTab(tabs[0].id)}>Go back to it</button>
        {group ? <button class="nt-link-soft" onClick={(e) => { e.stopPropagation(); act.open(group); }}>All {plural(tabs.length, 'tab')}</button> : <span class="nt-faint">{plural(tabs.length, 'tab')}</span>}
      </div>
    </div>
  );
}

function ParkedCard({ parked, act }: { parked: GroupView[]; act: Acts }) {
  return (
    <div class="frost2 nt-parked">
      <div class="nt-row-head">
        <h3>Parked</h3>
        <span class="nt-faint">Sleeping, using no memory</span>
      </div>
      {parked.length === 0 && <p class="nt-soft">Nothing parked. Groups you leave alone for a few hours park themselves.</p>}
      <ul>
        {parked.slice(0, 4).map((g) => (
          <li onContextMenu={(e) => act.gm(e, g)}>
            <button class="nt-prow" onClick={(e) => { e.stopPropagation(); act.open(g); }} aria-label={`${g.title}, ${plural(g.tabCount, 'tab')}. Show tabs`}>
              <span class="nt-item truncate"><span class="nt-gdot" style={{ background: DOT[g.color] }} />{g.title}</span>
              <span class="nt-faint truncate">
                {plural(g.tabCount, 'tab')} · {g.parkedAt ? age(g.parkedAt) : ''}
                {g.note ? ` · ${g.note}` : ''}
              </span>
            </button>
            <button class="nt-link" onClick={(e) => { e.stopPropagation(); void send({ type: 'wake', groupId: g.id }); }}>Wake</button>
          </li>
        ))}
      </ul>
      {parked.length > 4 && (
        <button class="nt-link-soft" onClick={() => void openPage('groups')}>{plural(parked.length - 4, 'more parked group')} on the Groups page</button>
      )}
    </div>
  );
}

function AlsoOpen({ item, revealed, act, group }: { item?: WorkingSetView | GroupView; revealed: boolean; act: Acts; group?: GroupView }) {
  if (!item) {
    return (
      <div class="frost2 nt-small">
        <div class="nt-kicker">Also open</div>
        <p class="nt-soft">Your other groups show up here.</p>
      </div>
    );
  }
  const isSet = 'frozen' in item;
  const name = isSet ? item.name : item.title;
  const tabs = item.tabs;
  const when = isSet ? item.lastTouched : item.lastUsed;
  return (
    <div class="frost2 nt-small" onContextMenu={(e) => act.gm(e, group)}>
      <div class="nt-kicker">Also open</div>
      <div class="nt-small-art">
        <Constellation
          items={tabs.slice(0, 5).map((t) => ({ id: t.id, title: t.title }))}
          revealed={revealed}
          labels={false}
          small
          onPick={act.goTab}
          onItemMenu={(e, id) => act.tm(e, id, group)}
        />
      </div>
      <GroupName g={group} act={act} class="nt-item truncate">
        {!isSet && <span class="nt-gdot" style={{ background: DOT[item.color] }} />}
        {name}
      </GroupName>
      <div class="nt-faint">{plural(tabs.length, 'tab')} · {timeAgo(when)}</div>
      <ul class="nt-tablist">
        {tabs.slice(0, 3).map((t) => (
          <li>
            <button class="nt-tabline truncate" title={t.title} onClick={(e) => { e.stopPropagation(); act.goTab(t.id); }} onContextMenu={(e) => act.tm(e, t.id, group)}>
              {t.title}
            </button>
          </li>
        ))}
      </ul>
      <button
        class="nt-link"
        style={{ marginTop: '0.75rem', alignSelf: 'flex-start', paddingLeft: 0 }}
        onClick={(e) => { e.stopPropagation(); if (isSet) { if (tabs[0]) act.goTab(tabs[0].id); } else void send({ type: 'focusGroup', groupId: item.id }); }}
      >
        {isSet ? 'Open set' : 'Open group'}
      </button>
    </div>
  );
}

/**
 * A group's tabs, over the sky: from a parked row, a group name, or "All 4 tabs". In a parked
 * group a click wakes just that tab; the cross drops it. Escape or a click outside closes.
 */
function GroupSheet({ g, data, onClose, onMenu, onGroupMenu }: { g: GroupView; data: Overview; onClose: () => void; onMenu: (e: MouseEvent, id: number) => void; onGroupMenu: (e: MouseEvent) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('.nt-sheet-tab, button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.menu')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      before?.focus({ preventScroll: true });
    };
  }, [g.id]);
  void data;
  return (
    <div class="nt-scrim" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <div class="nt-sheet frost1" role="dialog" aria-modal="true" aria-label={g.title} ref={box}>
        <header class="nt-sheet-head" onContextMenu={onGroupMenu}>
          <span class="nt-gdot" style={{ background: DOT[g.color] }} />
          <h3 class="truncate">{g.title}</h3>
          <button class="nt-x" aria-label="Close" onClick={onClose}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7" /></svg>
          </button>
        </header>
        <p class="nt-faint nt-sheet-meta">
          {plural(g.tabCount, 'tab')} · {g.parked ? `parked ${g.parkedAt ? age(g.parkedAt) : ''} ago` : `used ${timeAgo(g.lastUsed)}`}
        </p>
        {g.note && <p class="nt-sheet-note">{g.note}</p>}
        <ul class="nt-sheet-list">
          {g.tabs.map((t) => (
            <li onContextMenu={(e) => onMenu(e, t.id)}>
              <button
                class="nt-sheet-tab"
                title={g.parked ? 'Wake just this tab' : t.url}
                onClick={() => void (g.parked ? parkedTab(g.id, t.id, 'wake') : send({ type: 'focusTab', tabId: t.id }))}
              >
                <Favicon url={t.favIconUrl} page={t.url} size={16} />
                <span class="truncate">{t.title || hostOf(t.url) || t.url}</span>
                <span class="nt-sheet-host truncate">{hostOf(t.url)}</span>
              </button>
              {g.parked && (
                <button class="nt-x nt-sheet-rm" aria-label={`Remove ${t.title} from parked`} title="Remove from parked" onClick={() => void parkedTab(g.id, t.id, 'remove')}>
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" /></svg>
                </button>
              )}
            </li>
          ))}
        </ul>
        <footer class="nt-sheet-foot">
          {g.parked ? (
            <button class="nt-primary" onClick={() => void send({ type: 'wake', groupId: g.id }).then(onClose)}>Wake all {plural(g.tabCount, 'tab')}</button>
          ) : (
            <button class="nt-primary" onClick={() => void send({ type: 'focusGroup', groupId: g.id })}>Go to group</button>
          )}
          <span class="nt-faint">{g.parked ? 'Click a tab to wake just that one.' : 'Right-click a tab to move it.'}</span>
        </footer>
      </div>
    </div>
  );
}

function SyncNote() {
  const [s, setS] = useState<SyncStatus | null>(null);
  useEffect(() => {
    void syncStatus().then(setS);
  }, []);
  if (!s || s.state !== 'paused') return <span />;
  return (
    <div class="frost3 nt-pill">
      Saving to {s.name} is paused until you allow it again
      <button class="nt-link" onClick={() => void resumeSync().then(setS)}>Allow</button>
    </div>
  );
}

function PlainPage() {
  return (
    <div class="plain">
      <div class="nt-search st-dark">
        <Search quietWhenEmpty placeholder="Search your tabs" shortcut={SEARCH_SHORTCUT} />
      </div>
      <button class="nt-link-soft plain-on" onClick={() => void send({ type: 'setSettings', settings: { newTabPage: true } })}>
        Turn Stella's new tab page back on
      </button>
    </div>
  );
}

/** A small planet on a dotted orbit: a placeholder picture until phone sync arrives. */
function Orbit() {
  return (
    <svg class="nt-orbit" aria-hidden="true" viewBox="0 0 200 90" fill="none" preserveAspectRatio="xMidYMid meet">
      <ellipse cx="100" cy="45" rx="86" ry="26" stroke="rgba(215,225,255,.28)" stroke-dasharray="1.5 4" />
      <circle cx="100" cy="45" r="13" stroke="rgba(215,225,255,.55)" />
      <path d="M78 50c6 4 38 4 44-10" stroke="rgba(215,225,255,.35)" />
      <g fill="#fff" class="glow"><circle cx="176" cy="56" r="2.6" /><circle cx="26" cy="38" r="1.6" /></g>
    </svg>
  );
}
