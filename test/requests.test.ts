import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HttpError } from '../server/errors.ts';
import { METRON } from '../server/metron.ts';
import { createPeople } from '../server/people.ts';
import { RECOMMENDATIONS } from '../server/recommendations-data.ts';
import { createRefresh } from '../server/refresh.ts';
import { createRetries } from '../server/retries.ts';
import { createState } from '../server/state.ts';
import { CLOUDFLARE, memoryDb, startApp } from './fake.ts';

// How often Floppies asks others for something, above all when it doesn't work.

// The pictures asked for are counted in this process, and stored copies are aged by hand.
const here = { skip: CLOUDFLARE && 'needs this process' };

/** Runs `work` and gives the addresses starting with `prefix` that the server asked for meanwhile. */
async function asked(prefix: string, work: () => Promise<unknown>, answer?: () => Response) {
  const real = globalThis.fetch;
  const list: string[] = [];
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith(prefix)) return real(url, init);
    list.push(String(url).slice(prefix.length));
    return answer ? answer() : real(url, init);
  };
  try { await work(); } finally { globalThis.fetch = real; }
  return list;
}

test('a picture that is refused is not asked for again right away', here, async () => {
  const box = await startApp(0, true);
  try {
    await box.call('GET', `/api/series/${METRON + 101}`);
    box.db!.prepare('UPDATE series SET synced_at = 0').run();
    box.fake.state.signature = 'gone';
    const covers = () => Promise.all([1, 2, 3, 4].map((n) => fetch(`${box.url}/covers/issue/${METRON + 101000 + n}`)));
    const all = await asked(box.fake.base, async () => { await covers(); await covers(); });
    assert.equal(all.filter((u) => u.startsWith('/img/')).length, 4);
    assert.equal(all.filter((u) => u === '/metron/api/series/101/').length, 1, 'and the series is fetched again once for all of them');
  } finally { box.close(); }
});

test('a synopsis that can’t be fetched is left for a while', here, async () => {
  const box = await startApp(0, true);
  try {
    await box.call('GET', `/api/series/${METRON + 101}`);
    const all = await asked(box.fake.base, async () => {
      for (let i = 0; i < 2; i++) assert.equal((await box.call('GET', `/api/series/${METRON + 101}/synopsis`)).body, null);
    }, () => new Response('', { status: 404 }));
    assert.equal(all.length, 1);
  } finally { box.close(); }
});

test('a series that can’t be fetched again is asked for once, however many covers want it', here, async () => {
  const box = await startApp(0, true);
  try {
    await box.call('GET', `/api/series/${METRON + 101}`);
    box.db!.prepare('UPDATE series SET synced_at = 0').run();
    box.db!.prepare('DELETE FROM cache').run();
    box.fake.state.signature = 'gone';
    box.fake.state.broken = 101;
    const all = await asked(box.fake.base, async () => { for (const n of [1, 2, 3, 4, 5]) await fetch(`${box.url}/covers/issue/${METRON + 101000 + n}`); });
    assert.equal(all.filter((u) => u === '/metron/api/series/101/').length, 3, 'one fetch, with its two retries');
  } finally { box.close(); }
});

test('a recommendation cover that is refused is left to the browser', here, async () => {
  const box = await startApp();
  try {
    const [id] = RECOMMENDATIONS.flatMap((g) => g.series).find((p) => p[7])!;
    const tries = await asked('https://images.comicbookroundup.com/', async () => {
      for (let n = 0; n < 5; n++) assert.equal((await fetch(`${box.url}/covers/recommendation?id=${encodeURIComponent(id)}`)).status, 404);
    }, () => new Response('no', { status: 403 }));
    assert.equal(tries.length, 1);
  } finally { box.close(); }
});

// Cloudflare drops the app from memory between two turns of the background work, so each turn here is a new one.
test('after a restart, a series that failed waits and the others get their turn', async () => {
  const db = memoryDb();
  for (const id of [1, 2, 3]) db.prepare("INSERT INTO series (id, name, in_library, synced_at, updated_at) VALUES (?, 'S', 1, ?, 1)").run(id, id);
  const turns: number[] = [];
  const turn = () => {
    const state = createState(db);
    return createRefresh(state, { metron: true, pace: 0, retries: createRetries(state), fetch: async (id) => {
      turns.push(id);
      if (id === 1) throw new HttpError(502, 'down');
      state.db.prepare('UPDATE series SET synced_at = ? WHERE id = ?').run(Date.now(), id);
    } }).step();
  };
  for (let n = 0; n < 5; n++) await turn();
  assert.deepEqual(turns, [1, 2, 3]);
});

test('after a restart, an issue that failed waits and the others get their turn', async () => {
  const db = memoryDb();
  for (const n of [1, 2, 3]) db.prepare("INSERT INTO reads (id, kind, ref) VALUES (?, 'issue', ?)").run(n, String(METRON + n));
  const turns: number[] = [];
  const turn = () => {
    const state = createState(db);
    return createPeople(state, { metron: true, pace: 0, retries: createRetries(state), details: async (id) => {
      turns.push(id - METRON);
      if (id === METRON + 3) throw new HttpError(502, 'down');
      return { stories: [], synopsis: '', characters: 'Hero', pages: null, credits: [], link: '', from: '' };
    } }).step();
  };
  await turn();
  // The pause after a failure holds after a restart too.
  assert.ok((await turn())! > 0);
  assert.deepEqual(turns, [3]);
  db.prepare("DELETE FROM retries WHERE name = 'people'").run();
  for (let n = 0; n < 4; n++) await turn();
  assert.deepEqual(turns, [3, 2, 1]);
});

test('a series page doesn’t fetch again what just failed', async () => {
  const state = createState(memoryDb());
  state.db.prepare("INSERT INTO series (id, name, in_library, synced_at, updated_at) VALUES (1, 'S', 1, 0, 1)").run();
  const turns: number[] = [];
  let error: Error = new HttpError(502, 'down');
  const refresh = createRefresh(state, { metron: true, pace: 0, retries: createRetries(state), fetch: async (id) => { turns.push(id); throw error; } });
  for (let n = 0; n < 3; n++) { refresh.ask(1); await refresh.catchUp(1); }
  assert.deepEqual(turns, [1]);
  // Whatever went wrong, the stored copy still shows.
  state.db.prepare('DELETE FROM retries').run();
  error = new TypeError('an answer that can’t be read');
  refresh.ask(1);
  await refresh.catchUp(1);
  assert.deepEqual(turns, [1, 1]);
});

test('a lookup in the timeline that failed is not repeated on every visit, only when you ask', here, async () => {
  const box = await startApp(0, true);
  try {
    box.fake.state.broken = 130;
    const look = (again?: boolean) => box.call('POST', '/api/timeline/story/marvel-siege10/match', { part: 0, ...(again && { again }) });
    let first = 0, second = 0;
    const all = await asked(box.fake.base, async () => {
      first = (await look()).status;
      second = (await look()).status;
    });
    assert.deepEqual([first, second], [502, 502]);
    assert.equal(all.filter((u) => u === '/metron/api/series/130/').length, 3, 'one fetch, with its two retries');
    box.fake.state.broken = 0;
    assert.equal((await look()).status, 502);
    assert.equal((await look(true)).status, 200);
    assert.equal((await look()).body.missing, 0);
  } finally { box.close(); }
});

test('the same thing asked at the same moment is asked for once', here, async () => {
  const box = await startApp(0, true);
  try {
    const all = await asked(box.fake.base, () => Promise.all([1, 2, 3, 4].map(() => box.call('GET', '/api/search/comics?q=copper&lang=en'))));
    assert.equal(all.length, 1);
  } finally { box.close(); }
});

test('a series that keeps failing to move to Metron is left alone for a while', here, async () => {
  const data = mkdtempSync(join(tmpdir(), 'longbox-'));
  const old = await startApp(0, false, data);
  await old.call('PATCH', '/api/series/5', { inLibrary: true }).then(() => old.call('GET', '/api/series/5'));
  await old.call('PATCH', '/api/series/5', { inLibrary: true });
  old.close();
  const now = await startApp(0, true, data);
  try {
    now.fake.state.broken = 105;
    const all = await asked(now.fake.base, async () => { for (let n = 0; n < 5; n++) assert.equal((await now.call('GET', '/api/series/5')).body.id, 5); });
    assert.equal(all.filter((u) => u === '/metron/api/series/105/').length, 6, 'two fetches, each with its two retries');
  } finally { now.close(); }
});

test('a series still shows when Metron’s answer about its copy is cut off', here, async () => {
  const data = mkdtempSync(join(tmpdir(), 'longbox-'));
  const old = await startApp(0, false, data);
  await old.call('GET', '/api/series/5');
  await old.call('PATCH', '/api/series/5', { inLibrary: true });
  old.close();
  const now = await startApp(0, true, data);
  try {
    const cut = () => new Response(new ReadableStream({ pull: (c) => c.error(new TypeError('terminated')) }), { headers: { 'content-type': 'application/json' } });
    const tries = await asked(`${now.fake.base}/metron/api/series/?gcd_id=`, async () => {
      const page = await now.call('GET', '/api/series/5');
      assert.deepEqual([page.status, page.body.id], [200, 5]);
    }, cut);
    assert.equal(tries.length, 1);
  } finally { now.close(); }
});
