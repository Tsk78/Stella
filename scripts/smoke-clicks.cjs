const path = require('path');
const os = require('os');
const fs = require('fs');
const { execSync } = require('child_process');
const { chromium } = require('playwright');
// Clicks every control on the new tab, popup and Groups page that looks clickable, and checks
// each one does what it says. Works on either build: on Safari a parked tab is a stored link,
// on Brave it is an unloaded tab.
// Usage: node scripts/smoke-clicks.cjs .output/chrome-mv3   (or .output/safari-mv3)
const EXT = path.resolve(process.argv[2] || '.output/chrome-mv3');
const SAFARI = EXT.includes('safari');
const CERT = path.join(os.tmpdir(), 'stella-smoke');
fs.mkdirSync(CERT, { recursive: true });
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
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP * 127.0.0.1:8447', '--ignore-certificate-errors'],
    viewport: { width: 1440, height: 900 },
  });
  require('https').createServer({ key: fs.readFileSync(CERT + '/key.pem'), cert: fs.readFileSync(CERT + '/cert.pem') }, (req, res) => {
    const u = new URL(req.url, 'https://' + req.headers.host);
    const title = (u.searchParams.get('t') || u.hostname + u.pathname).replace(/</g, '');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><title>${title}</title><h1>${title}</h1>`);
  }).listen(8447);
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const id = new URL(sw.url()).host;
  const boot = await ctx.newPage();
  await boot.goto(`chrome-extension://${id}/options.html`);
  const urls = [
    'https://mangafire.to/a?t=Omniscient Reader - Chapter 212', 'https://mangafire.to/b?t=The Hero of Villains - Chapter 60', 'https://mangafire.to/c?t=Solo Leveling - Chapter 1',
    'https://github.com/tsk78?t=Tsk78', 'https://github.com/tsk78/stella?t=Stella repo', 'https://github.com/tsk78/stella/pull/4?t=PR 4',
    'https://www.youtube.com/watch?v=1&t=Heroic Music Mix', 'https://www.youtube.com/watch?v=2&t=Lo-fi beats',
  ];
  for (const u of urls) { await boot.evaluate((x) => chrome.tabs.create({ url: x, active: true }), encodeURI(u)); await sleep(150); }
  await sleep(1300);
  const call = (m) => boot.evaluate((x) => chrome.runtime.sendMessage(x), m);
  const plan = await call({ type: 'sortPreview' });
  await call({ type: 'sortApply', moves: plan.moves, closeTabIds: [] });
  await sleep(800);
  let ov = await call({ type: 'overview' });
  const manga = ov.groups.find((g) => g.title === 'mangafire.to');
  await call({ type: 'park', groupId: manga.id });
  await sleep(800);
  const active = async () => (await boot.evaluate(() => chrome.tabs.query({ active: true, lastFocusedWindow: true })))[0];
  const tabsNow = () => boot.evaluate(() => chrome.tabs.query({}));
  const parkedNow = async () => (await call({ type: 'overview' })).groups.find((g) => g.title === 'mangafire.to');

  // New tab.
  const nt = await ctx.newPage();
  await nt.goto(`chrome-extension://${id}/newtab.html`);
  await sleep(600);
  await nt.mouse.click(1400, 450);
  await sleep(1500);
  await nt.locator('.nt-parked .nt-prow').first().click();
  await sleep(300);
  check(await nt.locator('.nt-sheet').isVisible(), 'new tab: clicking a parked group opens its tab list');
  check((await nt.locator('.nt-sheet-list li').count()) === 3, 'new tab: the list shows all 3 parked tabs');
  await nt.locator('.nt-sheet-list li').first().click({ button: 'right' });
  await sleep(200);
  check(await nt.locator('.menu-row', { hasText: 'Wake this tab' }).isVisible(), 'new tab: right-click on a parked tab offers Wake this tab');
  await nt.keyboard.press('Escape');
  const wantTitle = await nt.locator('.nt-sheet-tab .truncate').first().innerText();
  await nt.locator('.nt-sheet-tab').first().click();
  await sleep(1200);
  let a = await active();
  check(a && (a.title || "").startsWith(wantTitle.slice(0, 12)) && !a.discarded, `new tab: clicking a parked tab wakes just that tab (${a?.title})`);
  let pg = await parkedNow();
  check(pg && pg.parked && pg.tabCount === 3 && (SAFARI ? pg.tabs.filter((t) => t.id < 0).length === 2 : true), 'new tab: the rest of the group stays parked');
  await nt.bringToFront();
  await sleep(300);
  if (!(await nt.locator('.nt-sheet').isVisible())) { await nt.locator('.nt-parked .nt-prow').first().click(); await sleep(300); }
  const before = (await parkedNow()).tabCount;
  await nt.locator('.nt-sheet-list li').last().hover();
  await nt.locator('.nt-sheet-rm').last().click();
  await sleep(900);
  check((await parkedNow()).tabCount === before - 1, 'new tab: the cross removes a tab from the parked group');
  await nt.keyboard.press('Escape');
  await sleep(200);
  check(!(await nt.locator('.nt-sheet').isVisible()), 'new tab: Escape closes the tab list');

  // Also open and the main card.
  await nt.reload();
  await sleep(500);
  await nt.mouse.click(1400, 450);
  await sleep(1500);
  const line = nt.locator('.nt-tabline').first();
  const lineTitle = await line.innerText();
  await line.click();
  await sleep(700);
  a = await active();
  check(a && a.title === lineTitle, `new tab: an Also open tab title goes to that tab (${lineTitle})`);
  await nt.bringToFront();
  await sleep(300);
  await nt.locator('.nt-small .cons-hit').nth(1).click();
  await sleep(700);
  a = await active();
  check(a && !a.url.startsWith('chrome-extension'), `new tab: an Also open star goes to its tab (${a?.title})`);
  await nt.bringToFront();
  await sleep(300);
  await nt.locator('.nt-small .nt-gname').click();
  await sleep(300);
  check(await nt.locator('.nt-sheet').isVisible(), 'new tab: the Also open group name opens its tab list');
  await nt.keyboard.press('Escape');
  const row = nt.locator('.nt-working .sc-row:not(.sc-head)').nth(1);
  const rowTitle = await row.getAttribute('title');
  await row.click();
  await sleep(700);
  a = await active();
  check(a && a.title === rowTitle, `new tab: a row in the last-group chart goes to its tab (${rowTitle})`);
  await nt.bringToFront();
  await sleep(300);
  await row.click({ button: 'right' });
  await sleep(200);
  check(await nt.locator('.menu-row', { hasText: 'Copy link' }).isVisible(), 'new tab: right-click on a chart row opens the tab menu');
  await nt.keyboard.press('Escape');
  await sleep(200);
  await nt.locator('.nt-working h2 .nt-gname').click({ button: 'right' });
  await sleep(200);
  check(await nt.locator('.menu-row', { hasText: 'Rename group' }).isVisible(), 'new tab: right-click on the main group name offers Rename');
  await nt.keyboard.press('Escape');

  // Popup. Park the group again first, so it has sleeping tabs to wake.
  await call({ type: 'park', groupId: (await parkedNow()).id });
  await sleep(800);
  const pop = await ctx.newPage();
  await pop.setViewportSize({ width: 380, height: 600 });
  await pop.goto(`chrome-extension://${id}/popup.html`);
  await sleep(600);
  await pop.locator('.pop-parked .pop-row-main').first().click();
  await sleep(300);
  check(await pop.locator('.gd-tabs li').count() >= 1, 'popup: clicking a parked group shows its tabs');
    await pop.locator('.gd-tab-main').last().click().catch(() => undefined);
  await sleep(1000);
  // The popup closes itself after a click, so count the group's stored tabs, not open tabs.
  check(SAFARI ? (await parkedNow()).tabs.filter((t) => t.id < 0).length === 1 : !(await active()).discarded, 'popup: clicking a parked tab wakes it');

  // Groups page.
  const gp = await ctx.newPage();
  await gp.goto(`chrome-extension://${id}/groups.html`);
  await sleep(700);
  const prow = gp.locator('.gp-parked .gp-row-main');
  if (await prow.count()) {
    const n1 = (await tabsNow()).length;
    await prow.last().click();
    await sleep(1000);
    check(SAFARI ? (await tabsNow()).length === n1 + 1 : !(await active()).discarded, 'groups page: clicking a parked tab wakes it');
  } else check(false, 'groups page: parked group still has tabs to click');
  await gp.bringToFront();
  await gp.locator('#open .gp-row-main').first().click();
  await sleep(600);
  check(!(await active()).url.startsWith('chrome-extension'), 'groups page: clicking an open tab goes to it');

  await ctx.close();
  console.log(failed ? `${failed} checks failed` : 'all checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
