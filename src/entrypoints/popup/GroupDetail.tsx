import { useState } from 'preact/hooks';
import { send, type GroupView, type Overview } from '../../lib/messages';
import { age, DOT, plural, timeAgo } from '../../ui/format';
import { Back, Favicon } from '../../ui/icons';
import { Menu, useMenu } from '../../ui/Menu';
import { groupMenu, hostOf, parkedTab, tabMenu } from '../../ui/tabActions';

/** One group's tabs: the drill-in from the popup's group list. */
export function GroupDetail({ g, data, onBack }: { g: GroupView; data: Overview; onBack: () => void }) {
  const [menu, openMenu, closeMenu] = useMenu();
  const [renaming, setRenaming] = useState(false);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState(g.note ?? '');
  const sleeping = g.tabs.filter((t) => t.discarded).length;

  const park = (withNote?: string) => {
    if (data.settings.askNoteOnPark && withNote == null && !asking) return setAsking(true);
    setAsking(false);
    void send({ type: 'park', groupId: g.id, note: withNote });
  };

  const rename = (title: string) => {
    setRenaming(false);
    if (title.trim() && title.trim() !== g.title) void send({ type: 'editGroup', groupId: g.id, title });
  };

  const facts = g.parked
    ? `${plural(g.tabCount, 'tab')} · parked ${g.parkedAt ? age(g.parkedAt) : ''} ago`
    : `${plural(g.tabCount, 'tab')}${sleeping ? ` · ${sleeping} asleep` : ''} · used ${timeAgo(g.lastUsed)}`;

  return (
    <div class="pop gd">
      <header class="gd-head">
        <button class="btn-ghost gd-back" aria-label="Back to all groups" onClick={onBack}>
          <Back size={16} />
        </button>
        <span class="dot" style={{ background: DOT[g.color] }} />
        {renaming ? (
          <form class="gd-rename" onSubmit={(e) => { e.preventDefault(); rename((e.currentTarget.elements.namedItem('t') as HTMLInputElement).value); }}>
            <input
              name="t"
              class="input"
              aria-label="Group name"
              value={g.title}
              autoFocus
              onFocus={(e) => (e.target as HTMLInputElement).select()}
              onBlur={(e) => rename((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), e.stopPropagation(), setRenaming(false))}
            />
          </form>
        ) : (
          <h1 class="gd-title" title="Double-click to rename" onDblClick={() => setRenaming(true)}>{g.title}</h1>
        )}
        <button
          class="btn-ghost gd-more"
          aria-label={`More for ${g.title}`}
          aria-haspopup="menu"
          onClick={(e) => openMenu(e, g.title, groupMenu(g, { onPark: () => park(), after: () => window.close() }))}
        >
          <More />
        </button>
      </header>

      <div class="gd-meta">
        <p class="muted">{facts}</p>
        {g.note && <p class="gd-note">{g.note}</p>}
      </div>

      <div class="gd-actions">
        {g.parked ? (
          <button class="btn-p" onClick={() => void send({ type: 'wake', groupId: g.id }).then(() => window.close())}>Wake all {plural(g.tabCount, 'tab')}</button>
        ) : (
          <>
            <button class="btn-p" onClick={() => void send({ type: 'focusGroup', groupId: g.id }).then(() => window.close())}>Go to group</button>
            <button class="btn" onClick={() => park()}>Park</button>
          </>
        )}
      </div>

      {asking && (
        <form class="pop-note gd-ask" onSubmit={(e) => { e.preventDefault(); park(note); }}>
          <label class="lbl" for="gd-note">Why you opened this (optional)</label>
          <input id="gd-note" class="input" value={note} autoFocus onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder="Flights and flats for May" />
          <div style={{ display: 'flex', gap: 8 }}>
            <button class="btn-p" type="submit" style={{ height: 30 }}>Park</button>
            <button class="btn" type="button" style={{ height: 30 }} onClick={() => park('')}>Skip note</button>
          </div>
        </form>
      )}

      <ul class="gd-tabs" aria-label={`Tabs in ${g.title}`}>
        {g.tabs.map((t) => {
          const items = () => tabMenu(t, data, g.id, () => window.close());
          // In a parked group, a click wakes just that tab. Otherwise it goes to the tab.
          const go = () =>
            void (g.parked ? parkedTab(g.id, t.id, 'wake') : send({ type: 'focusTab', tabId: t.id })).then(() => window.close());
          return (
            <li class={`gd-tab${g.parked ? ' gd-stored' : ''}`} onContextMenu={(e) => openMenu(e, t.title, items())}>
              <button class="gd-tab-main" title={g.parked ? `Wake just this tab: ${t.url}` : t.url} onClick={go}>
                <Favicon url={t.favIconUrl} page={t.url} size={16} />
                <span class="gd-tab-text">
                  <span class="truncate gd-tab-title">{t.title || hostOf(t.url) || t.url}</span>
                  <span class="truncate gd-tab-host">{hostOf(t.url)}{!g.parked && t.discarded ? ' · asleep' : ''}</span>
                </span>
              </button>
              {g.parked && (
                <button class="btn-ghost gd-tab-x" aria-label={`Remove ${t.title} from parked`} title="Remove from parked" onClick={() => void parkedTab(g.id, t.id, 'remove')}>
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" /></svg>
                </button>
              )}
              <button class="btn-ghost gd-tab-more" aria-label={`More for ${t.title}`} aria-haspopup="menu" onClick={(e) => openMenu(e, t.title, items())}>
                <More />
              </button>
            </li>
          );
        })}
      </ul>
      <p class="gd-tip">{g.parked ? 'Click a tab to wake just that one. Right-click for more.' : 'Right-click a tab to move it to another group.'}</p>
      {menu && <Menu at={menu} onClose={closeMenu} />}
    </div>
  );
}

export function More({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.25" /><circle cx="8" cy="8" r="1.25" /><circle cx="12.5" cy="8" r="1.25" />
    </svg>
  );
}
