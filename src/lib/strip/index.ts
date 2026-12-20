/** Picks the tab strip for the browser this build targets. The choice is made at build time. */
import { chromiumStrip } from './chromium';
import type { TabStrip } from './types';

export const strip: TabStrip = chromiumStrip;
export type { StoredTab, StripCaps, TabStrip } from './types';
