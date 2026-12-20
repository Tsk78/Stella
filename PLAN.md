# Stella: tab sorter plan

Living doc. Last updated 2026-12-20.

A personal, open source project. Not a commercial product.

## Goals

1. Sort similar tabs into groups.
2. Sync tabs across Safari, Brave and iPhone.
3. Make it intuitive.

Auto-sorting is the core. Build that first. Add other features only where sorting or sync needs them.

## Build order

The full Mac app is the lowest priority (Suraj, 2026-12-20). Each phase should be usable on its own.

| Phase | What ships | Features |
|---|---|---|
| 1 | Brave/Chromium extension | Rules engine and suggestions, native tab groups (1), snapshots (2), search and dedupe (3), JSON export (6), parking (7), quick search in-browser hotkey (8), profiles (9), undo (10), tab budget (12), group notes (13), weekly review (14), working sets (15), recent-tabs switcher (16), Sort now (17), new tab page (18) |
| 2 | Safari web extension | Same feature set where Safari allows it. Ships inside the minimal Xcode container app Safari requires. This is not the full Mac app. |
| 3 | Sync and iPhone app | iCloud sync (4), iPhone viewer (5), handoff to iPhone (11) |
| 4 | Full Mac app | Mac sidebar (19), system-wide hotkey, iCloud relay for Brave |

Catch: the sync design uses the Mac app as Brave's route to iCloud. With the Mac app deferred to phase 4, Brave has no path into iCloud sync in phase 3. Interim answer: a locally stored JSON file. See decisions.

## Prior art

Used for feature ideas only. Source: [supasidebar.com tab manager roundup](https://supasidebar.com/blog/best-tab-manager-extension-chrome-2026). The article is written by SupaSidebar's founder and pushes their macOS app.

| Tool | What it does | Browsers | Grouping | Sync | Known problems |
|---|---|---|---|---|---|
| Tab Manager Plus | Popup list with search, finds duplicates, drag across windows. Open source. | Chrome, Firefox | Manual only | None | No workspaces or native groups |
| Workona | Project workspaces, tab suspension, notes | Chrome, Edge, Firefox, Safari web app | By workspace | Cloud | Account needed |
| OneTab | Collapses all tabs into a list of links | Chrome, Firefox, Edge, Safari | Folders | Encrypted | Saving is manual, loses native groups |
| Session Buddy | Auto snapshots, collections, export | Chrome, Edge | Collections | None | 3.3 stars after MV3 rewrite, snapshots can stall |
| TabGroup Vault | Saves and restores native tab groups | Chrome, Brave, Edge, Vivaldi | Keeps existing groups | Google Drive | No Safari |
| Toby | Visual boards on the new tab page | Chrome, Edge, iOS and Android apps | Manual boards | Across its apps | Takes over new tab, no native groups |
| Tab Session Manager | Auto saves sessions, keeps groups. Open source. | Chrome, Firefox, Edge | Keeps existing groups | Google Drive | 3.5 stars, sync and restore bugs |
| Auto Tab Discard | Frees RAM, tabs stay visible. Open source. | Not stated | None | None | Only does memory |

### What none of them do

- Sort tabs automatically. Every one makes you group tabs yourself.
- Cover Safari, Brave and iPhone together.

### Technical lessons

- Safari is the hard part. Safari extensions have to ship inside a native Mac/iOS app built in Xcode.
- Brave supports Chrome's native tab groups API. TabGroup Vault shows this.

## Features

### Adopt

| # | Feature | Borrowed from | Notes |
|---|---|---|---|
| 1 | Native tab groups | TabGroup Vault | Write rule output into real Chrome/Brave groups so they show in the tab strip. Safari 17+ has Tab Groups but no extension API to create them, so Safari groups live in our own sidebar. Verify against current WebKit docs. |
| 2 | Auto snapshots | Session Buddy, Tab Session Manager | Save on window close and on a timer. Sync builds on this because it needs a known state. |
| 3 | Search and duplicate finding | Tab Manager Plus | Cheap to build. Merging duplicates doubles as a sorting rule. |
| 4 | iCloud sync, no server | Toby, Workona (idea of cross-device sync) | Browser sync stays inside one vendor, so we need our own. Sync through the user's own iCloud. See the sync section. |
| 5 | iPhone app | Toby | Viewer first: read groups, open a tab, send it to the Mac. Sorting inside mobile Safari comes later. |
| 6 | JSON export and import | Session Buddy, Tab Session Manager | Import from other tools. Data is never locked in. |
| 7 | Tab parking | Auto Tab Discard, OneTab | Moved from Skip at Suraj's request. See the parking section. |
| 8 | Quick search hotkey | Tab Manager Plus (search) | Added at Suraj's request. See the quick search section. |
| 9 | Profiles | Brave, Chromium, Safari 17+ | Added at Suraj's request. See the profiles section. |
| 10 | Undo for every automatic move | New | Toast like "Moved to Research, undo". Log every rule action. Auto-sorting only feels safe if being wrong is cheap. Without undo, people turn rules off. |
| 11 | Handoff to iPhone | New | One hotkey sends a tab or group to the phone. It lands in the app's "Up next" list. Mostly sync plumbing on top of the iPhone viewer. |
| 12 | Daily tab budget | New | Customisable cap, default 30 open tabs. Users set the number, or turn the budget off. Past it, the least-used tab gets parked. Turns parking into a habit. |
| 13 | Group notes | Workona (notes) | Optionally add a one-line "why I opened this" note when parking a group. The prompt is off by default. Users turn it on in settings. It never blocks parking. Notes are searchable in quick search. Lives on groups that already exist. |
| 14 | Weekly cleanup review | New | Once a week, one screen lists stale parked groups and duplicates with Keep, Archive and Delete. Every tool in the prior art table lets saved tabs pile up forever. |
| 15 | Working sets | New | Groups tabs by how you switch between them, so a doc and its sources stay together. See the working sets section. |
| 16 | Recent-tabs switcher | New | One hotkey cycles your last 5 to 8 tabs by recency, across groups. Built on quick search. |
| 17 | Sort now / Clean up button | New | Manual trigger with a hotkey. See the working sets section. |
| 18 | New tab page | Toby | Moved from Skip at Suraj's request. Makes each new tab useful. See the new tab section. |
| 19 | Native Mac sidebar | SupaSidebar | Added at Suraj's request. One sidebar across Safari and Brave, alongside the extensions. See the Mac sidebar section. |

### Skip

- **Workspaces.** Rule-based groups already do this job. A second layer would confuse people.
- **Collapsing all tabs into a list (OneTab).** Our groups keep tabs open, so this works against the approach. Parking reuses the idea but only per group.
- **AI-heavy features, like page summaries.** Hold off until the rules engine works well. Summaries are expensive and don't fix sorting.

### New, found in none of the prior art

- **Rules engine.** Sort by domain, title keyword, time open, or where the tab was opened from.
- **Rule suggestions.** The first time someone groups tabs by hand, suggest a rule from it. Nobody has to write rules from scratch. This is the main answer to "make it intuitive".

## Sync

Suggestion from the project chat, not yet verified. No server to run.

- The Mac app syncs through the user's own iCloud, using a CloudKit private database.
- The Brave extension reaches iCloud through native messaging to the Mac app. Brave sync needs the Mac app installed.
- The iPhone app reads the same CloudKit data.
- Sync tab metadata only: URLs, titles, groups, profiles, parked state, notes.

## Tab parking

Goal: free up memory from saved groups you don't plan to look at right now. Parking works on a whole group, so "park this group" is one action.

### Per platform

| Platform | How parking works |
|---|---|
| Brave / Chrome | `chrome.tabs.discard()` unloads each tab but keeps it in the strip. It reloads on click. Same method as Auto Tab Discard. |
| Safari | No discard API for extensions. Close the group's tabs and store their URLs. Waking the group reopens them. Verify against current WebKit docs. |
| iPhone | iOS already unloads background tabs. Parked groups show in the app as lists you can reopen. |

### Rules

- Auto-park a group after it's untouched for 4 hours by default. User can change it.
- Never park pinned tabs, tabs playing audio, or tabs with unsaved form input.
- Show parked groups greyed out with a tab count. One click wakes the whole group.
- Parked groups sync as plain URL lists. Park on the Mac, reopen on the iPhone.

## Quick search

A hotkey opens a search box over all your tabs. Type, press Enter, land on the tab.

- **Scope.** Open tabs, parked groups and synced iPhone tabs.
- **Matching.** Fuzzy match on titles and URLs.
- **Enter.** Switches to an open tab. Restores a parked or synced one.
- **In the browser.** Use the WebExtensions `commands` API. It works in Chrome, Brave and Safari web extensions, and users can rebind the key. Verify Safari's support against current WebKit docs.
- **System-wide.** A hotkey that works outside the browser needs the native Mac app. Safari already requires that app, so no extra cost.

## Profiles

Work like Brave and Chromium profiles: separate sets of tabs, groups and rules for separate parts of your life.

- **How browsers do it.** In Chromium and Brave each profile runs its own copy of the extension. One copy can't see another profile's tabs. Safari 17+ and iOS 17+ also have profiles.
- **Data model.** A profile is the top-level namespace. Rules, groups, snapshots and parked groups all belong to one profile.
- **Mapping.** Each browser profile maps to one of ours. Brave "Work" and Safari "Work" sync as one profile.
- **Quick search.** Searches the current profile by default. A toggle searches all profiles.
- **Opening a result from another profile.** Switch to that browser profile rather than dragging the tab across. Extensions have no API to open a window in another Chromium profile, so this likely goes through the native Mac app (launching Brave with that profile). Fairly sure, verify.

## Sorting rules

### Build first

These three cover most real cases.

1. **Opener chain.** A tab opened from another tab joins that tab's group. Chromium exposes `openerTabId`. Catches research rabbit holes better than domain rules.
2. **Domain with aliases.** Treat docs.google.com and drive.google.com as one "Google Docs" group. Strip `www.` and `m.`. Plain domain matching splits groups that belong together.
3. **URL path patterns.** Match `github.com/yourorg/*` instead of all of github.com. Separates work from personal on the same site.

### Next

4. **Time and context.** Work hours go to Work, evenings to Personal. Cheap and surprisingly accurate.
5. **Content type.** Videos, docs, shopping carts, PRs and issues. URL patterns detect most of these without reading the page.
6. **Search session.** Tabs opened from one Google results page form a group named after the query.
7. **Staleness.** Tabs untouched for 3+ days go to an "Old" group. This feeds auto-park.

### Later, only if needed

8. **Title similarity with on-device embeddings.** Clusters tabs by topic across sites. Most impressive, also most likely to group badly. Untested guess that it beats rules on messy research. Test before committing.

### Precedence

1. Manual moves always win. The tab stays where you put it.
2. Working sets.
3. Pinned rules.
4. Opener chain.
5. Type and domain rules, and everything else.

Never move a tab while it's being viewed. Sort on tab creation or when the user leaves the tab, so nothing jumps under the cursor.

## Working sets

The problem: when you research or work on something, you hop between a doc and its sources. Type rules put the doc in Docs and the sources in Research. That splits one task across two groups and makes tab cycling harder.

The fix: make the task the main unit. Type and domain rules become a fallback.

1. **Detect working sets from switching.** Bouncing between tabs, for example 3 or more switches within 10 minutes, marks them as one task. The app offers a group like "Working: Thesis ch. 2" with the doc and its sources together. Switching is the best signal of intent available, better than domain or title. Suggest it the first time. Make it automatic once the user has accepted a couple of times.
2. **Freeze sorting while active.** Rules never move a tab in a working set touched in the last 30 minutes. Sorting runs only on new tabs and on sets that have gone idle. This extends the "never move a tab under the cursor" rule.
3. **Recent-tabs switcher.** One hotkey cycles the last 5 to 8 tabs by recency, ignoring groups. If grouping gets it wrong, switching still works.
4. **Park as one.** When a working set goes idle, park it as a single group so the doc and its sources come back together.

Thresholds (switch count, time window, freeze time) will need tuning by hand. Make them settings.

### Sort now / Clean up button

- A button and a hotkey that run sorting and cleanup on demand.
- Skips working sets that are still active.
- Shows a preview of what it will move before applying.
- Every move can be reversed with the existing undo.

## New tab page

Toby-style, on top of what the app already knows. Earlier this was under Skip because new tab takeover clashes with other extensions and is Toby's most common complaint. Suraj overrode that because it makes each new tab more useful.

Shows:
- Active working sets.
- Parked groups.
- The iPhone "Up next" list.
- Quick search, focused on load so you can type straight away.
- A nudge when the weekly cleanup is due.

Mitigations:
- A setting the user can turn off, so it doesn't fight other new tab extensions.
- Renders instantly from local data. No network wait.
- Safari support for overriding the new tab page needs checking.

## Mac sidebar

Inspired by [SupaSidebar's demo](https://youtu.be/tR99FGYD3x4), "One sidebar for all your browsers". It sits alongside the extension UI and does not replace it.

Architecture:
- The native Mac app hosts it. Safari and the system-wide hotkey already need that app, so it adds no new install.
- Floating or docked to a screen edge.
- Shows groups, working sets and parked groups from Safari and Brave together.
- The extensions stay the data source and do the work inside each browser. The sidebar talks to them via native messaging.
- The extension UI keeps working when the Mac app isn't installed.

Fairly sure, verify: native messaging is started by the extension side in both Chromium and Safari. The app can't open the channel itself, so the extensions need to connect on startup and hold the connection.

## Decisions

Agreed 2026-12-20. Items marked "verify" still need checking before building on them.

| Topic | Decision |
|---|---|
| Interim sync (until the Mac app) | A locally stored JSON file. On Brave, an extension page may be able to keep a File System Access handle to one chosen file and re-save it automatically (verify). Safari likely lacks that API, so it's manual export and import there (verify). |
| Apple Developer account | Local unsigned builds until phase 3. Pay the $99 a year only when iCloud sync and the iPhone app arrive. |
| Auto-park idle time | 4 hours by default. User can change it. |
| Working-set threshold | 3 switches in 10 minutes by default. User can change it. |
| Hotkeys | Quick search Cmd+Shift+K. Recent-tab cycling Ctrl+Tab. Sort now Cmd+Shift+S. All rebindable. Verify Ctrl+Tab: fairly sure Brave reserves it and the extension shortcut API won't accept it, so a fallback key may be needed. |
| Name | Stella. One reading: short for Constellation, scattered tabs arranged into shapes. |
| Licence | MIT. |
| Extension stack | TypeScript with WXT, one codebase for Chrome/Brave and Safari. Verify WXT is still maintained. |
| Code location | New GitHub repo under Suraj's account. |

## Open questions

- Confirm Safari 17+ has no extension API for creating Tab Groups or discarding tabs (check current WebKit docs).
- Whether the system-wide quick search hotkey ships before phase 4.
- Profile mapping UI: auto-match by name, or ask the user to link profiles on first run.
- Safari per-profile extension behaviour: does each Safari profile get its own extension instance and storage? Check WebKit docs.
- How to switch to another browser profile from a search result.
- Can a Safari web extension override the new tab page? Check WebKit docs.
- Fairly sure CloudKit needs the paid Apple Developer account. Verify before phase 3.
- Sidebar docking: floating, edge-docked, or both. Auto-hide behaviour. Multi-monitor.
- Per-browser window detection: how the sidebar knows which browser window and profile is in front.

## Changelog

- 2026-12-20: Named the project Stella.
- 2026-12-20: Added decisions table. Interim sync is a local JSON file. Defaults set for park time, working sets, hotkeys, licence, stack and repo.
- 2026-12-20: Added build order. Full Mac app moved to last (phase 4). Added interim sync question.
- 2026-12-20: Reframed as a personal open source project. Removed pricing and competitive positioning. Competitor table is now prior art. Sync switched to iCloud (CloudKit), no server.
- 2026-12-20: Added native Mac sidebar (feature 19).
- 2026-12-20: New tab page moved from Skip to Adopt (feature 18).
- 2026-12-20: Added working sets, recent-tabs switcher and Sort now button (features 15 to 17). Working sets now rank second in rule precedence.
- 2026-12-20: Tab budget made customisable. "Why I opened this" prompt made optional.
- 2026-12-20: Added features 10 to 14 (undo, iPhone handoff, tab budget, group notes, weekly review). Parked AI features.
- 2026-12-20: Added profiles (feature 9).
- 2026-12-20: Added quick search hotkey (feature 8).
- 2026-12-20: First version from the project chat. Competitor table, features, parking, sorting rules.
