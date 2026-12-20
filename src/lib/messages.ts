/** Messages between the extension pages, the page UI and the background worker. */
import { browser } from 'wxt/browser';
import type { Move, SortPlan } from '../core/plan';
import type { ReviewData } from '../core/review';
import type { SearchItem } from '../core/search';
import type { StellaFile } from '../core/snapshot';
import type { GroupColor, Rule, Settings, WorkingSet } from '../core/types';
import type { LogEntry, Pending, Profile } from './state';

export interface GroupView {
  id: number;
  windowId: number;
  title: string;
  color: GroupColor;
  tabCount: number;
  parked: boolean;
  parkedAt?: number;
  lastUsed: number;
  note?: string;
  tabs: { id: number; title: string; url: string; favIconUrl?: string; discarded: boolean }[];
}

export interface WorkingSetView extends WorkingSet {
  tabs: { id: number; title: string; url: string; favIconUrl?: string }[];
  frozen: boolean;
}

export interface Overview {
  settings: Settings;
  profile: Profile;
  profiles: Profile[];
  loadedTabs: number;
  totalTabs: number;
  groups: GroupView[];
  workingSets: WorkingSetView[];
  pending: Pending | null;
  reviewCount: number;
  reviewDue: boolean;
  lastSnapshotAt: number;
  lastLog?: LogEntry;
}

export interface SearchEntry extends SearchItem {
  tabId?: number;
  groupTitle?: string;
  archivedId?: string;
  favIconUrl?: string;
  /** Colour of the tab's or parked group's group, for a quiet colour cue. */
  groupColor?: GroupColor;
  tabCount?: number;
  profileName?: string;
}

export type Msg =
  | { type: 'overview' }
  | { type: 'sortPreview' }
  | { type: 'sortApply'; moves: Move[]; closeTabIds: number[] }
  | { type: 'undo'; id: string }
  | { type: 'park'; groupId: number; note?: string }
  | { type: 'wake'; groupId: number }
  | { type: 'focusGroup'; groupId: number }
  | { type: 'focusTab'; tabId: number }
  | { type: 'searchData'; allProfiles: boolean }
  | { type: 'openResult'; entry: SearchEntry }
  | { type: 'acceptWorkingSet'; name: string }
  | { type: 'dismissPending' }
  | { type: 'acceptRule' }
  | { type: 'setNote'; title: string; note: string }
  | { type: 'reviewData' }
  | { type: 'reviewApply'; groups: { title: string; decision: 'keep' | 'archive' | 'delete' }[]; dups: { url: string; decision: 'one' | 'all' }[] }
  | { type: 'reviewSkip' }
  | { type: 'exportFile' }
  | { type: 'importText'; text: string }
  | { type: 'restoreArchived'; id: string }
  | { type: 'deleteArchived'; id: string }
  | { type: 'getRules' }
  | { type: 'setRules'; rules: Rule[] }
  | { type: 'setSettings'; settings: Partial<Settings> }
  | { type: 'getLog' }
  | { type: 'switchProfile'; id: string }
  | { type: 'createProfile'; name: string }
  | { type: 'renameProfile'; id: string; name: string }
  | { type: 'snapshotNow' }
  | { type: 'openOptions' }
  | { type: 'openPage'; page: 'review' | 'options' }
  | { type: 'commands' };

export type Replies = {
  overview: Overview;
  sortPreview: SortPlan;
  sortApply: { logId: string | null };
  searchData: SearchEntry[];
  reviewData: ReviewData;
  exportFile: StellaFile;
  importText: { groups: number; tabs: number };
  getRules: Rule[];
  getLog: LogEntry[];
  commands: { name: string; shortcut: string; description: string }[];
};

export type ReplyOf<T extends Msg['type']> = T extends keyof Replies ? Replies[T] : { ok: boolean };

export async function send<M extends Msg>(msg: M): Promise<ReplyOf<M['type']>> {
  const res = await browser.runtime.sendMessage(msg);
  if (res && typeof res === 'object' && 'error' in res) throw new Error(String((res as { error: unknown }).error));
  return res as ReplyOf<M['type']>;
}

/** Messages the background pushes to the page UI content script. */
export type PageMsg =
  | { type: 'ui:search' }
  | { type: 'ui:toast'; label: string; logId?: string }
  | { type: 'ui:pending'; pending: Pending }
  | { type: 'ui:ping' };

/** Broadcast to open extension pages. */
export type Broadcast = { type: 'changed' } | { type: 'snapshot'; file: StellaFile };
