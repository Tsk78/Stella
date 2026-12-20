# Stella

Stella groups your browser tabs automatically, based on how you actually work. It keeps tabs you're switching between together, parks the ones you're done with, and finds any tab with one hotkey. Open source, for Brave and Safari.

## Status

Phase 1, the Brave/Chromium extension, is built. Safari, iCloud sync, the iPhone app and the Mac app come later. The full scope, build order and decisions live in [PLAN.md](PLAN.md).

## Install in Brave (unsigned, local build)

```sh
npm install
npm run build
```

Then open `brave://extensions`, turn on Developer mode, click **Load unpacked** and pick `.output/chrome-mv3`. For live reload while working on it, run `npm run dev` instead.

## What it does

| | |
|---|---|
| Auto-sorting | New tabs go into native tab groups by your rules. Precedence: manual moves, working sets, your rules, opener chain, then search session, staleness, content type and site. |
| Working sets | Bounce between the same tabs (3 switches in 10 minutes) and Stella offers to keep them together. Sets in use are never re-sorted. |
| Sort now | `⌘⇧S` / `Ctrl+Shift+S`. Shows a preview of every move and duplicate first. Untick anything you want left alone. |
| Undo | Every automatic action shows an undo toast and lands in the activity log in settings. |
| Parking | Groups untouched for 4 hours unload (`tabs.discard`) and collapse. Pinned, playing and half-filled tabs are never parked. |
| Tab budget | Default 30 loaded tabs. Over it, the least-used tab is parked. |
| Quick search | `⌘⇧K` / `Ctrl+Shift+K`. Fuzzy search over open tabs, parked groups, saved groups and notes. |
| Recent tabs | `Alt+Q` cycles your last tabs by recency. Press again to go further back. Chromium does not allow `Ctrl+Tab` for extensions. |
| Rule suggestions | Move a tab into a group by hand and Stella offers a rule from it. |
| New tab page | Starfield, search, the set you're working on, parked groups, and a cleanup nudge. Can be turned off. |
| Weekly review | Stale parked groups and duplicates across groups, with Keep, Archive or Delete. |
| Profiles, sync file, export | Each Brave profile maps to a Stella profile. Stella can keep one JSON file you pick up to date. Export and import (Stella, Session Buddy, OneTab). |

## Permissions

`tabs`, `tabGroups`, `storage`, `alarms`, `scripting` and access to all sites. Site access is only used to draw quick search, prompts and undo toasts on the page you're on, and to check for unsaved form input before parking a tab. Nothing leaves your machine.

## Develop

```sh
npm test          # rules engine and core logic (Vitest)
npm run compile   # type check
npm run smoke     # builds, loads the extension in Chromium against fake pages, saves screenshots
```

The logic lives in `src/core` as plain TypeScript with no browser APIs, so it is tested directly. `src/entrypoints/background.ts` wires it to Chromium events.

## License

[MIT](LICENSE)
