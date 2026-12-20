import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import { describeRule } from '../../core/rules';
import type { StoredGroup } from '../../core/snapshot';
import type { Rule, RuleMatch, Settings } from '../../core/types';
import { chooseSyncFile, download, resumeSync, stopSync, syncStatus, type SyncStatus } from '../../lib/fileSync';
import { send } from '../../lib/messages';
import type { LogEntry } from '../../lib/state';
import { uid } from '../../lib/state';
import { browserName, plural, prettyShortcut, timeAgo } from '../../ui/format';
import { useOverview } from '../../ui/hooks';
import { Mark } from '../../ui/icons';

const SAFARI = browserName === 'Safari';

const SECTIONS = [
  ['rules', 'Sorting rules'],
  ...(SAFARI ? [['tabbar', 'Tab bar']] : []),
  ['parking', 'Parking and budget'],
  ['sets', 'Working sets'],
  ['appearance', 'Appearance'],
  ['newtab', 'New tab page'],
  ['profiles', 'Profiles'],
  ['sync', 'Sync file and export'],
  ['saved', 'Saved groups'],
  ['shortcuts', 'Shortcuts'],
  ['log', 'Activity log'],
] as [string, string][];

export function Options() {
  const [data] = useOverview();
  const [active, setActive] = useState<string>('rules');

  useEffect(() => {
    const obs = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: '-10% 0px -70% 0px' },
    );
    document.querySelectorAll('section[id]').forEach((s) => obs.observe(s));
    return () => obs.disconnect();
  }, [data != null]);

  if (!data) return null;
  const set = (s: Partial<Settings>) => void send({ type: 'setSettings', settings: s });
  const st = data.settings;

  return (
    <div class="opt">
      <nav class="opt-nav" aria-label="Settings sections">
        <div class="opt-brand"><Mark /> Stella settings</div>
        {SECTIONS.map(([id, label]) => (
          <a href={`#${id}`} aria-current={active === id ? 'true' : undefined}>{label}</a>
        ))}
      </nav>
      <main class="opt-main">
        <h1 class="sr">Settings</h1>
        <RulesSection />

        {SAFARI && (
          <section id="tabbar">
            <h2>Tab bar</h2>
            <p class="opt-lede">Safari doesn't let extensions use its tab groups, so Stella shows its groups in these ways instead. The tab you're looking at never moves; it joins its group when you leave it.</p>
            <Row label="Place each group's tabs" hint="Side by side keeps a group's tabs next to each other in their window. Own window moves each group into a window of its own.">
              <select class="opt-select" value={st.safariLayout} onChange={(e) => set({ safariLayout: (e.target as HTMLSelectElement).value as Settings['safariLayout'] })}>
                <option value="together">Side by side</option>
                <option value="windows">In its own window</option>
                <option value="off">Where they are</option>
              </select>
            </Row>
            <Row label="Mark tab titles with their group" hint={'Titles read like "🟢 Thesis · Page title". The page\'s own title comes back when a tab leaves its group or you turn this off.'}>
              <Toggle checked={st.safariTitleMarks} onChange={(v) => set({ safariTitleMarks: v })} />
            </Row>
          </section>
        )}

        <section id="parking">
          <h2>Parking and budget</h2>
          <p class="opt-lede">{SAFARI ? 'Safari cannot put tabs to sleep, so parking closes them and keeps their addresses. Wake opens them again.' : 'Parked tabs stay in the strip but stop using memory. They reload when you click them.'}</p>
          <Row label="Auto-park a group after it's untouched for" hint="0 turns auto-parking off.">
            <NumberField value={st.autoParkHours} min={0} max={72} suffix="h" onChange={(v) => set({ autoParkHours: v })} />
          </Row>
          <Row label="Daily tab budget" hint={SAFARI ? 'Over budget, the least-used group is parked. Tabs outside groups are never closed. 0 turns it off.' : 'Over budget, the least-used tab is parked. Pinned tabs, tabs playing audio and tabs with unsaved input are never parked. 0 turns it off.'}>
            <NumberField value={st.tabBudget} min={0} max={500} suffix="tabs" onChange={(v) => set({ tabBudget: v })} />
          </Row>
          <Row label="Move tabs untouched for this long to Old" hint="Old groups park like any other.">
            <NumberField value={st.staleDays} min={0} max={60} suffix="days" onChange={(v) => set({ staleDays: v })} />
          </Row>
          <Row label={'Ask "why I opened this" when parking'} hint="Off by default. Notes show in quick search and on parked groups.">
            <Toggle checked={st.askNoteOnPark} onChange={(v) => set({ askNoteOnPark: v })} />
          </Row>
        </section>

        <section id="sets">
          <h2>Working sets</h2>
          <p class="opt-lede">Tabs you switch between often are treated as one task, so a doc and its sources stay together.</p>
          <Row label="Suggest a set after">
            <span class="opt-inline">
              <NumberField value={st.wsSwitches} min={2} max={30} suffix="switches in" onChange={(v) => set({ wsSwitches: v })} />
              <NumberField value={st.wsWindowMin} min={1} max={120} suffix="min" onChange={(v) => set({ wsWindowMin: v })} />
            </span>
          </Row>
          <Row label="Don't sort a set touched in the last">
            <NumberField value={st.wsFreezeMin} min={0} max={240} suffix="min" onChange={(v) => set({ wsFreezeMin: v })} />
          </Row>
          <Row label="Group sets without asking" hint="Counts the suggestions you accept. 0 means always ask.">
            <span class="opt-inline">
              after <NumberField value={st.wsAutoAfter} min={0} max={20} suffix="accepts" onChange={(v) => set({ wsAutoAfter: v })} />
            </span>
          </Row>
          <Row label="Sort new tabs automatically" hint="Off means Stella only sorts when you press Sort now.">
            <Toggle checked={st.autoSort} onChange={(v) => set({ autoSort: v })} />
          </Row>
          <Row label="Group videos and shopping by kind" hint="Off groups them by site instead.">
            <Toggle checked={st.groupByType} onChange={(v) => set({ groupByType: v })} />
          </Row>
          <Row label="Show undo toasts on the page">
            <Toggle checked={st.toasts} onChange={(v) => set({ toasts: v })} />
          </Row>
        </section>

        <section id="appearance">
          <h2>Appearance</h2>
          <Row label="Theme" hint="For settings, the popup and quick search on pages. The new tab page is always a night sky.">
            <select class="opt-select" value={st.theme} onChange={(e) => set({ theme: (e.target as HTMLSelectElement).value as Settings['theme'] })}>
              <option value="system">Match system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </Row>
        </section>

        <section id="newtab">
          <h2>New tab page</h2>
          <Row label="Use Stella's new tab page" hint={`${browserName} can't hand the new tab back while Stella is installed, so off shows a plain dark page with search only. If you install another new tab extension, the one installed last wins.`}>
            <Toggle checked={st.newTabPage} onChange={(v) => set({ newTabPage: v })} />
          </Row>
        </section>

        <ProfilesSection profiles={data.profiles} activeId={data.profile.id} />
        <SyncSection profileName={data.profile.name} snapshotEvery={st.snapshotEveryMin} onSnapshotEvery={(v) => set({ snapshotEveryMin: v })} />
        <SavedSection />
        <ShortcutsSection />
        <LogSection />
      </main>
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: preact.ComponentChildren }) {
  return (
    <div class="opt-row">
      <div class="opt-row-text">
        <div>{label}</div>
        {hint && <div class="opt-hint">{hint}</div>}
      </div>
      <div class="opt-row-ctl">{children}</div>
    </div>
  );
}

function NumberField({ value, min, max, suffix, onChange }: { value: number; min: number; max: number; suffix?: string; onChange: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const commit = () => {
    const n = Math.max(min, Math.min(max, Math.round(Number(v))));
    if (Number.isFinite(n) && n !== value) onChange(n);
    else setV(String(value));
  };
  return (
    <label class="opt-num">
      <input class="input num" inputMode="numeric" value={v} onInput={(e) => setV((e.target as HTMLInputElement).value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} aria-label={suffix ?? 'value'} />
      {suffix && <span class="muted">{suffix}</span>}
    </label>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <input type="checkbox" role="switch" class="switch" checked={checked} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />;
}

// ---------- rules ----------

const KIND_LABEL: Record<RuleMatch['kind'], string> = { url: 'URL matches', domain: 'Domain is', title: 'Title contains', time: 'Time of day' };

function RulesSection() {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);

  const load = () => void send({ type: 'getRules' }).then(setRules);
  useEffect(load, []);
  const save = (next: Rule[]) => {
    setRules(next);
    void send({ type: 'setRules', rules: next });
  };
  const move = (from: number, to: number) => {
    if (!rules || to < 0 || to >= rules.length) return;
    const next = [...rules];
    const [r] = next.splice(from, 1);
    next.splice(to, 0, r);
    save(next);
  };

  return (
    <section id="rules">
      <div class="opt-head">
        <h2>Sorting rules</h2>
        <button class="btn" onClick={() => setAdding(true)}>Add rule</button>
      </div>
      <p class="opt-lede">Checked top to bottom. The first match wins. Drag to reorder your own rules.</p>
      <ol class="rules">
        <li class="rule rule-fixed"><span class="rule-n">1</span><span class="rule-body">Tabs you move by hand stay put</span><span class="rule-tag">Always on</span></li>
        <li class="rule rule-fixed"><span class="rule-n">2</span><span class="rule-body">Working sets keep their tabs</span><span class="rule-tag">Always on</span></li>
        {rules?.map((r, i) => (
          <li
            class={`rule${dragging === i ? ' rule-drag' : ''}${r.enabled ? '' : ' rule-off'}`}
            draggable
            onDragStart={(e) => {
              setDragging(i);
              e.dataTransfer?.setData('text/plain', String(i));
            }}
            onDragEnd={() => setDragging(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging != null) move(dragging, i);
              setDragging(null);
            }}
          >
            <span class="rule-n">{i + 3}</span>
            <span class="rule-body">
              {describeRule(r.match)} <span class="muted">→</span> <strong>{r.group}</strong>
            </span>
            <span class="rule-tag">{r.source === 'suggestion' ? 'From a suggestion' : 'Yours'}</span>
            <span class="rule-ctl">
              <button class="btn-ghost rule-icon" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)}>↑</button>
              <button class="btn-ghost rule-icon" aria-label="Move down" disabled={i === rules.length - 1} onClick={() => move(i, i + 1)}>↓</button>
              <Toggle checked={r.enabled} onChange={(v) => save(rules.map((x) => (x.id === r.id ? { ...x, enabled: v } : x)))} />
              <button class="btn-ghost rule-icon" aria-label="Delete rule" onClick={() => save(rules.filter((x) => x.id !== r.id))}>×</button>
            </span>
          </li>
        ))}
        <li class="rule rule-fixed"><span class="rule-n">{(rules?.length ?? 0) + 3}</span><span class="rule-body">Opened from another tab <span class="muted">→</span> join that tab's group</span><span class="rule-tag">Built in</span></li>
        <li class="rule rule-fixed"><span class="rule-n">{(rules?.length ?? 0) + 4}</span><span class="rule-body">Opened from a search <span class="muted">→</span> a group named after the search</span><span class="rule-tag">Built in</span></li>
        <li class="rule rule-fixed"><span class="rule-n">{(rules?.length ?? 0) + 5}</span><span class="rule-body">Untouched for days <span class="muted">→</span> Old, then auto-park</span><span class="rule-tag">Built in</span></li>
        <li class="rule rule-fixed"><span class="rule-n">{(rules?.length ?? 0) + 6}</span><span class="rule-body">Same site, with aliases like Docs + Drive <span class="muted">→</span> one group, once two tabs match</span><span class="rule-tag">Built in</span></li>
      </ol>
      {adding && (
        <RuleForm
          onCancel={() => setAdding(false)}
          onSave={(r) => {
            save([...(rules ?? []), r]);
            setAdding(false);
          }}
        />
      )}
    </section>
  );
}

function RuleForm({ onSave, onCancel }: { onSave: (r: Rule) => void; onCancel: () => void }) {
  const [kind, setKind] = useState<RuleMatch['kind']>('url');
  const [value, setValue] = useState('');
  const [group, setGroup] = useState('');
  const [from, setFrom] = useState(9);
  const [to, setTo] = useState(18);
  const [weekdays, setWeekdays] = useState(true);
  const valid = group.trim() && (kind === 'time' || value.trim());
  const submit = (e: Event) => {
    e.preventDefault();
    if (!valid) return;
    const list = value.split(',').map((x) => x.trim()).filter(Boolean);
    const match: RuleMatch =
      kind === 'url' ? { kind, pattern: value.trim() } : kind === 'domain' ? { kind, domains: list } : kind === 'title' ? { kind, keywords: list } : { kind, from, to, days: weekdays ? [1, 2, 3, 4, 5] : [] };
    onSave({ id: uid(), enabled: true, group: group.trim(), source: 'user', match });
  };
  return (
    <form class="rule-form" onSubmit={submit}>
      <label>
        <span class="lbl">When</span>
        <select class="input" value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value as RuleMatch['kind'])}>
          {Object.entries(KIND_LABEL).map(([k, l]) => <option value={k}>{l}</option>)}
        </select>
      </label>
      {kind === 'time' ? (
        <div class="rule-time">
          <label><span class="lbl">From</span><input class="input num" type="number" min={0} max={24} value={from} onInput={(e) => setFrom(Number((e.target as HTMLInputElement).value))} /></label>
          <label><span class="lbl">To</span><input class="input num" type="number" min={0} max={24} value={to} onInput={(e) => setTo(Number((e.target as HTMLInputElement).value))} /></label>
          <label class="rule-check"><input type="checkbox" checked={weekdays} onChange={() => setWeekdays(!weekdays)} /> Weekdays only</label>
        </div>
      ) : (
        <label style={{ flex: 2 }}>
          <span class="lbl">{kind === 'url' ? 'Pattern' : kind === 'domain' ? 'Domains, comma separated' : 'Words, comma separated'}</span>
          <input class="input" autoFocus value={value} onInput={(e) => setValue((e.target as HTMLInputElement).value)} placeholder={kind === 'url' ? 'github.com/yourorg/*' : kind === 'domain' ? 'docs.google.com, drive.google.com' : 'invoice, receipt'} />
        </label>
      )}
      <label style={{ flex: 1 }}>
        <span class="lbl">Put it in</span>
        <input class="input" value={group} onInput={(e) => setGroup((e.target as HTMLInputElement).value)} placeholder="Group name" />
      </label>
      <div class="rule-form-actions">
        <button class="btn" type="button" onClick={onCancel}>Cancel</button>
        <button class="btn-p" type="submit" disabled={!valid}>Add rule</button>
      </div>
    </form>
  );
}

// ---------- profiles ----------

function ProfilesSection({ profiles, activeId }: { profiles: { id: string; name: string }[]; activeId: string }) {
  const [name, setName] = useState('');
  const active = profiles.find((p) => p.id === activeId)!;
  const [rename, setRename] = useState(active.name);
  useEffect(() => setRename(active.name), [active.name]);
  return (
    <section id="profiles">
      <h2>Profiles</h2>
      <p class="opt-lede">
        Each {browserName} profile runs its own copy of Stella. Pick the Stella profile this {browserName} profile uses, so it lines up with {browserName === 'Safari' ? 'Brave' : 'Safari'}. Rules, notes and saved groups belong to a profile.
      </p>
      <Row label={`This ${browserName} profile uses`}>
        <select class="input" value={activeId} onChange={(e) => void send({ type: 'switchProfile', id: (e.target as HTMLSelectElement).value })}>
          {profiles.map((p) => <option value={p.id}>{p.name}</option>)}
        </select>
      </Row>
      <Row label="Rename it">
        <form class="opt-inline" onSubmit={(e) => { e.preventDefault(); void send({ type: 'renameProfile', id: activeId, name: rename }); }}>
          <input class="input" value={rename} onInput={(e) => setRename((e.target as HTMLInputElement).value)} />
          <button class="btn" type="submit" disabled={!rename.trim() || rename === active.name}>Save</button>
        </form>
      </Row>
      <Row label="New profile">
        <form class="opt-inline" onSubmit={(e) => { e.preventDefault(); void send({ type: 'createProfile', name }); setName(''); }}>
          <input class="input" value={name} placeholder="Work" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <button class="btn" type="submit" disabled={!name.trim()}>Create</button>
        </form>
      </Row>
    </section>
  );
}

// ---------- sync ----------

function SyncSection({ profileName, snapshotEvery, onSnapshotEvery }: { profileName: string; snapshotEvery: number; onSnapshotEvery: (v: number) => void }) {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => void syncStatus().then(setStatus), []);
  const pick = async () => {
    try {
      setStatus(await chooseSyncFile(profileName));
    } catch {
      /* cancelled */
    }
  };
  const doImport = async (file: File) => {
    const text = await file.text();
    const r = await send({ type: 'importText', text });
    setMsg(r.groups ? `Imported ${plural(r.groups, 'group')}, ${plural(r.tabs, 'tab')}. Find them under Saved groups and in quick search.` : "That file didn't have any tabs Stella could read.");
  };
  return (
    <section id="sync">
      <h2>Sync file and export</h2>
      <p class="opt-lede">Until iCloud sync ships, Stella saves everything to one JSON file you choose. Put it in iCloud Drive or Dropbox to carry it between machines.</p>
      <div class="opt-file">
        {status?.state === 'unsupported' && <span class="muted">This browser can't keep a file open for Stella. Export here, then Import on the other browser.</span>}
        {status?.state === 'off' && <span class="muted">No file chosen.</span>}
        {status?.state === 'ok' && (
          <span>
            <code>{status.name}</code> <span class="muted">· saved {status.savedAt ? timeAgo(status.savedAt) : 'just now'}</span>
          </span>
        )}
        {status?.state === 'paused' && (
          <span>
            <code>{status.name}</code> <span class="muted">· paused until you allow it</span>{' '}
            <button class="link" onClick={() => void resumeSync().then(setStatus)}>Allow</button>
          </span>
        )}
        <span class="opt-inline">
          {status?.state !== 'unsupported' && <button class="btn" onClick={() => void pick()}>{status?.state === 'off' ? 'Choose file' : 'Change file'}</button>}
          {(status?.state === 'ok' || status?.state === 'paused') && <button class="btn" onClick={() => void stopSync().then(() => syncStatus().then(setStatus))}>Stop</button>}
        </span>
      </div>
      {status && status.state !== 'unsupported' && <p class="opt-hint">Brave may ask again after a restart. Stella shows an Allow button on the new tab page when it does.</p>}
      <Row label="Snapshot every">
        <NumberField value={snapshotEvery} min={1} max={240} suffix="min" onChange={onSnapshotEvery} />
      </Row>
      <div class="opt-inline" style={{ marginTop: 16 }}>
        <button class="btn" onClick={() => void send({ type: 'exportFile' }).then((f) => download(`stella-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(f, null, 2)))}>Export JSON</button>
        <label class="btn">
          Import
          <input type="file" accept=".json,.txt,application/json,text/plain" class="sr" onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void doImport(f); }} />
        </label>
        <span class="muted">Reads Stella files, Session Buddy and OneTab exports too</span>
      </div>
      {msg && <p class="opt-note" role="status">{msg}</p>}
    </section>
  );
}

// ---------- saved groups ----------

function SavedSection() {
  const [saved, setSaved] = useState<StoredGroup[]>([]);
  const load = () => void send({ type: 'exportFile' }).then((f) => setSaved(f.archived));
  useEffect(() => {
    load();
    const on = (m: unknown) => (m as { type?: string })?.type === 'changed' && load();
    browser.runtime.onMessage.addListener(on);
    return () => browser.runtime.onMessage.removeListener(on);
  }, []);
  return (
    <section id="saved">
      <h2>Saved groups</h2>
      <p class="opt-lede">Archived from the weekly review, or imported. They stay searchable. Open one to bring it back as a group.</p>
      {saved.length === 0 ? (
        <p class="muted">Nothing saved yet.</p>
      ) : (
        <ul class="opt-list">
          {saved.map((g) => (
            <li>
              <div class="truncate">
                <div>{g.title}</div>
                <div class="opt-hint">
                  {plural(g.tabs.length, 'tab')} · {g.source === 'import' ? 'imported' : 'archived'} {timeAgo(g.archivedAt)}
                  {g.note ? ` · ${g.note}` : ''}
                </div>
              </div>
              <span class="opt-inline">
                <button class="btn btn-sm" onClick={() => void send({ type: 'restoreArchived', id: g.id })}>Open</button>
                <button class="btn btn-sm" onClick={() => void send({ type: 'deleteArchived', id: g.id })}>Delete</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- shortcuts ----------

function ShortcutsSection() {
  const [cmds, setCmds] = useState<{ name: string; shortcut: string; description: string }[]>([]);
  useEffect(() => void send({ type: 'commands' }).then(setCmds), []);
  const label: Record<string, string> = { 'quick-search': 'Quick search', 'sort-now': 'Sort now', 'recent-tabs': 'Recent tabs' };
  return (
    <section id="shortcuts">
      <div class="opt-head">
        <h2>Shortcuts</h2>
        <button class="btn" onClick={() => void browser.tabs.create({ url: 'chrome://extensions/shortcuts' })}>Change shortcuts</button>
      </div>
      <p class="opt-lede">
        {browserName === 'Safari'
          ? "These are the keys Stella asks Safari for. If a Safari menu already uses one, the menu wins."
          : "Brave sets these in brave://extensions/shortcuts. Recent tabs can't use Ctrl+Tab: Chromium doesn't allow Tab in extension shortcuts."}
      </p>
      {cmds.map((c) => (
        <Row label={label[c.name] ?? c.description}>
          <span class="kbd">{prettyShortcut(c.shortcut)}</span>
        </Row>
      ))}
    </section>
  );
}

// ---------- log ----------

function LogSection() {
  const [log, setLog] = useState<LogEntry[]>([]);
  const load = () => void send({ type: 'getLog' }).then(setLog);
  useEffect(() => {
    load();
    const on = (m: unknown) => (m as { type?: string })?.type === 'changed' && load();
    browser.runtime.onMessage.addListener(on);
    return () => browser.runtime.onMessage.removeListener(on);
  }, []);
  return (
    <section id="log">
      <h2>Activity log</h2>
      <p class="opt-lede">Everything Stella did on its own or on your say-so. Undo works here after the toast is gone.</p>
      {log.length === 0 ? (
        <p class="muted">Nothing yet.</p>
      ) : (
        <ul class="opt-list">
          {log.slice(0, 50).map((e) => (
            <li>
              <div class="truncate">
                <div class={e.undone ? 'muted' : ''}>{e.label}</div>
                <div class="opt-hint">{timeAgo(e.at)} · {e.auto ? 'automatic' : 'you asked'}{e.undone ? ' · undone' : ''}</div>
              </div>
              {!e.undone && <button class="btn btn-sm" onClick={() => void send({ type: 'undo', id: e.id }).then(load)}>Undo</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
