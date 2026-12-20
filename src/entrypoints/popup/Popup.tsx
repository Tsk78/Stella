import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { send, type GroupView, type Overview } from '../../lib/messages';
import { Search, SEARCH_SHORTCUT } from '../../ui/Search';
import { DOT, isMac, plural, timeAgo } from '../../ui/format';
import { useOverview } from '../../ui/hooks';
import { Chevron, Favicon, Mark, Sliders } from '../../ui/icons';
import { Menu, useMenu, type MenuAt, type MenuEntry } from '../../ui/Menu';
import { groupMenu, openPage } from '../../ui/tabActions';
import { GroupDetail, More } from './GroupDetail';
import { SortView } from './SortView';

type OpenMenu = (e: MouseEvent, label: string, items: MenuEntry[]) => void;

const params = new URLSearchParams(location.search);
const inWindow = params.get('window') === '1';
const SORT_KEY = isMac ? '⌘⇧S' : '';

export function Popup() {
  const [data, reload] = useOverview();
  const [view, setView] = useState<'main' | 'sort'>(params.get('view') === 'sort' ? 'sort' : 'main');
  const [query, setQuery] = useState('');
  const [focusSearch, setFocusSearch] = useState(params.get('view') === 'search');
  const [openGroup, setOpenGroup] = useState<number | null>(null);
  const [menu, openMenu, closeMenu] = useMenu();

  // The Sort now and quick search hotkeys open the popup on a given view.
  useEffect(() => {
    browser.storage.session.get('popupView').then(({ popupView }) => {
      if (popupView === 'sort') setView('sort');
      if (popupView === 'search') setFocusSearch(true);
      if (popupView) void browser.storage.session.remove('popupView');
    });
  }, []);

  if (view === 'sort') {
    return <SortView onBack={() => (params.get('view') === 'sort' && inWindow ? window.close() : setView('main'))} onApplied={() => { reload(); setView('main'); }} />;
  }

  const detail = openGroup != null ? data?.groups.find((g) => g.id === openGroup) : undefined;
  if (detail && data) return <GroupDetail g={detail} data={data} onBack={() => setOpenGroup(null)} />;

  return (
    <div class="pop">
      <Header data={data} />
      <div class="pop-search">
        <Search compact quietWhenEmpty autoFocus={focusSearch} shortcut={SEARCH_SHORTCUT} onQueryChange={setQuery} onOpened={() => window.close()} />
      </div>
      {!query.trim() && (
        <>
          <Budget data={data} onSort={() => setView('sort')} />
          <div class="pop-body">
            {data ? <Body data={data} onOpen={setOpenGroup} openMenu={openMenu} /> : <p class="muted pop-pad">Loading…</p>}
          </div>
          <Footer data={data} />
        </>
      )}
      {menu && <Menu at={menu as MenuAt} onClose={closeMenu} />}
    </div>
  );
}

function Header({ data }: { data: Overview | null }) {
  return (
    <header class="pop-head">
      <div class="pop-brand">
        <Mark />
        <span>Stella</span>
      </div>
      <div class="pop-head-r">
        {data && (
          <label class="pop-profile">
            <span class="sr">Profile</span>
            <select
              value={data.profile.id}
              onChange={(e) => void send({ type: 'switchProfile', id: (e.target as HTMLSelectElement).value })}
            >
              {data.profiles.map((p) => <option value={p.id}>{p.name}</option>)}
            </select>
            <Chevron />
          </label>
        )}
        <button class="btn-ghost" style={{ width: 32, height: 32 }} aria-label="Settings" onClick={() => void browser.runtime.openOptionsPage()}>
          <Sliders />
        </button>
      </div>
    </header>
  );
}

function Budget({ data, onSort }: { data: Overview | null; onSort: () => void }) {
  const budget = data?.settings.tabBudget ?? 0;
  const loaded = data?.loadedTabs ?? 0;
  const pct = budget > 0 ? Math.min(100, (loaded / budget) * 100) : 0;
  return (
    <div class="pop-budget">
      <div class="pop-meter">
        {budget > 0 ? (
          <>
            <div class="pop-meter-text">
              <span>{loaded} of {budget} tabs open</span>
              <span class="muted">Daily budget</span>
            </div>
            <div class="pop-bar" role="meter" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={loaded} aria-label="Tabs open against your budget">
              <div style={{ width: `${pct}%`, background: loaded > budget ? 'var(--danger)' : 'var(--ink)' }} />
            </div>
          </>
        ) : (
          <div class="pop-meter-text"><span>{plural(loaded, 'tab')} open</span><span class="muted">No budget</span></div>
        )}
      </div>
      <button class="btn-p" onClick={onSort} title="Sort now (Ctrl+Shift+S / ⌘⇧S)">
        Sort now {SORT_KEY && <span class="pop-key">{SORT_KEY}</span>}
      </button>
    </div>
  );
}

function Body({ data, onOpen, openMenu }: { data: Overview; onOpen: (id: number) => void; openMenu: OpenMenu }) {
  const setNames = new Set(data.workingSets.map((w) => w.name));
  const active = data.groups.filter((g) => !g.parked && !setNames.has(g.title));
  const parked = data.groups.filter((g) => g.parked);
  const working = data.workingSets[0];
  return (
    <>
      {data.pending && <PendingInline data={data} />}
      {working && (
        <section>
          <div class="lbl pop-sec">Working now</div>
          <button class="pop-ws" onClick={() => working.tabs[0] && void send({ type: 'focusTab', tabId: working.tabs[0].id }).then(() => window.close())}>
            <div class="pop-ws-top">
              <span class="pop-ws-name">{working.name}</span>
              <span class="muted">{plural(working.tabs.length, 'tab')}</span>
            </div>
            <div class="muted pop-small">
              Active {timeAgo(working.lastTouched)}. {working.frozen ? "Rules won't move these tabs." : 'Idle, so it can be sorted or parked.'}
            </div>
            <div class="pop-favs">{working.tabs.slice(0, 8).map((t) => <Favicon url={t.favIconUrl} page={t.url} />)}</div>
          </button>
        </section>
      )}
      <section>
        <div class="lbl pop-sec pop-sec-row">
          <span>Groups</span>
          <button class="link pop-manage" onClick={() => void openPage('groups').then(() => window.close())}>All groups</button>
        </div>
        {active.length === 0 && <p class="muted pop-empty">No groups yet. Sort now will make some from your open tabs.</p>}
        {active.map((g) => <GroupRow g={g} data={data} onOpen={onOpen} openMenu={openMenu} />)}
      </section>
      {parked.length > 0 && (
        <section>
          <div class="lbl pop-sec">Parked</div>
          {parked.map((g) => (
            <div class="pop-row pop-group pop-parked" onContextMenu={(e) => openMenu(e, g.title, groupMenu(g, { onPark: () => undefined, after: () => window.close() }))}>
              <button class="pop-row-main" onClick={() => onOpen(g.id)} aria-label={`${g.title}, parked, ${plural(g.tabCount, 'tab')}. Show tabs`}>
                <span class="dot pop-dot-parked" style={{ borderColor: DOT[g.color] }} />
                <span class="truncate" style={{ flex: 1, textAlign: 'left' }}>
                  {g.title} <span class="pop-small">· {plural(g.tabCount, 'tab')}</span>
                </span>
              </button>
              <button class="btn btn-sm" onClick={() => void send({ type: 'wake', groupId: g.id })}>Wake</button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function GroupRow({ g, data, onOpen, openMenu }: { g: GroupView; data: Overview; onOpen: (id: number) => void; openMenu: OpenMenu }) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState(g.note ?? '');
  const park = () => {
    if (data.settings.askNoteOnPark && !asking) return setAsking(true);
    void send({ type: 'park', groupId: g.id, note: asking ? note : undefined });
    setAsking(false);
  };
  return (
    <>
      <div class="pop-row pop-group" onContextMenu={(e) => openMenu(e, g.title, groupMenu(g, { onPark: park, after: () => window.close() }))}>
        <button class="pop-row-main" onClick={() => onOpen(g.id)} aria-label={`${g.title}, ${plural(g.tabCount, 'tab')}. Show tabs`}>
          <span class="dot" style={{ background: DOT[g.color] }} />
          <span class="truncate" style={{ flex: 1, textAlign: 'left' }}>{g.title}</span>
        </button>
        <span class="pop-slot">
          <span class="muted pop-count">{g.tabCount}</span>
          <span class="pop-acts">
          <button class="btn btn-sm" onClick={park} aria-label={`Park ${g.title}`}>Park</button>
          <button
            class="btn-ghost pop-more"
            aria-label={`More for ${g.title}`}
            aria-haspopup="menu"
            onClick={(e) => openMenu(e, g.title, groupMenu(g, { onPark: park, after: () => window.close() }))}
          >
            <More size={14} />
          </button>
          </span>
        </span>
      </div>
      {asking && (
        <form class="pop-note" onSubmit={(e) => { e.preventDefault(); park(); }}>
          <label class="lbl" for={`note-${g.id}`}>Why you opened this (optional)</label>
          <input id={`note-${g.id}`} class="input" value={note} autoFocus onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder="Flights and flats for May" />
          <div style={{ display: 'flex', gap: 8 }}>
            <button class="btn-p" type="submit" style={{ height: 30 }}>Park</button>
            <button class="btn" type="button" style={{ height: 30 }} onClick={() => { setNote(''); void send({ type: 'park', groupId: g.id }); setAsking(false); }}>Skip note</button>
          </div>
        </form>
      )}
    </>
  );
}

function PendingInline({ data }: { data: Overview }) {
  const p = data.pending!;
  const [name, setName] = useState(p.kind === 'workingSet' ? p.name : '');
  return (
    <section class="pop-pending">
      {p.kind === 'workingSet' ? (
        <>
          <strong>Keep these {p.tabIds.length} tabs together?</strong>
          <p class="muted pop-small">You switched between them {p.switches} times in the last few minutes.</p>
          <input class="input" aria-label="Name" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <div class="pop-pending-actions">
            <button class="btn-p" style={{ height: 30 }} onClick={() => void send({ type: 'acceptWorkingSet', name })}>Group them</button>
            <button class="btn" style={{ height: 30 }} onClick={() => void send({ type: 'dismissPending' })}>Not now</button>
          </div>
        </>
      ) : (
        <>
          <strong>Make this a rule?</strong>
          <p class="muted pop-small">
            URLs matching <code>{p.pattern}</code> go to {p.group}.
          </p>
          <div class="pop-pending-actions">
            <button class="btn-p" style={{ height: 30 }} onClick={() => void send({ type: 'acceptRule' })}>Add rule</button>
            <button class="btn" style={{ height: 30 }} onClick={() => void send({ type: 'dismissPending' })}>No</button>
          </div>
        </>
      )}
    </section>
  );
}

function Footer({ data }: { data: Overview | null }) {
  const last = data?.lastLog;
  return (
    <footer class="pop-foot">
      {last && Date.now() - last.at < 10 * 60_000 ? (
        <span class="truncate">
          {last.label} · <button class="link" onClick={() => void send({ type: 'undo', id: last.id })}>Undo</button>
        </span>
      ) : data && data.reviewCount > 0 ? (
        <a href="#" onClick={(e) => { e.preventDefault(); void send({ type: 'openPage', page: 'review' }).then(() => window.close()); }}>
          Weekly review: {plural(data.reviewCount, 'item')}
        </a>
      ) : (
        <span class="muted">Nothing to review</span>
      )}
      <span class="muted">Snapshot {data ? timeAgo(data.lastSnapshotAt) : '…'}</span>
    </footer>
  );
}
