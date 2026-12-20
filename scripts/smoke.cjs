const path = require('path');
const { chromium } = require('playwright');
// Smoke test: loads the built extension in Chromium, opens fake pages, and exercises
// auto-sorting, Sort now, undo, working sets, parking, quick search and the pages.
// Usage: npm run build && node scripts/smoke.cjs .output/chrome-mv3 /tmp/stella-shots
const { execSync } = require('child_process');
const os = require('os');
const EXT = path.resolve(process.argv[2] || '.output/chrome-mv3');
const OUT = process.argv[3] || path.join(os.tmpdir(), 'stella-shots');
const CERT = path.join(os.tmpdir(), 'stella-smoke');
require('fs').mkdirSync(CERT, { recursive: true });
execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout ${CERT}/key.pem -out ${CERT}/cert.pem -days 2 -subj /CN=localhost`, { stdio: 'ignore' });
require('fs').mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const ctx = await chromium.launchPersistentContext('', {
    headless: true, channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP * 127.0.0.1:8443', '--ignore-certificate-errors'],
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  // Every host resolves to this local server, so no network is needed.
  require('https').createServer({ key: require('fs').readFileSync(CERT + '/key.pem'), cert: require('fs').readFileSync(CERT + '/cert.pem') }, (req, res) => {
    const u = new URL(req.url, 'https://' + req.headers.host);
    const title = (u.searchParams.get('t') || (u.hostname + u.pathname)).replace(/</g, '');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;padding:40px;background:#fbfbf9;color:#333"><h1 style="font-weight:600">${title}</h1><p>${u.host}${u.pathname}</p></body>`);
  }).listen(8443);
  let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const id = new URL(sw.url()).host;
  console.log('extension id', id);
  sw.on?.('console', (m) => console.log('[sw]', m.text()));

  const urls = [
    'https://docs.google.com/document/d/1?t=Thesis%20ch.%202%20-%20Google%20Docs',
    'https://arxiv.org/abs/1706.03762?t=Attention%20is%20all%20you%20need',
    'https://www.zotero.org/library?t=Zotero%20%C2%B7%20library',
    'https://jalammar.github.io/illustrated-transformer/?t=The%20Illustrated%20Transformer',
    'https://en.wikipedia.org/wiki/Lisbon?t=Lisbon%20-%20Wikipedia',
    'https://en.wikipedia.org/wiki/Porto?t=Porto%20-%20Wikipedia',
    'https://github.com/tsk78/stella?t=Tsk78/Stella',
    'https://github.com/tsk78/stella/pull/4?t=PR%204%20%C2%B7%20rules%20engine',
    'https://www.youtube.com/watch?v=abc&t=Lecture%207',
    'https://www.youtube.com/watch?v=def&t=Positional%20encoding',
    'https://wxt.dev/guide?t=WXT%20docs%20%C2%B7%20Getting%20started',
    'https://wxt.dev/guide/?t=WXT%20docs%20%C2%B7%20Getting%20started',
  ];
  // Open the tabs from an extension page so they have no opener, like tabs you open yourself.
  const boot = await ctx.newPage();
  await boot.goto(`chrome-extension://${id}/options.html`);
  for (const u of urls) {
    await boot.evaluate((url) => chrome.tabs.create({ url, active: true }), u);
    await sleep(150);
  }
  // Two links opened from the arXiv paper: a rabbit hole.
  await boot.evaluate(async () => {
    const [paper] = await chrome.tabs.query({ url: 'https://arxiv.org/*' });
    await chrome.tabs.create({ url: 'https://distill.pub/2016/augmented-rnns/?t=Attention%20and%20Augmented%20RNNs', openerTabId: paper.id, active: false });
    await chrome.tabs.create({ url: 'https://paperswithcode.com/method/transformer?t=Transformer%20Explained', openerTabId: paper.id, active: false });
  });
  await sleep(1500);
  await boot.close();
  for (const p of ctx.pages()) if (p.url() === 'about:blank') await p.close();
  const ext = await ctx.newPage();
  await ext.goto(`chrome-extension://${id}/popup.html`);
  const call = (msg) => ext.evaluate((m) => chrome.runtime.sendMessage(m), msg);
  await sleep(800);
  console.log('openers', (await ext.evaluate(() => chrome.tabs.query({}))).map((t) => t.openerTabId ?? '-').join(','));
  console.log('groups at start', (await ext.evaluate(() => chrome.tabGroups.query({}))).map((g) => g.title));

  const plan = await call({ type: 'sortPreview' });
  console.log('preview moves', plan.moves.map((m) => `${m.title} -> ${m.toTitle} (${m.layer})`));
  console.log('duplicates', plan.duplicates.map((d) => d.url + ' x' + (d.close.length + 1)));

  // Popup screenshots: main and sort preview.
  await ext.setViewportSize({ width: 380, height: 600 });
  await ext.reload();
  await sleep(600);
  await ext.screenshot({ path: `${OUT}/popup-main-before.png` });
  await ext.getByRole('button', { name: /Sort now/ }).click();
  await sleep(600);
  await ext.screenshot({ path: `${OUT}/popup-sort.png` });
  await ext.getByRole('button', { name: /^Apply/ }).click();
  await sleep(1500);
  const groups = await ext.evaluate(() => chrome.tabGroups.query({}));
  console.log('groups after apply', groups.map((g) => g.title));
  await ext.screenshot({ path: `${OUT}/popup-main-after.png` });

  // Undo the last action, check groups disappear, then sort again.
  const ov = await call({ type: 'overview' });
  await call({ type: 'undo', id: ov.lastLog.id });
  await sleep(800);
  console.log('groups after undo', (await ext.evaluate(() => chrome.tabGroups.query({}))).map((g) => g.title));
  const plan2 = await call({ type: 'sortPreview' });
  await call({ type: 'sortApply', moves: plan2.moves, closeTabIds: [] });
  await sleep(800);

  // Working set: bounce between the doc and two sources.
  const tabs = await ext.evaluate(() => chrome.tabs.query({}));
  const byTitle = (s) => tabs.find((t) => t.title.startsWith(s)).id;
  const seq = ['Thesis', 'Attention', 'Thesis', 'Zotero', 'Thesis', 'Attention', 'Thesis'];
  for (const s of seq) {
    await ext.evaluate((tid) => chrome.tabs.update(tid, { active: true }), byTitle(s));
    await sleep(250);
  }
  await sleep(800);
  const ov2 = await call({ type: 'overview' });
  console.log('pending', JSON.stringify(ov2.pending));
  // The prompt is drawn on the active page.
  const thesis = ctx.pages().find((p) => p.url().includes('docs.google.com'));
  await thesis.bringToFront();
  await sleep(500);
  await thesis.screenshot({ path: `${OUT}/page-ws-prompt.png` });
  if (ov2.pending) {
    await call({ type: 'acceptWorkingSet', name: 'Thesis ch. 2' });
    await sleep(1000);
  }
  console.log('groups after ws', (await ext.evaluate(() => chrome.tabGroups.query({}))).map((g) => g.title));

  // Park a group.
  const wiki = (await ext.evaluate(() => chrome.tabGroups.query({}))).find((g) => g.title === 'Wikipedia');
  if (wiki) await call({ type: 'park', groupId: wiki.id, note: 'Flights and flats for May' });
  await sleep(800);

  // Quick search overlay on the page.
  await ext.evaluate(async (tid) => {
    await chrome.scripting.executeScript({ target: { tabId: tid }, files: ['/content-scripts/ui.js'] });
    await chrome.tabs.sendMessage(tid, { type: 'ui:search' });
  }, byTitle('Thesis'));
  await sleep(600);
  await thesis.keyboard.type('lisb');
  await sleep(400);
  await thesis.screenshot({ path: `${OUT}/page-search.png` });
  await thesis.keyboard.press('Escape');
  await thesis.keyboard.press('Escape');

  // Toast.
  await ext.evaluate(async (tid) => chrome.tabs.sendMessage(tid, { type: 'ui:toast', label: 'Moved 3 tabs to Research', logId: 'x' }), byTitle('Thesis'));
  await sleep(400);
  await thesis.screenshot({ path: `${OUT}/page-toast.png` });

  // New tab page.
  const nt = await ctx.newPage();
  await nt.goto(`chrome-extension://${id}/newtab.html`);
  await sleep(900);
  await nt.screenshot({ path: `${OUT}/newtab-hero.png` });
  await nt.mouse.click(1100, 400);
  await sleep(2200);
  await nt.screenshot({ path: `${OUT}/newtab-revealed.png` });

  // Popup again, options, review.
  await ext.setViewportSize({ width: 380, height: 600 });
  await ext.reload();
  await sleep(700);
  await ext.screenshot({ path: `${OUT}/popup-main-final.png` });
  const opt = await ctx.newPage();
  await opt.setViewportSize({ width: 1200, height: 900 });
  await opt.goto(`chrome-extension://${id}/options.html`);
  await sleep(800);
  await opt.screenshot({ path: `${OUT}/options.png`, fullPage: true });
  const rv = await ctx.newPage();
  await rv.setViewportSize({ width: 1100, height: 800 });
  await rv.goto(`chrome-extension://${id}/review.html`);
  await sleep(700);
  await rv.screenshot({ path: `${OUT}/review.png` });

  const log = await call({ type: 'getLog' });
  console.log('log', log.map((e) => e.label + (e.undone ? ' (undone)' : '')));
  const errs = [];
  await ctx.close();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
