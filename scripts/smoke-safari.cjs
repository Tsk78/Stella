const path = require('path');
const os = require('os');
const fs = require('fs');
const { execSync } = require('child_process');
const { chromium } = require('playwright');
// Runs the Safari build's logic inside Chromium. Safari's APIs that Stella uses (tabs, storage,
// scripting, alarms) behave the same there, and Chromium lets us script it headless. Checks that
// groups live in Stella's storage (no native groups), that parking closes tabs and keeps their
// URLs, and that waking and undo open them again.
// Usage: npx wxt build -b safari && node scripts/smoke-safari.cjs .output/safari-mv3 /tmp/stella-safari
const EXT = path.resolve(process.argv[2] || '.output/safari-mv3');
const OUT = process.argv[3] || path.join(os.tmpdir(), 'stella-safari');
const CERT = path.join(os.tmpdir(), 'stella-smoke');
fs.mkdirSync(CERT, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout ${CERT}/key.pem -out ${CERT}/cert.pem -days 2 -subj /CN=localhost`, { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, label) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failed++;
};

(async () => {
  const ctx = await chromium.launchPersistentContext('', {
    headless: true, channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP * 127.0.0.1:8444', '--ignore-certificate-errors'],
    viewport: { width: 1280, height: 800 },
  });
  require('https').createServer({ key: fs.readFileSync(CERT + '/key.pem'), cert: fs.readFileSync(CERT + '/cert.pem') }, (req, res) => {
    const u = new URL(req.url, 'https://' + req.headers.host);
    const title = (u.searchParams.get('t') || u.hostname + u.pathname).replace(/</g, '');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><title>${title}</title><h1>${title}</h1>`);
  }).listen(8444);
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  sw.on?.('console', (m) => console.log('[sw]', m.text()));
  const id = new URL(sw.url()).host;

  const urls = [
    'https://en.wikipedia.org/wiki/Lisbon?t=Lisbon',
    'https://en.wikipedia.org/wiki/Porto?t=Porto',
    'https://github.com/tsk78/stella?t=Stella',
    'https://github.com/tsk78/stella/pull/3?t=PR%203',
    'https://www.youtube.com/watch?v=abc&t=Lecture%207',
  ];
  const boot = await ctx.newPage();
  await boot.goto(`chrome-extension://${id}/options.html`);
  for (const u of urls) {
    await boot.evaluate((url) => chrome.tabs.create({ url, active: true }), u);
    await sleep(150);
  }
  await sleep(1200);
  await boot.close();
  for (const p of ctx.pages()) if (p.url() === 'about:blank') await p.close();
  const ext = await ctx.newPage();
  await ext.goto(`chrome-extension://${id}/popup.html`);
  const call = (msg) => ext.evaluate((m) => chrome.runtime.sendMessage(m), msg);
  const groups = async () => (await call({ type: 'overview' })).groups;
  await sleep(600);

  const plan = await call({ type: 'sortPreview' });
  await call({ type: 'sortApply', moves: plan.moves, closeTabIds: [] });
  await sleep(800);
  let gs = await groups();
  console.log('groups', gs.map((g) => `${g.title} (${g.tabCount})`));
  check(gs.some((g) => g.title === 'Wikipedia' && g.tabCount === 2), 'sorting makes a Wikipedia group of 2 in Stella storage');
  check((await ext.evaluate(() => chrome.tabs.query({}))).every((t) => t.groupId === -1), 'no native tab groups were touched');

  await ext.setViewportSize({ width: 380, height: 600 });
  await ext.reload();
  await sleep(600);
  await ext.screenshot({ path: `${OUT}/popup-groups.png` });

  // Park: the tabs close, the URLs stay.
  const wiki = gs.find((g) => g.title === 'Wikipedia');
  await call({ type: 'park', groupId: wiki.id, note: 'May trip' });
  await sleep(800);
  const open = await ext.evaluate(() => chrome.tabs.query({}));
  check(!open.some((t) => (t.url || '').includes('wikipedia')), 'parking closes the group tabs');
  gs = await groups();
  const parked = gs.find((g) => g.title === 'Wikipedia');
  check(parked && parked.parked && parked.tabCount === 2, 'parked group is kept with its 2 tabs');
  const file = await call({ type: 'exportFile' });
  const fileGroup = file.windows.flatMap((w) => w.groups).find((g) => g.title === 'Wikipedia');
  check(fileGroup && fileGroup.parked && fileGroup.tabs.length === 2, 'export lists the parked group URLs');
  const search = await call({ type: 'searchData', allProfiles: false });
  check(search.some((e) => e.kind === 'parked' && e.url.includes('Porto')), 'search finds a parked tab by title');

  await ext.reload();
  await sleep(600);
  await ext.screenshot({ path: `${OUT}/popup-parked.png` });

  // Wake: the tabs open again in the group.
  await call({ type: 'wake', groupId: parked.id });
  await sleep(1200);
  const reopened = (await ext.evaluate(() => chrome.tabs.query({}))).filter((t) => (t.pendingUrl || t.url || '').includes('wikipedia'));
  check(reopened.length === 2, 'waking reopens both tabs');
  gs = await groups();
  const woken = gs.find((g) => g.title === 'Wikipedia');
  check(woken && !woken.parked && woken.tabCount === 2, 'woken group holds the reopened tabs');

  // Park, then undo: the tabs come back.
  await call({ type: 'park', groupId: woken.id });
  await sleep(800);
  const ov = await call({ type: 'overview' });
  await call({ type: 'undo', id: ov.lastLog.id });
  await sleep(1200);
  gs = await groups();
  const undone = gs.find((g) => g.title === 'Wikipedia');
  check(undone && !undone.parked && undone.tabs.every((t) => t.id > 0), 'undoing a park reopens the tabs');

  // Closing tabs by hand takes them out of their group; the last one closes the group.
  const gh = gs.find((g) => g.title === 'GitHub');
  await ext.evaluate((tid) => chrome.tabs.remove(tid), gh.tabs[0].id);
  await sleep(600);
  gs = await groups();
  check(gs.find((g) => g.title === 'GitHub')?.tabCount === 1, 'closing a tab takes it out of its group');
  await ext.evaluate((tid) => chrome.tabs.remove(tid), gh.tabs[1].id);
  await sleep(600);
  gs = await groups();
  check(!gs.some((g) => g.title === 'GitHub'), 'closing the last tab ends the group');

  // Tab bar layout: groups sit side by side by default.
  const adjacent = async () => {
    const all = await ext.evaluate(() => chrome.tabs.query({}));
    const gsNow = await groups();
    return gsNow.every((g) => {
      const idx = g.tabs.filter((t) => t.id > 0).map((t) => all.find((x) => x.id === t.id)).filter(Boolean);
      const sameWin = idx.every((t) => t.windowId === idx[0].windowId);
      const pos = idx.map((t) => t.index).sort((a, b) => a - b);
      return sameWin && pos.every((p, i) => i === 0 || p === pos[i - 1] + 1);
    });
  };
  check(await adjacent(), 'each group sits side by side in the tab bar');

  // Own window per group.
  await call({ type: 'setSettings', settings: { safariLayout: 'windows' } });
  await sleep(1500);
  gs = await groups();
  const wins = await ext.evaluate(() => chrome.tabs.query({}));
  // The group gets a window holding only its tabs. The tab in view stays where it is, by design.
  const wiki2 = gs.find((g) => g.title === 'Wikipedia');
  const ids = new Set(wiki2.tabs.map((t) => t.id));
  const byWin = new Map();
  for (const t of wins) byWin.set(t.windowId, [...(byWin.get(t.windowId) || []), t]);
  const own = [...byWin.values()].some((ts) => ts.every((t) => ids.has(t.id)));
  check(own, 'own-window mode moves a group into a window of its own');
  await call({ type: 'setSettings', settings: { safariLayout: 'together' } });

  // Title marks.
  await call({ type: 'setSettings', settings: { safariTitleMarks: true } });
  await sleep(1200);
  const marked = (await ext.evaluate(() => chrome.tabs.query({}))).filter((t) => /^\S+ Wikipedia · /u.test(t.title));
  check(marked.length === 2, 'title marks show the group on its tabs');
  gs = await groups();
  check(gs.find((g) => g.title === 'Wikipedia').tabs.every((t) => !t.title.includes(' · ')), 'Stella reads the page title without the mark');
  // Renaming from Stella's menus updates the marks, and Sort now leaves the renamed group alone.
  const wikiId = gs.find((g) => g.title === 'Wikipedia').id;
  await call({ type: 'editGroup', groupId: wikiId, title: 'Portugal trip' });
  await sleep(1000);
  const renamed = (await ext.evaluate(() => chrome.tabs.query({}))).filter((t) => /^\S+ Portugal trip · /u.test(t.title));
  check(renamed.length === 2, 'renaming a group updates its title marks');
  const after = await call({ type: 'sortPreview' });
  const trip = (await groups()).find((g) => g.title === 'Portugal trip');
  check(trip && !after.moves.some((m) => trip.tabs.some((t) => t.id === m.tabId)), 'Sort now leaves a renamed group alone');

  // Moving tabs by hand, the way the right-click menu and drag and drop do it.
  const lecture = (await ext.evaluate(() => chrome.tabs.query({}))).find((t) => (t.url || '').includes('youtube'));
  await call({ type: 'moveTabs', tabIds: [lecture.id], to: { groupId: trip.id } });
  await sleep(600);
  check((await groups()).find((g) => g.id === trip.id).tabs.some((t) => t.id === lecture.id), 'moving a tab puts it in the group');
  if (process.env.DEBUG) console.log(JSON.stringify((await ext.evaluate(() => chrome.tabs.query({}))).map((t) => [t.id, t.windowId, t.index, t.active, t.title.slice(0, 20)])), JSON.stringify((await groups()).map((g) => [g.title, g.windowId, g.tabs.map((t) => t.id)])));
  {
    // The moved tab sits next to the group's tabs in the group's window.
    const all = await ext.evaluate(() => chrome.tabs.query({}));
    const g = (await groups()).find((x) => x.id === trip.id);
    const me = all.find((t) => t.id === lecture.id);
    const near = all.filter((t) => t.windowId === g.windowId && g.tabs.some((m) => m.id === t.id && m.id !== me.id));
    check(me.windowId === g.windowId && near.some((t) => Math.abs(t.index - me.index) === 1), 'a moved tab joins its group in the tab bar');
  }
  await call({ type: 'moveTabs', tabIds: [lecture.id], to: { newGroup: 'Lectures' } });
  await sleep(600);
  const lectures = (await groups()).find((g) => g.title === 'Lectures');
  check(lectures && lectures.tabs.length === 1 && lectures.tabs[0].id === lecture.id, 'a new group can start from one tab');
  const last = (await call({ type: 'overview' })).lastLog;
  await call({ type: 'undo', id: last.id });
  await sleep(600);
  check((await groups()).find((g) => g.id === trip.id).tabs.some((t) => t.id === lecture.id), 'undo puts a moved tab back');

  await call({ type: 'setSettings', settings: { safariTitleMarks: false } });
  await sleep(1200);
  const still = (await ext.evaluate(() => chrome.tabs.query({}))).filter((t) => / · /u.test(t.title) && /^\S+ (Wikipedia|Portugal trip|Lectures) · /u.test(t.title));
  check(still.length === 0, 'turning marks off restores the page titles');

  const log = await call({ type: 'getLog' });
  console.log('log', log.map((e) => e.label + (e.undone ? ' (undone)' : '')));
  await ctx.close();
  console.log(failed ? `${failed} checks failed` : 'all checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
