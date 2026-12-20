# Stella

Stella groups your browser tabs automatically, based on how you actually work. It keeps tabs you're switching between together, parks the ones you're done with, and finds any tab with one hotkey. Open source, for Brave and Safari.

## Status

Phase 1, the Brave/Chromium extension, is built. Phase 2, the Safari extension, builds and runs from a local Xcode wrapper app. iCloud sync, the iPhone app and the Mac app come later. The full scope, build order and decisions live in [PLAN.md](PLAN.md).

## Install in Brave (unsigned, local build)

```sh
npm install
npm run build
```

Then open `brave://extensions`, turn on Developer mode, click **Load unpacked** and pick `.output/chrome-mv3`. For live reload while working on it, run `npm run dev` instead.

## Install in Safari (unsigned, local build, macOS)

Needs full Xcode. No Apple Developer account.

```sh
npm install
npm run safari    # builds the extension and apple/Stella (ad-hoc signed), installs it to ~/Applications, opens it
```

Then in Safari: **Settings → Advanced → Show features for web developers**, then **Settings → Developer → Allow unsigned extensions** (Safari turns this off every time it quits), then turn on Stella in **Settings → Extensions**.

Safari won't list the extension if the app runs from inside `~/Documents`, which is why the script installs it to `~/Applications`. For a quick try without the app, Safari's **Add Temporary Extension…** also accepts `.output/safari-mv3` (until Safari quits).

The Xcode project in `apple/` was made by `xcrun safari-web-extension-converter` and points at `.output/safari-mv3` by relative path, so rebuild the extension before every Xcode build. If a build adds a new top-level file, run the converter again with `--rebuild-project`.

### How Safari differs

Safari gives extensions no tab groups API and no `tabs.discard` (checked against Safari 27.3). So:

- Groups live in Stella's own storage and show in the popup, new tab page and quick search, not in Safari's tab bar.
- Parking closes a group's tabs and keeps their URLs. Waking or undo opens them again.
- The tab budget parks whole idle groups. Ungrouped tabs are never closed.
- Rule suggestions from moving a tab by hand don't fire, since there is no tab bar group to move it into.
- No File System Access, so syncing with Brave is Export on one browser and Import on the other.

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
| Groups page | Every group on one page. Drag tabs between groups or onto "new group", `⌘`/`Ctrl`-click or `Shift`-click to pick several. Opened from "All groups" in the popup. |
| Right-click menus | On any tab or group, in the popup, groups page, new tab, quick search and weekly review: move to a group, start a group, take out of a group, rename, recolour, park, sleep (Brave), copy link, close. A renamed group is yours: Sort now and rules leave its tabs where they are. |
| New tab page | Starfield with constellations, nebulae and a black hole, search, the set you're working on, parked groups, and a cleanup nudge. The script wordmark draws itself on the first new tab of a browser session. Can be turned off. |
| Weekly review | Stale parked groups and duplicates across groups, with Keep, Archive or Delete. |
| Profiles, sync file, export | Each Brave profile maps to a Stella profile. Stella can keep one JSON file you pick up to date. Export and import (Stella, Session Buddy, OneTab). |

## Permissions

`tabs`, `tabGroups`, `storage`, `alarms`, `scripting` and access to all sites. Site access is only used to draw quick search, prompts and undo toasts on the page you're on, and to check for unsaved form input before parking a tab. Nothing leaves your machine.

## Develop

```sh
npm test          # rules engine and core logic (Vitest)
npm run compile   # type check
npm run smoke     # builds, loads the extension in Chromium against fake pages, saves screenshots
npm run smoke:safari  # runs the Safari build's group and parking logic headless in Chromium
```

The logic lives in `src/core` as plain TypeScript with no browser APIs, so it is tested directly. `src/entrypoints/background.ts` wires it to browser events. Everything that differs between browsers goes through the tab strip adapter in `src/lib/strip/`: `chromium.ts` for native groups, `safari.ts` for groups Stella keeps itself. The build picks one, so neither bundle carries the other's code.

## Credits

The new tab wordmark is set in Mrs Saint Delafield by Alejandro Paul (Sudtipos), SIL Open Font License 1.1, converted to outlines.

## License

[MIT](LICENSE)
