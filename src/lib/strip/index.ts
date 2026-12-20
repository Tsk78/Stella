/** Picks the tab strip for the browser this build targets. The choice is made at build time, so
 * the Brave bundle carries no Safari code and the other way round. */
import { chromiumStrip } from './chromium';
import { safariStrip } from './safari';
import type { TabStrip } from './types';

export const strip: TabStrip = import.meta.env.BROWSER === 'safari' ? safariStrip : chromiumStrip;
export type { StoredTab, StripCaps, TabStrip } from './types';
