import { useEffect, useState } from 'preact/hooks';
import type { PageMsg } from '../../lib/messages';
import { send } from '../../lib/messages';
import type { Pending } from '../../lib/state';
import { Search, SEARCH_SHORTCUT } from '../../ui/Search';
import { Mark } from '../../ui/icons';

type Listener = (m: PageMsg) => void;
const listeners = new Set<Listener>();
export const bus = {
  emit: (m: PageMsg) => listeners.forEach((l) => l(m)),
  on: (l: Listener) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

const TOAST_MS = 8000;

export function PageUi() {
  const [search, setSearch] = useState(false);
  const [toast, setToast] = useState<{ label: string; logId?: string; key: number } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(
    () =>
      bus.on((m) => {
        if (m.type === 'ui:search') setSearch((s) => !s);
        if (m.type === 'ui:toast') setToast({ label: m.label, logId: m.logId, key: Date.now() });
        if (m.type === 'ui:pending') setPending(m.pending);
      }),
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <>
      {search && (
        <div class="pg-scrim" onMouseDown={(e) => e.target === e.currentTarget && setSearch(false)}>
          <div class="pg-search" role="dialog" aria-label="Stella quick search">
            <Search onClose={() => setSearch(false)} onOpened={() => setSearch(false)} shortcut={SEARCH_SHORTCUT} />
          </div>
        </div>
      )}
      {pending && <PendingCard pending={pending} onDone={() => setPending(null)} />}
      {toast && (
        <div class="pg-toast" role="status" key={toast.key}>
          <span>{toast.label}</span>
          {toast.logId && (
            <button
              type="button"
              onClick={() => {
                void send({ type: 'undo', id: toast.logId! });
                setToast(null);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </>
  );
}

function PendingCard({ pending, onDone }: { pending: Pending; onDone: () => void }) {
  const [name, setName] = useState(pending.kind === 'workingSet' ? pending.name : '');
  const dismiss = () => {
    void send({ type: 'dismissPending' });
    onDone();
  };
  if (pending.kind === 'workingSet') {
    const shown = pending.titles.slice(0, 3);
    const more = pending.titles.length - shown.length;
    return (
      <div class="pg-card" role="dialog" aria-label="Working set suggestion">
        <div class="pg-card-head"><Mark size={14} /> Stella</div>
        <h2>Keep these {pending.tabIds.length} tabs together?</h2>
        <p class="pg-muted">You switched between them {pending.switches} times in the last few minutes.</p>
        <ul class="pg-list">
          {shown.map((t) => <li>{t}</li>)}
          {more > 0 && <li class="pg-muted">{more} more</li>}
        </ul>
        <label class="pg-label">
          Name
          <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <div class="pg-actions">
          <button
            type="button"
            class="pg-primary"
            onClick={() => {
              void send({ type: 'acceptWorkingSet', name });
              onDone();
            }}
          >
            Group them
          </button>
          <button type="button" class="pg-btn" onClick={dismiss}>Not now</button>
        </div>
      </div>
    );
  }
  return (
    <div class="pg-card" role="dialog" aria-label="Rule suggestion">
      <div class="pg-card-head"><Mark size={14} /> Stella</div>
      <h2>Make this a rule?</h2>
      <p class="pg-muted">You moved a tab into {pending.group} by hand.</p>
      <dl class="pg-rule">
        <dt>When URL matches</dt>
        <dd><code>{pending.pattern}</code></dd>
        <dt>Put it in</dt>
        <dd>{pending.group}</dd>
      </dl>
      <div class="pg-actions">
        <button
          type="button"
          class="pg-primary"
          onClick={() => {
            void send({ type: 'acceptRule' });
            onDone();
          }}
        >
          Add rule
        </button>
        <button
          type="button"
          class="pg-btn"
          onClick={() => {
            void send({ type: 'acceptRule' }).then(() => send({ type: 'openOptions' }));
            onDone();
          }}
        >
          Edit
        </button>
        <button type="button" class="pg-btn" onClick={dismiss}>No</button>
      </div>
    </div>
  );
}
