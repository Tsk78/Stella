/**
 * Recent-tabs switcher. One key cycles the last tabs by recency, across groups.
 * Pressing again within `holdMs` goes one further back; a pause commits the choice.
 */
export const MRU_SIZE = 8;

export function touchMru(mru: number[], tabId: number, size = 32): number[] {
  return [tabId, ...mru.filter((id) => id !== tabId)].slice(0, size);
}

export function removeFromMru(mru: number[], tabId: number): number[] {
  return mru.filter((id) => id !== tabId);
}

export interface CycleState {
  /** Snapshot of the MRU when cycling started, so the order does not shift while cycling. */
  order: number[];
  index: number;
  lastAt: number;
}

export function nextCycle(state: CycleState | null, mru: number[], now: number, holdMs = 1500, depth = MRU_SIZE): { state: CycleState; target: number | null } {
  const continuing = state && now - state.lastAt < holdMs && state.order.length > 1;
  const order = continuing ? state!.order : mru.slice(0, depth);
  if (order.length < 2) return { state: { order, index: 0, lastAt: now }, target: null };
  const index = continuing ? (state!.index + 1) % order.length : 1;
  return { state: { order, index, lastAt: now }, target: order[index] };
}
