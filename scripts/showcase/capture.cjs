// Takes the screenshots and clips of the README, from a demo library and made-up cover art:
//   npm install --no-save playwright && npx playwright install chromium   (once)
//   node scripts/showcase/capture.cjs                                     (needs ffmpeg for the clips)
// They go to documentation/media. Pass names to redo only some: node scripts/showcase/capture.cjs library clip-timeline
const { execFileSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { chromium } = require('playwright');
const { LIBRARY, ISSUE, catalogue, startCatalogue } = require('./catalogue.cjs');
const { cover } = require('./covers.cjs');

const ROOT = resolve(__dirname, '../..');
const OUT = join(ROOT, 'documentation/media');
const METRON = 1_000_000_000;
const DESKTOP = { width: 1200, height: 800 };
const only = process.argv.slice(2);

async function main() {
  const load = (path) => import(join(ROOT, path));
  const [{ TIMELINE }, { TIMELINE_VALIANT }, { RECOMMENDATIONS }, { startNode }, { plain }] = await Promise.all(
    ['server/timeline-data.ts', 'server/timeline-valiant.ts', 'server/recommendations-data.ts', 'server/node.ts', 'server/ranking.ts'].map(load));
  execFileSync('npx', ['vite', 'build'], { cwd: ROOT, stdio: 'ignore' });

  const series = catalogue({ ...TIMELINE, valiant: TIMELINE_VALIANT ?? { entries: [] } }, plain);
  const comics = await startCatalogue(series, plain);
  const data = mkdtempSync(join(tmpdir(), 'floppies-showcase-'));
  const app = startNode({ data, dist: join(ROOT, 'dist'), pace: 0, metron: { username: 'demo', password: 'demo', base: `${comics.base}/metron` }, gcd: { base: `${comics.base}/gcd` } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((ready) => server.once('listening', ready));
  const url = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();

  try {
    await seed(url, series);
    mkdirSync(OUT, { recursive: true });
    const titles = new Map(RECOMMENDATIONS.flatMap((g) => g.series.map((pick) => [pick[0], pick[1]])));
    const picture = (address) => {
      const at = new URL(address);
      if (at.pathname === '/covers/recommendation') return cover(titles.get(at.searchParams.get('id')) ?? '');
      const id = Number(at.pathname.split('/').pop()) - METRON;
      return cover(series[Math.floor(id / ISSUE) - 1].name, id % ISSUE);
    };
    const open = async (options) => {
      const context = await browser.newContext({ colorScheme: 'light', locale: 'en-GB', reducedMotion: 'no-preference', ...options });
      await context.route('**/covers/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: picture(route.request().url()) }));
      const page = await context.newPage();
      page.on('pageerror', (error) => { throw error; });
      return page;
    };
    const wanted = (name) => !only.length || only.includes(name);
    for (const [name, take] of Object.entries(SHOTS)) if (wanted(name)) await take({ open, url, name });
    for (const [name, play] of Object.entries(CLIPS)) if (wanted(name)) await record({ open, url, name, play });
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
    comics.close();
    rmSync(data, { recursive: true, force: true });
  }
}

/** A few months of reading: the library's series, and the start of two timelines. */
async function seed(url, series) {
  const call = async (method, path, body) => {
    const response = await fetch(url + path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const answer = await response.json();
    if (!response.ok) throw new Error(`${method} ${path}: ${answer.error}`);
    return answer;
  };
  const day = (ago) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

  // The timeline first, so that the library's own series are the latest ones.
  for (const [publisher, finished, started] of [['marvel', 4, 1], ['dc', 3, 1]]) {
    const { entries } = await call('GET', `/api/timeline/${publisher}`);
    for (const [index, entry] of entries.slice(0, finished + started).entries()) {
      let story = await call('GET', `/api/timeline/story/${entry.id}`);
      for (let part = 0; part < story.parts.length; part++) await call('POST', `/api/timeline/story/${entry.id}/match`, { part });
      story = await call('GET', `/api/timeline/story/${entry.id}`);
      const issues = story.items.filter((i) => i.issue).map((i) => i.issue);
      const reading = index >= finished;
      if (reading) await call('PATCH', `/api/timeline/story/${entry.id}`, { reading: true });
      const read = reading ? issues.slice(0, Math.ceil(issues.length / 2)) : issues;
      if (read.length) await call('POST', '/api/reads', { items: read.map((ref) => ({ ref, date: day(120 - index * 12) })) });
    }
  }
  for (const [name, , , , read, status] of [...LIBRARY].reverse().filter((entry) => entry[5])) {
    const id = series.find((s) => s.name === name).id + METRON;
    const { issues } = await call('GET', `/api/series/${id}`);
    const refs = issues.slice(0, read).map((i) => i.id);
    if (refs.length) await call('POST', '/api/reads', { items: refs.map((ref, n) => ({ ref, date: day((refs.length - n) * 6) })) });
    for (const ref of refs) await call('GET', `/api/issues/${ref}`); // Who made what, for the statistics.
    await call('PATCH', `/api/series/${id}`, status === 'paused' ? { hold: 'paused' } : { inLibrary: true });
  }
}

/** Waits until the page is still: covers drawn, nothing being looked up. */
async function settled(page) {
  await page.waitForLoadState('networkidle');
  // A cover further along a row loads only once it is scrolled to, so only those on screen are waited for.
  await page.waitForFunction(() => document.fonts.status === 'loaded' && [...document.images].every((image) => {
    const box = image.getBoundingClientRect();
    return image.complete || box.top >= innerHeight || box.bottom <= 0 || box.left >= innerWidth || box.right <= 0;
  }), null, { timeout: 15_000 });
  await page.waitForTimeout(500);
}

const SHOTS = {
  async library({ open, url, name }) {
    const page = await open({ viewport: DESKTOP, deviceScaleFactor: 2 });
    await page.goto(`${url}/library`);
    await settled(page);
    await page.screenshot({ path: join(OUT, `${name}.png`) });
    await page.context().close();
  },
  // Three screens of a phone, side by side.
  async phone({ open, url, name }) {
    const screens = [];
    for (const path of ['/library', '/timeline/dc', '/recommendations']) {
      const page = await open({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.goto(url + path);
      await settled(page);
      screens.push((await page.screenshot()).toString('base64'));
      await page.context().close();
    }
    const page = await open({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 });
    await page.setContent(`<body style="margin:0;background:transparent"><div style="display:inline-flex;gap:28px;padding:12px">${screens.map((s) => `<img src="data:image/png;base64,${s}" width="350" style="border:8px solid #1c1c1e;border-radius:38px">`).join('')}</div>`);
    await page.locator('div').screenshot({ path: join(OUT, `${name}.png`), omitBackground: true });
    await page.context().close();
  },
};

// A pointer the recording can see, since a browser under a script draws none.
const POINTER = () => addEventListener('DOMContentLoaded', () => {
  const dot = document.createElement('div');
  dot.setAttribute('popover', 'manual');
  dot.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;left:-50px;top:-50px;width:22px;height:22px;border-radius:50%;background:rgba(228,87,46,.45);outline:2px solid #fff;pointer-events:none;overflow:visible;transition:transform .12s';
  document.body.append(dot);
  // Shown again on each move, to stay above an open window.
  const raise = () => { dot.hidePopover(); (document.querySelector('dialog[open]') ?? document.body).append(dot); dot.showPopover(); };
  dot.showPopover();
  addEventListener('mousemove', (e) => { raise(); dot.style.left = `${e.clientX - 11}px`; dot.style.top = `${e.clientY - 11}px`; }, true);
  addEventListener('mousedown', () => { dot.style.transform = 'scale(.65)'; }, true);
  addEventListener('mouseup', () => { dot.style.transform = ''; }, true);
});

/** Moves the pointer there at a pace the eye can follow, and clicks. */
async function tap(page, target, rest = 900) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 24 });
  await page.waitForTimeout(200);
  await page.mouse.down();
  await page.waitForTimeout(90);
  await page.mouse.up();
  await page.waitForTimeout(rest);
}
const scroll = async (page, to) => {
  await page.evaluate((top) => scrollTo({ top, behavior: 'smooth' }), to);
  await page.waitForTimeout(900);
};

const CLIPS = {
  /** Find a series, add it, and tick what you have read. */
  'clip-add': {
    path: '/library',
    async play(page) {
      await tap(page, page.getByRole('searchbox', { name: 'Search comics' }), 300);
      await page.keyboard.type('orbital choir', { delay: 70 });
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1600);
      await tap(page, page.locator('.results a').first(), 1600);
      await tap(page, page.getByRole('button', { name: 'Add to library' }), 1200);
      await scroll(page, 300);
      await tap(page, page.getByRole('button', { name: /#1 read/ }), 700);
      await tap(page, page.getByRole('button', { name: /^Open #4/ }), 1200);
      await tap(page, page.getByRole('button', { name: 'Read up to here' }), 1600);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(1500);
    },
  },
  /** Browse the recommendations: lay a publisher out, fold it again, look for a title. */
  'clip-recommendations': {
    path: '/recommendations',
    async play(page) {
      await page.waitForTimeout(800);
      await tap(page, page.getByRole('button', { name: /^Show all:/ }).first(), 1500);
      await scroll(page, 900);
      await tap(page, page.getByRole('button', { name: /^Show less:/ }).first(), 1500);
      await scroll(page, 0);
      await tap(page, page.getByRole('textbox', { name: 'Find a recommendation' }), 300);
      await page.keyboard.type('saga', { delay: 110 });
      await page.waitForTimeout(2000);
    },
  },
  /** Follow the timeline: the next issue, a story, another publisher. */
  'clip-timeline': {
    path: '/timeline/marvel',
    async play(page) {
      await page.waitForTimeout(800);
      await tap(page, page.locator('.upnext').first().getByRole('button', { name: /^Mark .* read$/ }), 1500);
      await tap(page, page.locator('.upnext').first().locator('p .link'), 2200);
      await scroll(page, 0);
      await tap(page, page.getByRole('button', { name: 'DC', exact: true }), 2200);
      await scroll(page, 420);
      await page.waitForTimeout(800);
    },
  },
};

/** Keeps every frame the browser draws while a clip plays, and makes an animated WebP of them. */
async function record({ open, url, name, play: { path, play } }) {
  const page = await open({ viewport: { width: 960, height: 640 } });
  await page.addInitScript(POINTER);
  await page.goto(url + path);
  await settled(page);
  const folder = mkdtempSync(join(tmpdir(), 'floppies-frames-'));
  const frames = [];
  const session = await page.context().newCDPSession(page);
  session.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = join(folder, `${String(frames.length).padStart(5, '0')}.png`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, at: metadata.timestamp });
    session.send('Page.screencastFrameAck', { sessionId }).catch(() => null);
  });
  await session.send('Page.startScreencast', { format: 'png', maxWidth: 960, maxHeight: 640 });
  await play(page);
  const end = Date.now() / 1000;
  await session.send('Page.stopScreencast');
  await page.context().close();
  const list = frames.map((f, i) => `file '${f.file}'\nduration ${Math.max((frames[i + 1]?.at ?? end) - f.at, 0.02).toFixed(3)}`);
  writeFileSync(join(folder, 'list.txt'), `${list.join('\n')}\nfile '${frames.at(-1).file}'\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(folder, 'list.txt'), '-vf', 'fps=12', '-c:v', 'libwebp_anim', '-quality', '72', '-compression_level', '6', '-loop', '0', join(OUT, `${name}.webp`)]);
  rmSync(folder, { recursive: true, force: true });
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
