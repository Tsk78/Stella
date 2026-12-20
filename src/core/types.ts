/** Plain data shapes shared by the rules engine, the background worker and the UI. */

export type GroupColor =
  | 'grey' | 'blue' | 'red' | 'yellow' | 'green' | 'pink' | 'purple' | 'cyan' | 'orange';

export const NO_GROUP = -1;

export interface TabLite {
  id: number;
  windowId: number;
  index: number;
  url: string;
  title: string;
  pinned: boolean;
  active: boolean;
  discarded: boolean;
  audible?: boolean;
  /** -1 when the tab is not in a group. */
  groupId: number;
  openerTabId?: number;
  /** ms since epoch. Chromium fills this in from version 121. */
  lastAccessed?: number;
}

export interface GroupLite {
  id: number;
  windowId: number;
  title: string;
  color: GroupColor;
  collapsed: boolean;
}

export type RuleMatch =
  | { kind: 'url'; pattern: string }
  | { kind: 'domain'; domains: string[] }
  | { kind: 'title'; keywords: string[] }
  /** Hours are local, 0 to 24. `days` uses Date#getDay, 0 is Sunday. */
  | { kind: 'time'; days: number[]; from: number; to: number };

export interface Rule {
  id: string;
  enabled: boolean;
  group: string;
  match: RuleMatch;
  source: 'user' | 'suggestion';
}

export interface WorkingSet {
  id: string;
  name: string;
  tabIds: number[];
  lastTouched: number;
  createdAt: number;
}

export interface Settings {
  autoSort: boolean;
  groupByType: boolean;
  minGroupSize: number;
  staleDays: number;
  autoParkHours: number;
  /** 0 turns the budget off. Counts loaded (not parked) tabs. */
  tabBudget: number;
  askNoteOnPark: boolean;
  wsSwitches: number;
  wsWindowMin: number;
  wsFreezeMin: number;
  /** After this many accepted suggestions, sets are grouped without asking. 0 = always ask. */
  wsAutoAfter: number;
  snapshotEveryMin: number;
  newTabPage: boolean;
  toasts: boolean;
  /** Colour theme for Stella's pages, popup and page overlay. The new tab stays dark. */
  theme: 'system' | 'light' | 'dark';
  /**
   * Safari only, where groups can't show in the tab bar. 'together' keeps each group's tabs
   * side by side, 'windows' gives each group its own window, 'off' leaves tabs where they are.
   */
  safariLayout: 'together' | 'windows' | 'off';
  /** Safari only: prefix each grouped tab's title with a coloured dot and the group name. */
  safariTitleMarks: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  autoSort: true,
  groupByType: true,
  minGroupSize: 2,
  staleDays: 3,
  autoParkHours: 4,
  tabBudget: 30,
  askNoteOnPark: false,
  wsSwitches: 3,
  wsWindowMin: 10,
  wsFreezeMin: 30,
  wsAutoAfter: 2,
  snapshotEveryMin: 15,
  newTabPage: true,
  toasts: true,
  theme: 'system',
  safariLayout: 'together',
  safariTitleMarks: false,
};

export function withDefaults(partial: Partial<Settings> | undefined): Settings {
  return { ...DEFAULT_SETTINGS, ...(partial ?? {}) };
}
