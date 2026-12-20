import { useEffect, useMemo, useState } from 'preact/hooks';
import { movesByTarget, summarizePlan, type SortPlan } from '../../core/plan';
import { send } from '../../lib/messages';
import { plural } from '../../ui/format';
import { Back } from '../../ui/icons';

const LAYER_TEXT: Record<string, string> = {
  manual: 'where you put them',
  workingSet: 'working set',
  rule: 'your rule',
  opener: 'opened from one tab',
  search: 'one search',
  stale: 'untouched for days',
  type: 'same kind of page',
  domain: 'same site',
};

export function SortView({ onBack, onApplied }: { onBack: () => void; onApplied: () => void }) {
  const [plan, setPlan] = useState<SortPlan | null>(null);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [dedupe, setDedupe] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    send({ type: 'sortPreview' }).then(setPlan).catch(() => setPlan({ moves: [], duplicates: [], skipped: [] }));
  }, []);

  const targets = useMemo(() => (plan ? movesByTarget(plan.moves) : []), [plan]);
  const chosen = plan ? plan.moves.filter((m) => !off.has(m.tabId)) : [];
  const closeIds = plan && dedupe ? plan.duplicates.flatMap((d) => d.close.map((t) => t.id)) : [];
  const count = chosen.length + closeIds.length;

  const toggle = (id: number) =>
    setOff((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const apply = async () => {
    setBusy(true);
    await send({ type: 'sortApply', moves: chosen, closeTabIds: closeIds });
    onApplied();
  };

  return (
    <div class="pop">
      <header class="pop-head">
        <div class="pop-brand">
          <button class="btn-ghost" style={{ width: 28, height: 28, marginLeft: -6 }} aria-label="Back" onClick={onBack}>
            <Back />
          </button>
          <span>Sort now</span>
        </div>
        <span class="muted">Preview</span>
      </header>
      <div class="pop-body sort-body">
        {!plan ? (
          <p class="muted">Working out where everything goes…</p>
        ) : (
          <>
            <p class="sort-summary">{summarizePlan(plan)}</p>
            {plan.skipped.map((s) => (
              <p class="muted pop-small sort-skip">
                Skipping <strong>{s.name}</strong>, still in use. Stella won't sort a working set while you work in it.
              </p>
            ))}
            {targets.map((t) => (
              <section class="sort-group">
                <div class="sort-target">
                  <span class="sort-title">{t.title}</span>
                  <span class="muted pop-small">
                    {t.isNew ? 'new group' : `+${t.moves.length}`} · {LAYER_TEXT[t.moves[0].layer] ?? t.moves[0].reason}
                  </span>
                </div>
                {t.moves.map((m) => (
                  <label class="sort-tab">
                    <input type="checkbox" checked={!off.has(m.tabId)} onChange={() => toggle(m.tabId)} />
                    <span class="truncate">{m.title || m.url}</span>
                  </label>
                ))}
              </section>
            ))}
            {plan.duplicates.length > 0 && (
              <section class="sort-group">
                <label class="sort-target sort-dup">
                  <input type="checkbox" checked={dedupe} onChange={() => setDedupe(!dedupe)} />
                  <span class="sort-title">Close duplicates</span>
                  <span class="muted pop-small">keeps the newest</span>
                </label>
                {plan.duplicates.map((d) => (
                  <div class="sort-tab sort-tab-plain">
                    <span class="truncate">{d.keep.title || d.url}</span>
                    <span class="muted pop-small">×{d.close.length + 1}</span>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </div>
      <footer class="pop-foot sort-foot">
        <button class="btn" onClick={onBack}>Cancel</button>
        <button class="btn-p" disabled={!count || busy} onClick={() => void apply()}>
          {count ? `Apply ${plural(count, 'change')}` : 'Nothing to apply'}
        </button>
      </footer>
    </div>
  );
}
