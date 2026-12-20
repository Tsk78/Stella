/** Stored state. `local` survives restarts; `session` holds tab-id keyed data that dies with the browser. */
import { browser } from 'wxt/browser';
import type { CycleState } from '../core/recent';
import type { StellaFile, StoredGroup } from '../core/snapshot';
import type { Rule, Settings, WorkingSet } from '../core/types';
import { withDefaults } from '../core/types';
import type { Activation } from '../core/workingSets';

export interface Profile {
  id: string;
  name: string;
}

export interface GroupMeta {
  note?: string;
  parkedAt?: number;
  lastOpened?: number;
  /** Review said "keep": do not list again until this time. */
  keptUntil?: number;
}

export type UndoOp =
  | { kind: 'move'; tabId: number; windowId: number; fromGroupId: number; fromTitle?: string; fromIndex: number }
  | { kind: 'reopen'; url: string; title: string; windowId: number; index: number; groupTitle?: string }
  | { kind: 'unpark'; title: string }
  | { kind: 'reload'; tabIds: number[] }
  | { kind: 'ungroup'; tabIds: number[] }
  | { kind: 'unarchive'; id: string };

export interface LogEntry {
  id: string;
  at: number;
  label: string;
  ops: UndoOp[];
  undone?: boolean;
  auto: boolean;
}

export interface Global {
  settings: Settings;
  profiles: Profile[];
  activeProfile: string;
  lastReviewAt: number;
  wsAccepted: number;
  lastSnapshotAt: number;
}

export interface ProfileData {
  rules: Rule[];
  groupMeta: Record<string, GroupMeta>;
  archived: StoredGroup[];
  log: LogEntry[];
  dismissed: string[];
  snapshots: { at: number; file: StellaFile }[];
}

export interface ManualLock {
  title: string;
  groupId: number;
}

export type Pending =
  | { kind: 'workingSet'; signature: string; tabIds: number[]; titles: string[]; name: string; switches: number }
  | { kind: 'rule'; pattern: string; group: string; tabId: number };

export interface Session {
  manual: Record<number, ManualLock>;
  workingSets: WorkingSet[];
  history: Activation[];
  mru: number[];
  cycle: CycleState | null;
  /** tabId -> time until which a group change is ours, not the user's. */
  ownMoves: Record<number, number>;
  /** set signature -> time it was dismissed. */
  dismissedSets: Record<string, number>;
  /** New tabs waiting to be sorted once they load or the user leaves them. */
  pendingSort: number[];
  pending: Pending | null;
  dirty: boolean;
  /** groupId -> last title seen, to tell a rename from a group being named for the first time. */
  groupTitles?: Record<number, string>;
}

const DEFAULT_PROFILE: Profile = { id: 'default', name: 'Personal' };

function freshGlobal(): Global {
  return { settings: withDefaults(undefined), profiles: [DEFAULT_PROFILE], activeProfile: DEFAULT_PROFILE.id, lastReviewAt: Date.now(), wsAccepted: 0, lastSnapshotAt: 0 };
}

function freshProfile(): ProfileData {
  return { rules: [], groupMeta: {}, archived: [], log: [], dismissed: [], snapshots: [] };
}

function freshSession(): Session {
  return { manual: {}, workingSets: [], history: [], mru: [], cycle: null, ownMoves: {}, dismissedSets: {}, pendingSort: [], pending: null, dirty: false };
}

export async function getGlobal(): Promise<Global> {
  const { global } = await browser.storage.local.get('global');
  const g = { ...freshGlobal(), ...((global as Partial<Global>) ?? {}) };
  g.settings = withDefaults(g.settings);
  return g;
}

export async function setGlobal(g: Global): Promise<void> {
  await browser.storage.local.set({ global: g });
}

export async function updateGlobal(fn: (g: Global) => void | Global): Promise<Global> {
  const g = await getGlobal();
  const next = fn(g) ?? g;
  await setGlobal(next);
  return next;
}

const pkey = (id: string) => `profile:${id}`;

export async function getProfileData(id?: string): Promise<ProfileData> {
  const pid = id ?? (await getGlobal()).activeProfile;
  const res = await browser.storage.local.get(pkey(pid));
  return { ...freshProfile(), ...((res[pkey(pid)] as Partial<ProfileData>) ?? {}) };
}

export async function updateProfileData(fn: (p: ProfileData) => void | ProfileData, id?: string): Promise<ProfileData> {
  const pid = id ?? (await getGlobal()).activeProfile;
  const p = await getProfileData(pid);
  const next = fn(p) ?? p;
  await browser.storage.local.set({ [pkey(pid)]: next });
  return next;
}

export async function getSession(): Promise<Session> {
  const { session } = await browser.storage.session.get('session');
  return { ...freshSession(), ...((session as Partial<Session>) ?? {}) };
}

export async function updateSession(fn: (s: Session) => void | Session): Promise<Session> {
  const s = await getSession();
  const next = fn(s) ?? s;
  await browser.storage.session.set({ session: next });
  return next;
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
