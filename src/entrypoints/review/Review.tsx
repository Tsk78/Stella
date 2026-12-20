import { useEffect, useState } from 'preact/hooks';
import type { ReviewData } from '../../core/review';
import { send } from '../../lib/messages';
import { plural, timeAgo } from '../../ui/format';
import { Mark } from '../../ui/icons';
import { Menu, useMenu } from '../../ui/Menu';
import { renameItem } from '../../ui/tabActions';

type GroupDecision = 'keep' | 'archive' | 'delete';
type DupDecision = 'one' | 'all';

function weekRange(now = new Date()): string {
  const start = new Date(now.getTime() - 6 * 86_400_000);
  const f = (d: Date, month: boolean) => d.toLocaleDateString(undefined, month ? { day: 'numeric', month: 'long' } : { day: 'numeric' });
  return start.getMonth() === now.getMonth() ? `${f(start, false)} to ${f(now, true)}` : `${f(start, true)} to ${f(now, true)}`;
}

function Choice<T extends string>({ name, value, options, onChange }: { name: string; value: T | undefined; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div class="seg" role="radiogroup" aria-label={name}>
      {options.map(([v, l]) => (
        <button type="button" role="radio" aria-checked={value === v} class={`seg-b seg-${v}`} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function Review() {
  const [data, setData] = useState<ReviewData | null>(null);
  const [groups, setGroups] = useState<Record<string, GroupDecision>>({});
  const [dups, setDups] = useState<Record<string, DupDecision>>({});
  const [done, setDone] = useState<string | null>(null);

  const [rev, setRev] = useState(0);
  const [menu, openMenu, closeMenu] = useMenu();
  useEffect(() => void send({ type: 'reviewData' }).then(setData), [rev]);

  const decided = Object.keys(groups).length + Object.keys(dups).length;
  const total = data ? data.stale.length + data.duplicates.length : 0;

  const apply = async () => {
    await send({
      type: 'reviewApply',
      groups: Object.entries(groups).map(([title, decision]) => ({ title, decision })),
      dups: Object.entries(dups).map(([url, decision]) => ({ url, decision })),
    });
    setDone(`Applied ${plural(decided, 'decision')}. Undo is in the activity log.`);
  };

  if (done) {
    return (
      <main class="rv">
        <Head />
        <p class="rv-done">{done}</p>
        <button class="btn" onClick={() => window.close()}>Close</button>
      </main>
    );
  }

  return (
    <main class="rv">
      <Head />
      <h1>{data ? (total ? `${plural(total, 'thing')} to decide` : 'Nothing to decide this week') : 'Loading…'}</h1>
      {data && total === 0 ? (
        <>
          <p class="muted rv-lede">No parked groups have gone stale and nothing is open twice. Stella will check again next week.</p>
          <button class="btn" onClick={() => void send({ type: 'reviewSkip' }).then(() => window.close())}>Close</button>
        </>
      ) : (
        <p class="muted rv-lede">Takes about a minute. Anything you skip comes back next week.</p>
      )}
      {data && total === 0 ? null : (
      <>

      {data && data.stale.length > 0 && (
        <section>
          <h2 class="lbl">Parked groups you haven't opened</h2>
          <table>
            <thead>
              <tr><th>Group</th><th class="n">Tabs</th><th>Last opened</th><th>Note</th><th><span class="sr">Decision</span></th></tr>
            </thead>
            <tbody>
              {data.stale.map((g) => (
                <tr onContextMenu={(e) => g.groupId != null && openMenu(e, g.title, [renameItem(g.groupId, g.title, () => setRev((r) => r + 1))])}>
                  <td class="rv-title" title="Right-click to rename">{g.title}</td>
                  <td class="n">{g.tabCount}</td>
                  <td class="muted">{timeAgo(g.lastOpened)}</td>
                  <td class="muted rv-note">{g.note ?? ''}</td>
                  <td>
                    <Choice name={`Decision for ${g.title}`} value={groups[g.title]} options={[['keep', 'Keep'], ['archive', 'Archive'], ['delete', 'Delete']]} onChange={(v) => setGroups({ ...groups, [g.title]: v })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {data && data.duplicates.length > 0 && (
        <section>
          <h2 class="lbl">Duplicates across groups</h2>
          <table>
            <thead>
              <tr><th>Page</th><th>Open in</th><th><span class="sr">Decision</span></th></tr>
            </thead>
            <tbody>
              {data.duplicates.map((d) => (
                <tr>
                  <td class="rv-title">{d.title}</td>
                  <td class="muted">{d.groups.join(', ')}</td>
                  <td>
                    <Choice name={`Decision for ${d.title}`} value={dups[d.url]} options={[['one', 'Keep one'], ['all', 'Keep all']]} onChange={(v) => setDups({ ...dups, [d.url]: v })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <p class="muted rv-small">Archived groups leave the popup but stay searchable and in your JSON file.</p>
      <footer class="rv-foot">
        <button class="btn" onClick={() => void send({ type: 'reviewSkip' }).then(() => window.close())}>Skip this week</button>
        <button class="btn-p" disabled={!decided} onClick={() => void apply()}>
          {decided ? `Apply ${plural(decided, 'decision')}` : 'Pick Keep, Archive or Delete'}
        </button>
      </footer>
      </>
      )}
      {menu && <Menu at={menu} onClose={closeMenu} />}
    </main>
  );
}

function Head() {
  return (
    <div class="rv-head">
      <Mark /> <span>Weekly cleanup · {weekRange()}</span>
    </div>
  );
}
