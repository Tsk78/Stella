import { browser, type Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { planSort, moveLabel, type Move } from '../core/plan';
import { budgetVictims, groupsToAutoPark, lastUsed } from '../core/park';
import { nextCycle, removeFromMru, touchMru } from '../core/recent';
import { crossGroupDuplicates, reviewDue, staleParked, type ParkedInfo, type ReviewData } from '../core/review';
import { isFrozen, type ClassifyContext } from '../core/rules';
import { searchItems } from '../core/search';
import { parseImport, type StellaFile, type StoredGroup } from '../core/snapshot';
import { suggestRule, suggestionKey } from '../core/suggest';
import type { GroupColor, GroupLite, Rule, TabLite, WorkingSet } from '../core/types';
import { NO_GROUP, withDefaults } from '../core/types';
import { isInternal, normalizeForDedupe } from '../core/url';
import { detectSets, nameForSet, overlaps, pruneSets, setSignature, trimHistory } from '../core/workingSets';
import type { GroupView, MoveTarget, Msg, Overview, PageMsg, SearchEntry, WorkingSetView } from '../lib/messages';
import {
  getGlobal, getProfileData, getSession, uid, updateGlobal, updateProfileData, updateSession,
  type Global, type LogEntry, type ProfileData, type Session, type UndoOp,
} from '../lib/state';
import { allGroups, allTabs, applyMoves, closeTabs, colorFor, focusTab, groupTabs, markOwn, runUndo, strip } from '../lib/tabs';
import type { StoredTab } from '../lib/strip';

const LOG_MAX = 100;
const SNAPSHOT_KEEP = 12;
const SET_DISMISS_MS = 60 * 60_000;

export default defineBackground(() => {
  // Serialize every handler. The worker can be woken by many events at once and they all
  // read-modify-write the same stored state.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch((e) => console.error('[stella]', e));
    return run;
  };

  // Safari keeps groups itself and must match them to tabs again after a restart.
  strip.start();
  void serial(async () => {
    await strip.reconcile();
    // Remember today's group names, so a later rename can be told apart from a first naming.
    const groups = await strip.allGroups();
    await updateSession((s) => void (s.groupTitles = { ...Object.fromEntries(groups.map((g) => [g.id, g.title])), ...s.groupTitles }));
  });

  // ---------- context ----------

  async function snapshotWorld() {
    const [rawTabs, groups, g, p, s] = await Promise.all([allTabs(), allGroups(), getGlobal(), getProfileData(), getSession()]);
    const tabs = await strip.toLite(rawTabs);
    const stored = new Map<number, StoredTab[]>();
    if (!strip.caps.discard) for (const gr of groups) stored.set(gr.id, await strip.storedTabs(gr.id));
    return { rawTabs, tabs, groups, g, p, s, stored };
  }

  function makeCtx(tabs: TabLite[], groups: GroupLite[], g: Global, p: ProfileData, s: Session): ClassifyContext {
    const byId = new Map(groups.map((x) => [x.id, x.title]));
    const manual: Record<number, string> = {};
    for (const [id, lock] of Object.entries(s.manual)) manual[Number(id)] = byId.get(lock.groupId) ?? lock.title;
    return {
      now: Date.now(),
      settings: g.settings,
      rules: p.rules,
      manual,
      workingSets: s.workingSets,
      tabsById: new Map(tabs.map((t) => [t.id, t])),
      groupTitle: (id) => byId.get(id),
    };
  }

  // ---------- log, undo, toasts ----------

  async function log(label: string, ops: UndoOp[], auto: boolean): Promise<LogEntry | null> {
    if (!ops.length) return null;
    const entry: LogEntry = { id: uid(), at: Date.now(), label, ops, auto };
    await updateProfileData((p) => {
      p.log = [entry, ...p.log].slice(0, LOG_MAX);
    });
    await markDirty();
    return entry;
  }

  async function activeTab(): Promise<Browser.tabs.Tab | undefined> {
    const [t] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    return t;
  }

  /** Make sure the page UI script is running in a tab. False on pages extensions cannot touch. */
  async function ensureUi(tabId: number): Promise<boolean> {
    try {
      const pong = await browser.tabs.sendMessage(tabId, { type: 'ui:ping' } satisfies PageMsg).catch(() => null);
      if (pong) return true;
      await browser.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/ui.js'] });
      return true;
    } catch {
      return false;
    }
  }

  async function toPage(msg: PageMsg): Promise<boolean> {
    const t = await activeTab();
    if (!t?.id || isInternal(t.url ?? '')) return false;
    if (!(await ensureUi(t.id))) return false;
    try {
      await browser.tabs.sendMessage(t.id, msg);
      return true;
    } catch {
      return false;
    }
  }

  async function toast(entry: LogEntry | null) {
    if (!entry) return;
    const g = await getGlobal();
    if (!g.settings.toasts) return;
    await toPage({ type: 'ui:toast', label: entry.label, logId: entry.id });
  }

  async function undo(id: string) {
    const p = await getProfileData();
    const entry = p.log.find((e) => e.id === id);
    if (!entry || entry.undone) return;
    await runUndo(entry.ops, { unpark: (t) => unparkMeta(t), unarchive: (aid) => deleteArchived(aid) });
    await updateProfileData((pp) => {
      const e = pp.log.find((x) => x.id === id);
      if (e) e.undone = true;
    });
    await broadcastChanged();
  }

  // ---------- sorting ----------

  async function autoSort(tabIds: number[]) {
    const { tabs, groups, g, p, s } = await snapshotWorld();
    if (!g.settings.autoSort) return;
    const ids = new Set(tabIds.filter((id) => tabs.some((t) => t.id === id && !isInternal(t.url))));
    if (!ids.size) return;
    const plan = planSort(tabs, groups, makeCtx(tabs, groups, g, p, s), { candidates: ids });
    if (!plan.moves.length) return;
    const ops = await applyMoves(plan.moves);
    await toast(await log(moveLabel(plan.moves), ops, true));
  }

  async function sortPreview() {
    const { tabs, groups, g, p, s } = await snapshotWorld();
    return planSort(tabs, groups, makeCtx(tabs, groups, g, p, s), { includeActive: true, dedupe: true });
  }

  async function sortApply(moves: Move[], closeTabIds: number[]) {
    const ops = [...(await applyMoves(moves)), ...(await closeTabs(closeTabIds))];
    const parts: string[] = [];
    if (moves.length) parts.push(moveLabel(moves));
    if (closeTabIds.length) parts.push(`closed ${closeTabIds.length} ${closeTabIds.length === 1 ? 'duplicate' : 'duplicates'}`);
    const entry = await log(parts.join(', ').replace(/^./, (c) => c.toUpperCase()), ops, false);
    await broadcastChanged();
    return entry?.id ?? null;
  }

  // ---------- parking ----------

  async function parkGroup(groupId: number, opts: { auto: boolean; note?: string }) {
    const group = await strip.getGroup(groupId);
    if (!group) return;
    const title = group.title || 'Untitled group';
    const tabs = await strip.toLite(await strip.tabsInGroup(groupId));
    await strip.park(groupId, tabs);
    await updateProfileData((p) => {
      const m = (p.groupMeta[title] ??= {});
      m.parkedAt = Date.now();
      m.lastOpened ??= lastUsed(tabs) || Date.now();
      if (opts.note != null && opts.note.trim()) m.note = opts.note.trim();
    });
    const entry = await log(`Parked ${title}`, [{ kind: 'unpark', title }], opts.auto);
    if (opts.auto) await toast(entry);
    await broadcastChanged();
  }

  async function unparkMeta(title: string) {
    await updateProfileData((p) => {
      const m = p.groupMeta[title];
      if (m) delete m.parkedAt;
    });
    const groups = await strip.findGroups({ title });
    for (const g of groups) {
      // Where parking closed the tabs, undoing it means opening them again.
      if (!strip.caps.discard) await strip.wake(g.id);
      else await strip.updateGroup(g.id, { collapsed: false }).catch(() => undefined);
    }
  }

  async function wakeGroup(groupId: number) {
    const group = await strip.getGroup(groupId);
    if (!group) return;
    const title = group.title || 'Untitled group';
    const focus = await strip.wake(groupId);
    await updateProfileData((p) => {
      const m = (p.groupMeta[title] ??= {});
      delete m.parkedAt;
      m.lastOpened = Date.now();
    });
    if (focus != null) await focusTab(focus);
    await broadcastChanged();
  }

  async function parkingTick() {
    const { tabs, groups, g, p, s } = await snapshotWorld();
    const now = Date.now();
    const parked = new Set(Object.entries(p.groupMeta).filter(([, m]) => m.parkedAt).map(([t]) => t));
    // Groups of working sets still in use are never parked.
    const busy = new Set(s.workingSets.filter((w) => isFrozen(w, now, g.settings.wsFreezeMin)).flatMap((w) => w.tabIds));
    const idle = groupsToAutoPark(groups, tabs, parked, now, g.settings.autoParkHours).filter(
      (gr) => !tabs.some((t) => t.groupId === gr.id && busy.has(t.id)),
    );
    for (const gr of idle) await parkGroup(gr.id, { auto: true });

    // Daily tab budget.
    if (g.settings.tabBudget > 0 && !strip.caps.discard) {
      await budgetByGroups(g.settings.tabBudget, busy);
    } else if (g.settings.tabBudget > 0) {
      const fresh = await strip.toLite(await allTabs());
      const victims = budgetVictims(fresh, g.settings.tabBudget, busy);
      if (victims.length) {
        const done = await strip.discard(victims);
        if (done.length) {
          const entry = await log(`Parked ${done.length} ${done.length === 1 ? 'tab' : 'tabs'} to stay under ${g.settings.tabBudget}`, [{ kind: 'reload', tabIds: done }], true);
          await toast(entry);
        }
      }
    }
    await updateBadge();
  }

  /**
   * Safari cannot unload single tabs, and closing loose tabs would lose them. So the budget
   * parks whole groups, least recently used first, and leaves ungrouped tabs alone.
   */
  async function budgetByGroups(budget: number, busy: Set<number>) {
    const { tabs, groups, p } = await snapshotWorld();
    let open = tabs.length;
    if (open <= budget) return;
    const candidates = groups
      .filter((gr) => !p.groupMeta[gr.title]?.parkedAt)
      .map((gr) => ({ gr, members: tabs.filter((t) => t.groupId === gr.id) }))
      .filter(({ members }) => members.length && !members.some((t) => t.active || t.audible || busy.has(t.id)))
      .sort((a, b) => lastUsed(a.members) - lastUsed(b.members));
    for (const { gr, members } of candidates) {
      if (open <= budget) break;
      await parkGroup(gr.id, { auto: true });
      open -= members.length;
    }
  }

  // ---------- working sets & suggestions ----------

  async function considerWorkingSets() {
    const { tabs, groups, g, s } = await snapshotWorld();
    const now = Date.now();
    const sets = detectSets(s.history, now, { switches: g.settings.wsSwitches, windowMin: g.settings.wsWindowMin });
    const best = sets[0];
    if (!best) return;
    const byId = new Map(tabs.map((t) => [t.id, t]));
    const members = best.tabIds.map((id) => byId.get(id)).filter((t): t is TabLite => !!t && !t.pinned && !isInternal(t.url));
    if (members.length < 2) return;
    const ids = members.map((t) => t.id);
    // Already a set: just keep it fresh, and add newcomers.
    const existing = s.workingSets.find((w) => overlaps(w.tabIds, ids));
    if (existing) {
      const added = ids.filter((id) => !existing.tabIds.includes(id));
      await updateSession((ss) => {
        const w = ss.workingSets.find((x) => x.id === existing.id);
        if (w) {
          w.lastTouched = now;
          w.tabIds = [...new Set([...w.tabIds, ...added])].slice(0, 12);
        }
      });
      if (added.length) await groupSet({ ...existing, tabIds: added }, true);
      return;
    }
    // Already grouped together by the user: nothing to suggest.
    const gids = new Set(members.map((t) => t.groupId));
    if (gids.size === 1 && !gids.has(NO_GROUP)) return;
    const sig = setSignature(ids);
    if (s.dismissedSets[sig] && now - s.dismissedSets[sig] < SET_DISMISS_MS) return;
    if (s.pending?.kind === 'workingSet' && s.pending.signature === sig) return;
    const name = nameForSet(members, s.history);
    if (g.settings.wsAutoAfter > 0 && g.wsAccepted >= g.settings.wsAutoAfter) {
      await createWorkingSet(ids, name, true);
      return;
    }
    const pending = { kind: 'workingSet' as const, signature: sig, tabIds: ids, titles: members.map((t) => t.title), name, switches: best.switches };
    await updateSession((ss) => {
      ss.pending = pending;
    });
    void groups;
    if (!(await toPage({ type: 'ui:pending', pending }))) await updateBadge();
  }

  async function groupSet(ws: WorkingSet, auto: boolean) {
    const tabs = (await strip.toLite(await allTabs())).filter((t) => ws.tabIds.includes(t.id));
    const groups = await allGroups();
    const moves: Move[] = [];
    // Use the window most of the set lives in.
    const win = mode(tabs.map((t) => t.windowId));
    for (const t of tabs) {
      if (t.windowId !== win) continue;
      const existing = groups.find((gr) => gr.windowId === win && gr.title === ws.name);
      if (existing && t.groupId === existing.id) continue;
      moves.push({ tabId: t.id, windowId: win, fromGroupId: t.groupId, toTitle: ws.name, toGroupId: existing?.id ?? null, layer: 'workingSet', reason: 'Working set', title: t.title, url: t.url });
    }
    if (!moves.length) return;
    const ops = await applyMoves(moves);
    const entry = await log(`Grouped ${ws.name}`, ops, auto);
    if (auto) await toast(entry);
  }

  async function createWorkingSet(tabIds: number[], name: string, auto: boolean) {
    const now = Date.now();
    const ws: WorkingSet = { id: uid(), name: name.trim() || 'Working set', tabIds, lastTouched: now, createdAt: now };
    await updateSession((s) => {
      s.workingSets = [...s.workingSets.filter((w) => !overlaps(w.tabIds, tabIds)), ws];
      s.pending = null;
    });
    await groupSet(ws, auto);
    await updateBadge();
    await broadcastChanged();
  }

  async function onManualMove(tabId: number, groupId: number) {
    const title = groupId === NO_GROUP ? '' : ((await strip.getGroup(groupId))?.title ?? '');
    await updateSession((s) => {
      s.manual[tabId] = { title, groupId };
    });
    if (!title) return; // Ungrouped, or a fresh group not named yet. Naming it triggers this again.
    const [p, tab] = await Promise.all([getProfileData(), browser.tabs.get(tabId).catch(() => null)]);
    if (!tab?.url) return;
    const sug = suggestRule(tab.url, title, p.rules, p.dismissed);
    if (!sug) return;
    const pending = { kind: 'rule' as const, pattern: sug.pattern, group: sug.group, tabId };
    await updateSession((s) => {
      s.pending = pending;
    });
    if (!(await toPage({ type: 'ui:pending', pending }))) await updateBadge();
  }

  /**
   * A move the person asked for from Stella's own UI. Tabs from another window follow the
   * group into its window. Afterwards it counts as a manual move, so it can suggest a rule.
   */
  async function moveTabsTo(tabIds: number[], to: MoveTarget) {
    const tabs = (await Promise.all(tabIds.map((id) => browser.tabs.get(id).catch(() => null)))).filter((t): t is Browser.tabs.Tab => !!t?.id && !t.pinned);
    if (!tabs.length) return;
    const ops: UndoOp[] = [];
    for (const t of tabs) {
      const from = await strip.groupIdOf(t);
      ops.push({ kind: 'move', tabId: t.id!, windowId: t.windowId, fromGroupId: from, fromTitle: from !== NO_GROUP ? (await strip.getGroup(from))?.title : undefined, fromIndex: t.index });
    }
    const ids = tabs.map((t) => t.id!);
    await markOwn(ids);
    let label: string;
    let target = NO_GROUP;
    const n = ids.length === 1 ? 'a tab' : `${ids.length} tabs`;
    if ('ungroup' in to) {
      await strip.ungroup(ids);
      label = `Took ${n} out of its group`;
    } else if ('groupId' in to) {
      const g = await strip.getGroup(to.groupId);
      if (!g) return;
      // Where the group's tabs are now. On Safari a group can have moved to a window of its own.
      const members = (await strip.tabsInGroup(g.id)).filter((t) => !ids.includes(t.id!));
      const win = !members.length || members.some((t) => t.windowId === g.windowId) ? g.windowId : mode(members.map((t) => t.windowId));
      const away = ids.filter((id) => tabs.find((t) => t.id === id)!.windowId !== win);
      if (away.length) await browser.tabs.move(away, { windowId: win, index: -1 });
      await strip.group(ids, { groupId: g.id });
      target = g.id;
      label = `Moved ${n} to ${g.title || 'a group'}`;
    } else {
      const title = to.newGroup.trim() || 'New group';
      const win = tabs[0].windowId;
      const away = ids.filter((id) => tabs.find((t) => t.id === id)!.windowId !== win);
      if (away.length) await browser.tabs.move(away, { windowId: win, index: -1 });
      target = await strip.group(ids, { windowId: win });
      await strip.updateGroup(target, { title, color: colorFor(title) });
      label = `Started ${title} with ${n}`;
    }
    const entry = await log(label, ops, false);
    await broadcastChanged();
    // A deliberate move is the best signal there is for a rule. Safari has no other way to get one.
    if (target !== NO_GROUP) await onManualMove(ids[0], target);
    else await updateSession((s) => void ids.forEach((id) => (s.manual[id] = { title: '', groupId: NO_GROUP })));
    return { ok: true, logId: entry?.id };
  }

  async function lockGroup(groupId: number, title: string) {
    const ids = (await strip.tabsInGroup(groupId)).map((t) => t.id!).filter((id) => id != null);
    await updateSession((s) => void ids.forEach((id) => (s.manual[id] = { title, groupId })));
  }

  async function acceptRule() {
    const s = await getSession();
    if (s.pending?.kind !== 'rule') return;
    const { pattern, group } = s.pending;
    const rule: Rule = { id: uid(), enabled: true, group, source: 'suggestion', match: { kind: 'url', pattern } };
    await updateProfileData((p) => {
      p.rules = [rule, ...p.rules];
    });
    await updateSession((ss) => {
      ss.pending = null;
    });
    await updateBadge();
    await broadcastChanged();
  }

  async function dismissPending() {
    const s = await getSession();
    const pend = s.pending;
    if (!pend) return;
    if (pend.kind === 'rule') {
      await updateProfileData((p) => {
        p.dismissed = [...p.dismissed, suggestionKey({ pattern: pend.pattern, group: pend.group })].slice(-200);
      });
    }
    await updateSession((ss) => {
      if (pend.kind === 'workingSet') ss.dismissedSets[pend.signature] = Date.now();
      ss.pending = null;
    });
    await updateBadge();
  }

  // ---------- overview, search, review ----------

  async function overview(): Promise<Overview> {
    const { rawTabs, tabs, groups, g, p, s, stored } = await snapshotWorld();
    const now = Date.now();
    const icons = await strip.iconLookup();
    const fav = new Map(rawTabs.map((t) => [t.id!, t.favIconUrl ?? icons(t.url ?? '')]));
    const groupViews: GroupView[] = groups.map((gr) => {
      const members = tabs.filter((t) => t.groupId === gr.id).sort((a, b) => a.index - b.index);
      const meta = p.groupMeta[gr.title];
      // Tabs a Safari group closed when it was parked. Negative ids: they are not open.
      const kept = (stored.get(gr.id) ?? []).map((t, i) => ({ id: -1 - i, title: t.title, url: t.url, favIconUrl: undefined, discarded: true }));
      return {
        id: gr.id,
        windowId: gr.windowId,
        title: gr.title || 'Untitled group',
        color: gr.color,
        tabCount: members.length + kept.length,
        parked: !!meta?.parkedAt,
        parkedAt: meta?.parkedAt,
        lastUsed: lastUsed(members),
        note: meta?.note,
        tabs: [...members.map((t) => ({ id: t.id, title: t.title, url: t.url, favIconUrl: fav.get(t.id), discarded: t.discarded, lastAccessed: t.lastAccessed })), ...kept],
      };
    });
    const byId = new Map(tabs.map((t) => [t.id, t]));
    const sets: WorkingSetView[] = s.workingSets
      .map((w) => ({
        ...w,
        frozen: isFrozen(w, now, g.settings.wsFreezeMin),
        tabs: w.tabIds.map((id) => byId.get(id)).filter((t): t is TabLite => !!t).map((t) => ({ id: t.id, title: t.title, url: t.url, favIconUrl: fav.get(t.id), lastAccessed: t.lastAccessed })),
      }))
      .sort((a, b) => b.lastTouched - a.lastTouched);
    const review = buildReview(tabs, groups, p, now, g, stored);
    const profile = g.profiles.find((x) => x.id === g.activeProfile) ?? g.profiles[0];
    return {
      settings: g.settings,
      profile,
      profiles: g.profiles,
      loadedTabs: tabs.filter((t) => !t.discarded).length,
      totalTabs: tabs.length,
      groups: groupViews,
      workingSets: sets,
      pending: s.pending,
      reviewCount: review.stale.length + review.duplicates.length,
      reviewDue: reviewDue(g.lastReviewAt, now, review),
      lastSnapshotAt: g.lastSnapshotAt,
      lastLog: p.log.find((e) => !e.undone),
      caps: { discard: strip.caps.discard },
      loose: tabs
        .filter((t) => t.groupId === NO_GROUP && !t.pinned)
        .sort((a, b) => a.windowId - b.windowId || a.index - b.index)
        .map((t) => ({ id: t.id, windowId: t.windowId, title: t.title, url: t.url, favIconUrl: fav.get(t.id), discarded: t.discarded, active: t.active })),
    };
  }

  function parkedInfo(tabs: TabLite[], groups: GroupLite[], p: ProfileData, now: number, stored: Map<number, StoredTab[]>): ParkedInfo[] {
    return groups
      .filter((gr) => p.groupMeta[gr.title]?.parkedAt && (p.groupMeta[gr.title]?.keptUntil ?? 0) < now)
      .map((gr) => {
        const m = p.groupMeta[gr.title]!;
        const members = tabs.filter((t) => t.groupId === gr.id);
        return { title: gr.title, groupId: gr.id, tabCount: members.length + (stored.get(gr.id)?.length ?? 0), lastOpened: m.lastOpened ?? lastUsed(members), note: m.note };
      });
  }

  function buildReview(tabs: TabLite[], groups: GroupLite[], p: ProfileData, now: number, g: Global, stored: Map<number, StoredTab[]>): ReviewData {
    return {
      stale: staleParked(parkedInfo(tabs, groups, p, now, stored), now, g.settings.staleDays),
      duplicates: crossGroupDuplicates(tabs, groups),
    };
  }

  async function reviewData(): Promise<ReviewData> {
    const { tabs, groups, g, p, stored } = await snapshotWorld();
    return buildReview(tabs, groups, p, Date.now(), g, stored);
  }

  async function reviewApply(msg: Extract<Msg, { type: 'reviewApply' }>) {
    const { tabs, groups, stored } = await snapshotWorld();
    const now = Date.now();
    const toClose: number[] = [];
    const forget: number[] = [];
    const archive: StoredGroup[] = [];
    for (const d of msg.groups) {
      const gr = groups.find((x) => x.title === d.title);
      if (!gr) continue;
      const members = tabs.filter((t) => t.groupId === gr.id);
      if (d.decision === 'keep') {
        await updateProfileData((p) => {
          (p.groupMeta[d.title] ??= {}).keptUntil = now + 7 * 86_400_000;
        });
        continue;
      }
      if (d.decision === 'archive') {
        const meta = (await getProfileData()).groupMeta[d.title];
        archive.push({ id: uid(), title: d.title, color: gr.color, note: meta?.note, archivedAt: now, source: 'archive', tabs: [...members.map((t) => ({ url: t.url, title: t.title })), ...(stored.get(gr.id) ?? [])] });
      }
      toClose.push(...members.map((t) => t.id));
      forget.push(gr.id);
      await updateProfileData((p) => {
        delete p.groupMeta[d.title];
      });
    }
    for (const d of msg.dups) {
      if (d.decision !== 'one') continue;
      const copies = tabs.filter((t) => normalizeForDedupe(t.url) === d.url).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
      toClose.push(...copies.slice(1).filter((t) => !t.active && !t.pinned).map((t) => t.id));
    }
    if (archive.length) await updateProfileData((p) => void (p.archived = [...archive, ...p.archived]));
    const ops: UndoOp[] = [...archive.map((a) => ({ kind: 'unarchive' as const, id: a.id })), ...(await closeTabs([...new Set(toClose)]))];
    for (const id of forget) await strip.forget(id);
    await log('Weekly cleanup', ops, false);
    await updateGlobal((g) => void (g.lastReviewAt = now));
    await updateBadge();
    await broadcastChanged();
  }

  async function searchData(allProfiles: boolean): Promise<SearchEntry[]> {
    const { rawTabs, tabs, groups, g, p, stored } = await snapshotWorld();
    const icons = await strip.iconLookup();
    const gById = new Map(groups.map((x) => [x.id, x]));
    const entries: SearchEntry[] = [];
    const mru = (await getSession()).mru;
    const rank = new Map(mru.map((id, i) => [id, i]));
    const ordered = [...rawTabs].sort((a, b) => (rank.get(a.id!) ?? 999) - (rank.get(b.id!) ?? 999));
    for (const t of ordered) {
      const lite = tabs.find((x) => x.id === t.id)!;
      const gr = lite.groupId !== NO_GROUP ? gById.get(lite.groupId) : undefined;
      const parked = gr && p.groupMeta[gr.title]?.parkedAt;
      if (parked) continue;
      entries.push({ key: `t${t.id}`, kind: 'tab', title: lite.title, url: lite.url, group: gr?.title, groupColor: gr?.color, note: gr ? p.groupMeta[gr.title]?.note : undefined, tabId: lite.id, groupId: gr?.id, favIconUrl: t.favIconUrl ?? icons(lite.url) });
    }
    for (const gr of groups) {
      const m = p.groupMeta[gr.title];
      if (!m?.parkedAt) continue;
      const members = [...tabs.filter((t) => t.groupId === gr.id), ...(stored.get(gr.id) ?? [])];
      entries.push({ key: `p${gr.id}`, kind: 'parked', title: gr.title, groupId: gr.id, groupColor: gr.color, url: members.map((t) => t.url + ' ' + t.title).join(' '), note: m.note, groupTitle: gr.title, tabCount: members.length });
    }
    const profiles = allProfiles ? g.profiles : g.profiles.filter((x) => x.id === g.activeProfile);
    for (const prof of profiles) {
      const data = prof.id === g.activeProfile ? p : await getProfileData(prof.id);
      for (const a of data.archived) {
        entries.push({ key: `a${a.id}`, kind: 'archived', title: a.title, url: a.tabs.map((t) => t.url + ' ' + t.title).join(' '), note: a.note, archivedId: a.id, tabCount: a.tabs.length, profileName: allProfiles ? prof.name : undefined });
      }
    }
    void searchItems;
    return entries;
  }

  async function openResult(e: SearchEntry) {
    if (e.kind === 'tab' && e.tabId != null) return focusTab(e.tabId);
    if (e.kind === 'parked' && e.groupTitle) {
      const gr = (await strip.findGroups({ title: e.groupTitle }))[0];
      if (gr) return wakeGroup(gr.id);
    }
    if (e.kind === 'archived' && e.archivedId) return restoreArchived(e.archivedId);
  }

  async function restoreArchived(id: string) {
    const g = await getGlobal();
    let found: StoredGroup | undefined;
    for (const prof of g.profiles) {
      found = (await getProfileData(prof.id)).archived.find((a) => a.id === id);
      if (found) break;
    }
    if (!found) return;
    const win = (await browser.windows.getLastFocused()).id;
    const ids: number[] = [];
    for (const t of found.tabs) {
      const tab = await browser.tabs.create({ url: t.url, windowId: win, active: ids.length === 0 });
      if (tab.id != null) ids.push(tab.id);
    }
    if (ids.length) {
      await markOwn(ids);
      const gid = await groupTabs(ids, { windowId: win! });
      await strip.updateGroup(gid, { title: found.title, color: found.color ?? colorFor(found.title) });
      if (found.note) await updateProfileData((p) => void ((p.groupMeta[found!.title] ??= {}).note = found!.note));
    }
    await deleteArchived(id);
    await broadcastChanged();
  }

  async function deleteArchived(id: string) {
    const g = await getGlobal();
    for (const prof of g.profiles) {
      await updateProfileData((p) => void (p.archived = p.archived.filter((a) => a.id !== id)), prof.id);
    }
  }

  // ---------- snapshots & files ----------

  async function buildFile(): Promise<StellaFile> {
    const { tabs, groups, g, p, stored } = await snapshotWorld();
    // Groups count too: a parked Safari group can outlive every tab of its window.
    const windows = [...new Set([...tabs.map((t) => t.windowId), ...groups.map((gr) => gr.windowId)])].map((wid) => {
      const wt = tabs.filter((t) => t.windowId === wid).sort((a, b) => a.index - b.index);
      return {
        groups: groups
          .filter((gr) => gr.windowId === wid)
          .map((gr) => ({
            title: gr.title,
            color: gr.color,
            parked: !!p.groupMeta[gr.title]?.parkedAt,
            note: p.groupMeta[gr.title]?.note,
            tabs: [...wt.filter((t) => t.groupId === gr.id).map((t) => ({ url: t.url, title: t.title, pinned: t.pinned || undefined })), ...(stored.get(gr.id) ?? [])],
          })),
        ungrouped: wt.filter((t) => t.groupId === NO_GROUP && !isInternal(t.url)).map((t) => ({ url: t.url, title: t.title, pinned: t.pinned || undefined })),
      };
    });
    const profile = g.profiles.find((x) => x.id === g.activeProfile) ?? g.profiles[0];
    return { app: 'stella', version: 1, savedAt: new Date().toISOString(), profile, windows, archived: p.archived, rules: p.rules, settings: g.settings };
  }

  async function snapshot(force = false) {
    const g = await getGlobal();
    const s = await getSession();
    const due = Date.now() - g.lastSnapshotAt >= g.settings.snapshotEveryMin * 60_000;
    if (!force && !s.dirty && !due) return;
    const file = await buildFile();
    const now = Date.now();
    await updateProfileData((p) => {
      p.snapshots = [{ at: now, file }, ...p.snapshots].slice(0, SNAPSHOT_KEEP);
    });
    await updateGlobal((gg) => void (gg.lastSnapshotAt = now));
    await updateSession((ss) => void (ss.dirty = false));
    // Open extension pages hold the sync file handle and write it.
    browser.runtime.sendMessage({ type: 'snapshot', file }).catch(() => undefined);
  }

  async function importText(text: string) {
    const groups = parseImport(text);
    const now = Date.now();
    const stored: StoredGroup[] = groups.map((gr) => ({ id: uid(), title: gr.title, note: gr.note, tabs: gr.tabs, archivedAt: now, source: 'import' }));
    await updateProfileData((p) => void (p.archived = [...stored, ...p.archived]));
    await broadcastChanged();
    return { groups: stored.length, tabs: stored.reduce((n, x) => n + x.tabs.length, 0) };
  }

  async function markDirty() {
    await updateSession((s) => void (s.dirty = true));
  }

  async function broadcastChanged() {
    browser.runtime.sendMessage({ type: 'changed' }).catch(() => undefined);
  }

  async function updateBadge() {
    const [s, g] = await Promise.all([getSession(), getGlobal()]);
    let text = '';
    if (s.pending) text = '1';
    else {
      const { tabs, groups, p, stored } = await snapshotWorld();
      if (reviewDue(g.lastReviewAt, Date.now(), buildReview(tabs, groups, p, Date.now(), g, stored))) text = '•';
    }
    await browser.action.setBadgeBackgroundColor({ color: '#2C4BD1' });
    await browser.action.setBadgeText({ text });
  }

  // ---------- commands ----------

  async function openPopupView(view: 'sort' | 'search') {
    await browser.storage.session.set({ popupView: view });
    try {
      await browser.action.openPopup();
    } catch {
      const url = browser.runtime.getURL(`/popup.html?view=${view}&window=1`);
      await browser.windows.create({ url, type: 'popup', width: 400, height: 660 });
    }
  }

  async function onCommand(cmd: string) {
    if (cmd === 'quick-search') {
      if (!(await toPage({ type: 'ui:search' }))) await openPopupView('search');
    } else if (cmd === 'sort-now') {
      await openPopupView('sort');
    } else if (cmd === 'recent-tabs') {
      const s = await getSession();
      const live = new Set((await allTabs()).map((t) => t.id!));
      const mru = s.mru.filter((id) => live.has(id));
      const { state, target } = nextCycle(s.cycle, mru, Date.now());
      await updateSession((ss) => void (ss.cycle = state));
      if (target != null) await focusTab(target);
      // Commit the choice to the front of the list once the user stops pressing.
      setTimeout(() => {
        void serial(async () => {
          const ss = await getSession();
          if (!ss.cycle || Date.now() - ss.cycle.lastAt < 1400) return;
          const chosen = ss.cycle.order[ss.cycle.index];
          await updateSession((x) => {
            if (chosen != null) x.mru = touchMru(x.mru, chosen);
            x.cycle = null;
          });
        });
      }, 1600);
    }
  }

  // ---------- events ----------

  browser.runtime.onInstalled.addListener(() => void serial(setup));
  browser.runtime.onStartup.addListener(() => void serial(setup));

  async function setup() {
    const g = await getGlobal();
    await browser.storage.local.set({ global: g }); // write defaults on first run
    await browser.alarms.create('tick', { periodInMinutes: 1 });
    await browser.alarms.create('park', { periodInMinutes: 5 });
    await snapshot(true);
    await updateBadge();
  }

  browser.alarms.onAlarm.addListener((a) =>
    void serial(async () => {
      if (a.name === 'tick') await snapshot();
      if (a.name === 'park') await parkingTick();
    }),
  );

  browser.tabs.onCreated.addListener((tab) =>
    void serial(async () => {
      if (tab.id == null) return;
      await updateSession((s) => void (s.pendingSort = [...s.pendingSort.filter((x) => x !== tab.id), tab.id!].slice(-50)));
      await markDirty();
    }),
  );

  browser.tabs.onUpdated.addListener((tabId, info, tab) =>
    void serial(async () => {
      if (info.groupId !== undefined) {
        const s = await getSession();
        const own = (s.ownMoves[tabId] ?? 0) > Date.now();
        if (!own) await onManualMove(tabId, info.groupId);
        await markDirty();
      }
      if (info.status === 'complete' || info.url) {
        const s = await getSession();
        if (s.pendingSort.includes(tabId) && !tab.active && tab.url && !isInternal(tab.url)) {
          await updateSession((ss) => void (ss.pendingSort = ss.pendingSort.filter((x) => x !== tabId)));
          await autoSort([tabId]);
        }
        await markDirty();
      }
    }),
  );

  browser.tabs.onActivated.addListener(({ tabId, windowId }) =>
    void serial(async () => {
      const now = Date.now();
      const g = await getGlobal();
      const s0 = await getSession();
      const cycling = s0.cycle && now - s0.cycle.lastAt < 1500;
      // The tab we just left may be waiting to be sorted.
      const previous = s0.mru.find((id) => id !== tabId);
      await updateSession((s) => {
        if (!cycling) s.mru = touchMru(s.mru, tabId);
        s.history = trimHistory([...s.history, { tabId, at: now }], now, g.settings.wsWindowMin);
        for (const w of s.workingSets) if (w.tabIds.includes(tabId)) w.lastTouched = now;
      });
      const leftPending = previous != null && s0.pendingSort.includes(previous);
      if (leftPending) {
        await updateSession((s) => void (s.pendingSort = s.pendingSort.filter((x) => x !== previous)));
        await autoSort([previous]);
      }
      // Opening a parked group's tab wakes the group's bookkeeping.
      const tab = await browser.tabs.get(tabId).catch(() => null);
      const gid = tab ? await strip.groupIdOf(tab) : NO_GROUP;
      // One open tab does not wake a parked group while the rest still sleep: on Safari they are
      // closed and stored, on Brave unloaded. "Wake this tab" relies on that.
      if (gid !== NO_GROUP) {
        const gr = await strip.getGroup(gid);
        const asleep = (await strip.storedTabs(gid)).length > 0 || (await strip.tabsInGroup(gid)).some((t) => t.id !== tabId && t.discarded);
        if (gr?.title) {
          await updateProfileData((p) => {
            const m = (p.groupMeta[gr.title!] ??= {});
            m.lastOpened = now;
            if (!asleep) delete m.parkedAt;
          });
        }
      }
      if (!cycling) await considerWorkingSets();
      void windowId;
    }),
  );

  browser.tabs.onRemoved.addListener((tabId) =>
    void serial(async () => {
      await updateSession((s) => {
        s.mru = removeFromMru(s.mru, tabId);
        delete s.manual[tabId];
        s.pendingSort = s.pendingSort.filter((x) => x !== tabId);
        s.workingSets = pruneSets(s.workingSets, new Set(s.workingSets.flatMap((w) => w.tabIds).filter((x) => x !== tabId)));
        if (s.pending?.kind === 'workingSet' && s.pending.tabIds.includes(tabId)) s.pending = null;
        s.dirty = true;
      });
    }),
  );

  strip.onGroupUpdated((group) =>
    void serial(async () => {
      const s = await getSession();
      // A rename (a named group given a new name, in the tab strip or in Stella) is a choice the
      // person made: lock its tabs to it, so Sort now and rules never pull them back out.
      const before = s.groupTitles?.[group.id];
      if (group.title !== before) {
        await updateSession((ss) => void ((ss.groupTitles ??= {})[group.id] = group.title ?? ''));
        if (before && group.title) {
          await lockGroup(group.id, group.title);
          // Notes and parking state are keyed by name, so they follow a rename made in the tab strip.
          const now = group.title;
          await updateProfileData((p) => {
            if (p.groupMeta[before] && !p.groupMeta[now]) {
              p.groupMeta[now] = p.groupMeta[before];
              delete p.groupMeta[before];
            }
          });
        }
      }
      // A group named after a manual move: record the name, and maybe suggest a rule.
      const tabsInIt = Object.entries(s.manual).filter(([, lock]) => lock.groupId === group.id && lock.title !== group.title);
      if (tabsInIt.length) {
        await updateSession((ss) => {
          for (const [id] of tabsInIt) ss.manual[Number(id)] = { title: group.title ?? '', groupId: group.id };
        });
        const firstId = Number(tabsInIt[0][0]);
        if (group.title && !(s.ownMoves[firstId] > Date.now())) await onManualMove(firstId, group.id);
      }
      await markDirty();
    }),
  );

  browser.commands.onCommand.addListener((cmd) => void serial(() => onCommand(cmd)));

  browser.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
    const msg = raw as Msg;
    if (!msg || typeof msg !== 'object' || !('type' in msg)) return false;
    if (msg.type === ('snapshot' as never) || msg.type === ('changed' as never)) return false;
    serial(() => handle(msg))
      .then((r) => sendResponse(r ?? { ok: true }))
      .catch((e) => sendResponse({ error: String(e?.message ?? e) }));
    return true;
  });

  async function handle(msg: Msg): Promise<unknown> {
    switch (msg.type) {
      case 'overview':
        return overview();
      case 'sortPreview':
        return sortPreview();
      case 'sortApply':
        return { logId: await sortApply(msg.moves, msg.closeTabIds) };
      case 'undo':
        return undo(msg.id);
      case 'park':
        return parkGroup(msg.groupId, { auto: false, note: msg.note });
      case 'wake':
        return wakeGroup(msg.groupId);
      case 'focusGroup': {
        if ((await strip.storedTabs(msg.groupId)).length) return wakeGroup(msg.groupId);
        const [t] = await strip.tabsInGroup(msg.groupId);
        await strip.updateGroup(msg.groupId, { collapsed: false }).catch(() => undefined);
        if (t?.id != null) await focusTab(t.id);
        return;
      }
      case 'focusTab':
        return focusTab(msg.tabId);
      case 'moveTabs':
        return moveTabsTo(msg.tabIds, msg.to);
      case 'closeTabs': {
        const ops = await closeTabs(msg.tabIds);
        const entry = await log(`Closed ${msg.tabIds.length === 1 ? 'a tab' : `${msg.tabIds.length} tabs`}`, ops, false);
        await broadcastChanged();
        return { ok: true, logId: entry?.id };
      }
      case 'parkedTab': {
        if (msg.tabId < 0) {
          // A Safari parked group keeps closed tabs as stored links; ids count down from -1.
          const opened = await strip.takeStored(msg.groupId, -1 - msg.tabId, msg.action === 'wake');
          if (opened != null) await focusTab(opened);
        } else if (msg.action === 'wake') {
          await strip.updateGroup(msg.groupId, { collapsed: false }).catch(() => undefined);
          await focusTab(msg.tabId);
          const t = await browser.tabs.get(msg.tabId).catch(() => null);
          if (t?.discarded) await browser.tabs.reload(msg.tabId).catch(() => undefined);
        } else {
          await log('Removed a tab from a parked group', await closeTabs([msg.tabId]), false);
        }
        return broadcastChanged();
      }
      case 'sleepTabs': {
        const live = (await Promise.all(msg.tabIds.map((id) => browser.tabs.get(id).catch(() => null)))).filter((t): t is Browser.tabs.Tab => !!t);
        const done = await strip.discard(await strip.toLite(live));
        await broadcastChanged();
        return { ok: done.length > 0 };
      }
      case 'editGroup': {
        const patch: { title?: string; color?: GroupColor } = {};
        if (msg.title != null && msg.title.trim()) patch.title = msg.title.trim();
        if (msg.color) patch.color = msg.color;
        if (patch.title) {
          // Notes and parking state are keyed by title, so they follow the rename.
          const old = (await strip.getGroup(msg.groupId))?.title;
          if (old && old !== patch.title) {
            await updateProfileData((p) => {
              if (p.groupMeta[old] && !p.groupMeta[patch.title!]) {
                p.groupMeta[patch.title!] = p.groupMeta[old];
                delete p.groupMeta[old];
              }
            });
          }
        }
        await strip.updateGroup(msg.groupId, patch);
        if (patch.title) await lockGroup(msg.groupId, patch.title);
        return broadcastChanged();
      }
      case 'searchData':
        return searchData(msg.allProfiles);
      case 'openResult':
        return openResult(msg.entry);
      case 'acceptWorkingSet': {
        const s = await getSession();
        if (s.pending?.kind !== 'workingSet') return;
        await updateGlobal((g) => void (g.wsAccepted += 1));
        return createWorkingSet(s.pending.tabIds, msg.name || s.pending.name, false);
      }
      case 'dismissPending':
        return dismissPending();
      case 'acceptRule':
        return acceptRule();
      case 'setNote':
        await updateProfileData((p) => {
          const m = (p.groupMeta[msg.title] ??= {});
          if (msg.note.trim()) m.note = msg.note.trim();
          else delete m.note;
        });
        return broadcastChanged();
      case 'reviewData':
        return reviewData();
      case 'reviewApply':
        return reviewApply(msg);
      case 'reviewSkip':
        await updateGlobal((g) => void (g.lastReviewAt = Date.now()));
        return updateBadge();
      case 'exportFile':
        return buildFile();
      case 'importText':
        return importText(msg.text);
      case 'restoreArchived':
        return restoreArchived(msg.id);
      case 'deleteArchived':
        await deleteArchived(msg.id);
        return broadcastChanged();
      case 'getRules':
        return (await getProfileData()).rules;
      case 'setRules':
        await updateProfileData((p) => void (p.rules = msg.rules));
        return broadcastChanged();
      case 'setSettings':
        await updateGlobal((g) => void (g.settings = withDefaults({ ...g.settings, ...msg.settings })));
        if ('safariLayout' in msg.settings || 'safariTitleMarks' in msg.settings) await strip.applyLayout();
        return broadcastChanged();
      case 'getLog':
        return (await getProfileData()).log;
      case 'switchProfile':
        await updateGlobal((g) => {
          if (g.profiles.some((p) => p.id === msg.id)) g.activeProfile = msg.id;
        });
        return broadcastChanged();
      case 'createProfile': {
        const id = uid();
        await updateGlobal((g) => {
          g.profiles = [...g.profiles, { id, name: msg.name.trim() || 'New profile' }];
          g.activeProfile = id;
        });
        return broadcastChanged();
      }
      case 'renameProfile':
        await updateGlobal((g) => {
          const p = g.profiles.find((x) => x.id === msg.id);
          if (p && msg.name.trim()) p.name = msg.name.trim();
        });
        return broadcastChanged();
      case 'openOptions':
        return browser.runtime.openOptionsPage();
      case 'openPage':
        return void (await browser.tabs.create({ url: browser.runtime.getURL(`/${msg.page}.html` as '/options.html') }));
      case 'snapshotNow':
        return snapshot(true);
      case 'commands': {
        const cmds = await browser.commands.getAll();
        return cmds.filter((c) => c.name && !c.name.startsWith('_')).map((c) => ({ name: c.name!, shortcut: c.shortcut ?? '', description: c.description ?? '' }));
      }
    }
  }
});

function mode(xs: number[]): number {
  const c = new Map<number, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? xs[0];
}
