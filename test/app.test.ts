import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Db } from '../server/db.ts';
import { COVERS, RECOMMENDATIONS } from '../server/recommendations-data.ts';
import { createCovers } from '../server/covers.ts';
import { createRecommendations } from '../server/recommendations.ts';
import { createRetries } from '../server/retries.ts';
import { createState } from '../server/state.ts';
import { cleanDate } from '../server/gcd.ts';
import { isCollection, rank } from '../server/ranking.ts';
import { CLOUDFLARE, memoryDb, PASSWORD, startApp } from './fake.ts';

const memoryState = () => createState(memoryDb());

let box: Awaited<ReturnType<typeof startApp>>;
before(async () => { box = await startApp(); });
after(() => box.close());

test('search finds series and leaves collections out', async () => {
  assert.deepEqual((await box.call('GET', '/api/search/comics?q=harbour')).body.best.map((s: any) => s.id), [1]);
});

test('originals in another language can be found', async () => {
  assert.deepEqual((await box.call('GET', '/api/search/comics?q=feux&lang=fr')).body.best.map((s: any) => s.id), [4]);
});

test('a series arrives with every issue, across pages, without joining the library', async () => {
  const { body } = await box.call('GET', '/api/series/1');
  assert.equal(body.issues.length, 250);
  assert.equal(body.issues[9].number, '10');
  assert.equal(body.issues[9].coverDate, '2009-11-01');
  assert.equal(body.inLibrary, 0);
  assert.deepEqual((await box.call('GET', '/api/series')).body, []);
});

test('reading issues puts their series in the library and points to the next one', async () => {
  await box.call('GET', '/api/series/2');
  await box.call('POST', '/api/reads', { items: [1001, 1002].map((ref) => ({ ref })) });
  await box.call('POST', '/api/reads', { items: [1003, 1004, 1005, 1006, 2002, 2003].map((ref) => ({ ref })) });
  const lights = (await box.call('GET', '/api/series')).body.find((s: any) => s.id === 1);
  assert.deepEqual([lights.done, lights.total, lights.nextNumber], [6, 250, '7']);
});

test('credits come from the comic stories, without placeholders', async () => {
  const { body } = await box.call('GET', '/api/issues/1001');
  assert.equal(body.pages, 52);
  assert.deepEqual(body.credits, [{ name: 'Ines Calder', roles: ['Writer'] }, { name: 'Tom Arrieta', roles: ['Pencils', 'Inks'] }, { name: 'Lena Brandt', roles: ['Cover'] }]);
});

test('a series without a description is told by the synopsis of its first issue', async () => {
  assert.equal((await box.call('GET', '/api/series/2')).body.description, '');
  assert.deepEqual((await box.call('GET', '/api/series/2/synopsis')).body, { number: '1', text: 'The lamp goes out, and nobody in the harbour will say why.' });
  assert.equal((await box.call('GET', '/api/series/9999/synopsis')).body, null);
});

test('the week keeps US issues, leaves books out and puts your series first', async () => {
  const { body } = await box.call('GET', '/api/new?week=2026-W51');
  assert.deepEqual(body.map((i: any) => i.id), [1250, 2006]);
});

test('refreshing a series keeps what you read', async () => {
  const { body } = await box.call('POST', '/api/series/1/refresh');
  assert.equal(body.issues.filter((i: any) => i.reads).length, 6);
});

test('skipping moves on to the next issue, counts as neither read nor left, and survives a refresh', async () => {
  const lights = async () => (await box.call('GET', '/api/series')).body.find((x: any) => x.id === 1);
  const { nextId, nextNumber, done } = await lights();
  await box.call('PATCH', `/api/issues/${nextId}`, { skipped: true });
  await box.call('POST', '/api/series/1/refresh');
  const after = await lights();
  assert.deepEqual([after.nextNumber, after.done, after.skipped], [String(Number(nextNumber) + 1), done, 1]);
  await box.call('POST', '/api/reads', { items: [{ ref: nextId }] });
  assert.equal((await lights()).skipped, 0, 'reading it after all ends the skip');
  await box.call('POST', '/api/reads/remove', { items: [{ ref: nextId }] });
  assert.equal((await lights()).nextNumber, nextNumber);
});

test('undo restores the exact state: status, library, skips, and only the readings it added', async () => {
  const look = async () => {
    const s = (await box.call('GET', '/api/series/5')).body;
    return JSON.stringify([s.hold, s.inLibrary, s.issues.map((i: any) => [i.reads, i.skipped])]);
  };
  await box.call('GET', '/api/series/5');
  const outside = await look();
  const read = (refs: number[]) => box.call('POST', '/api/reads', { items: refs.map((ref) => ({ ref })) });
  const first = await read([5001, 5002]);
  await box.call('POST', '/api/reads/undo', first.body.undo);
  assert.equal(await look(), outside, 'a series that was not in the library leaves it again');

  await read([5001]);
  await box.call('PATCH', '/api/issues/5002', { skipped: true });
  await box.call('PATCH', '/api/series/5', { hold: 'dropped' });
  const dropped = await look();
  const more = await read([5001, 5002, 5003]);
  assert.notEqual(await look(), dropped);
  await box.call('POST', '/api/reads/undo', more.body.undo);
  assert.equal(await look(), dropped);

  const gone = await box.call('POST', '/api/reads/remove', { items: [{ ref: 5001 }] });
  assert.equal((await box.call('GET', '/api/series/5')).body.hold, null, 'nothing read: starts over');
  await box.call('POST', '/api/reads/undo', gone.body.undo);
  assert.equal(await look(), dropped);
  await box.call('PATCH', '/api/series/5', { inLibrary: false });
  await box.call('POST', '/api/reads/remove', { items: [{ ref: 5001 }] });
});

test('a series can be wrapped without marking its issues, and stays wrapped when one more is read', async () => {
  const look = async () => { const s = (await box.call('GET', '/api/series/8')).body; return [s.hold, s.issues.filter((i: any) => i.reads).length]; };
  await box.call('GET', '/api/series/8');
  const read = (ref: number) => box.call('POST', '/api/reads', { items: [{ ref }] });
  await read(8001);
  await box.call('PATCH', '/api/series/8', { hold: 'wrapped' });
  assert.deepEqual(await look(), ['wrapped', 1]);
  const { body } = await read(8002);
  assert.deepEqual(await look(), ['wrapped', 2]);
  await box.call('POST', '/api/reads/undo', body.undo);
  await box.call('PATCH', '/api/series/8', { hold: 'reading' });
  await read(8002);
  assert.deepEqual(await look(), [null, 2]);
  await box.call('POST', '/api/reads/remove', { items: [8001, 8002].map((ref) => ({ ref })) });
  await box.call('PATCH', '/api/series/8', { inLibrary: false });
});

test('next is the issue after the highest one read, whatever was missed before', async () => {
  const read = (refs: number[]) => ({ items: refs.map((ref) => ({ ref })) });
  await box.call('GET', '/api/series/6');
  await box.call('POST', '/api/reads', read([6001, 6002, 6007]));
  const s = (await box.call('GET', '/api/series')).body.find((x: any) => x.id === 6);
  assert.deepEqual([s.done, s.total, s.nextNumber], [3, 12, '8']);
  await box.call('POST', '/api/reads/remove', read([6001, 6002, 6007]));
  await box.call('PATCH', '/api/series/6', { inLibrary: false });
});

test('with only a gap left, the gap is next', async () => {
  await box.call('GET', '/api/series/7');
  const { body } = await box.call('POST', '/api/reads', { items: [1, 2, 4, 5, 6, 7, 8].map((n) => ({ ref: 7000 + n })) });
  assert.equal((await box.call('GET', '/api/series')).body.find((s: any) => s.id === 7).nextNumber, '3');
  await box.call('POST', '/api/reads/undo', body.undo);
});

test('a series can be dropped, reading resumes it, and removing it keeps the history', async () => {
  const mine = async () => (await box.call('GET', '/api/series')).body.find((x: any) => x.id === 2);
  await box.call('PATCH', '/api/series/2', { hold: 'dropped' });
  assert.equal((await mine()).hold, 'dropped');
  await box.call('POST', '/api/reads', { items: [{ ref: 2004 }] });
  assert.equal((await mine()).hold, null);
  assert.equal((await box.call('PATCH', '/api/series/2', { hold: 'reading' })).status, 200);
  const { issues } = (await box.call('GET', '/api/stats')).body;
  await box.call('PATCH', '/api/series/2', { inLibrary: false });
  assert.equal(await mine(), undefined);
  assert.equal((await box.call('GET', '/api/stats')).body.issues, issues);
  assert.equal((await box.call('PATCH', '/api/series/2', { hold: 'finished' })).status, 400);
});

test('unmarking can be undone', async () => {
  const reads = async () => (await box.call('GET', '/api/series/1')).body.issues[0].reads;
  const { body } = await box.call('POST', '/api/reads/remove', { items: [{ ref: 1001 }] });
  assert.equal(await reads(), 0);
  await box.call('POST', '/api/reads/undo', body.undo);
  assert.equal(await reads(), 1);
});

test('covers are fetched, and an expired cover link is renewed', async () => {
  const status = async (path: string) => (await fetch(box.url + path, { headers: { Cookie: box.cookie } })).status;
  assert.equal(await status('/covers/issue/1001'), 200);
  box.fake.state.signature = 'b';
  assert.equal(await status('/covers/issue/1001'), 200, 'kept');
  // Links are renewed five minutes after the last time at the earliest. Only here can the test turn back the clock.
  if (!box.db) return;
  box.db.prepare('UPDATE series SET synced_at = 0').run();
  assert.deepEqual(await Promise.all([1002, 1003, 1004].map((n) => status(`/covers/issue/${n}`))), [200, 200, 200]);
});

test('at the hourly limit it explains, stops asking, and stored series still open', async () => {
  box.fake.state.limited = true;
  const first = await box.call('GET', '/api/search/comics?q=unseen');
  assert.equal(first.status, 503);
  assert.match(first.body.error, /30 requests an hour/);
  const asked = box.fake.log.length;
  await box.call('GET', '/api/search/comics?q=another');
  assert.equal(box.fake.log.length, asked);
  assert.equal((await box.call('GET', '/api/series/1')).status, 200);
});

test('bad input is refused, and a failed batch records nothing', async () => {
  const count = async () => (await box.call('GET', '/api/stats')).body.issues;
  const before = await count();
  assert.equal((await box.call('POST', '/api/reads', { items: [{ ref: 1010 }, { ref: 999999 }] })).status, 404);
  assert.equal(await count(), before);
});

test('collections and partial dates are recognised as the database writes them', () => {
  const s = { language: 'en', publication_type: 'book', publishing_format: 'collected edition' };
  assert.equal(isCollection(s), true);
  assert.equal(isCollection({ ...s, publishing_format: 'trade paperback' }), true);
  assert.equal(isCollection({ ...s, publishing_format: 'graphic novel' }), false);
  assert.equal(isCollection({ ...s, publication_type: 'magazine', publishing_format: 'Was Ongoing Series' }), false);
  assert.equal(isCollection({ ...s, language: 'fr' }), true);
  assert.equal(isCollection({ ...s, language: 'fr', publishing_format: 'album' }), false);
  assert.deepEqual(['2009-04-00', '2009-00-00', '2012-07-04', ''].map(cleanDate), ['2009-04-01', null, '2012-07-04', null]);
});

test('on Cloudflare nothing is served without the password', { skip: !CLOUDFLARE }, async () => {
  const get = (path: string, init: RequestInit = {}) => fetch(box.url + path, { redirect: 'manual', ...init });
  const login = (password: string) => get('/login', { method: 'POST', body: new URLSearchParams({ password }) });
  for (const path of ['/api/series', '/api/export', '/covers/issue/1001', '/', '/comics', '/index.html']) {
    assert.equal((await get(path)).status, 401, path);
    assert.equal((await get(path, { headers: { Cookie: `longbox=${PASSWORD}` } })).status, 401, path);
  }
  assert.equal((await get('/api/reads', { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await login('wrong')).status, 401);
  const good = await login(PASSWORD);
  assert.equal(good.status, 303);
  assert.match(good.headers.get('set-cookie')!, /HttpOnly; SameSite=Lax/);
  assert.match(await (await get('/series/1', { headers: { Cookie: box.cookie } })).text(), /<div id="root">/);
});

test('search answers with the series meant, on what the database really returns', () => {
  // name, first year, country, publisher, type, format, issues
  const real = (rows: [string, number, string, string, string, string, number][]) => rows.map(([name, year_began, country, publisher, publication_type, publishing_format, issue_count]) =>
    ({ name, year_began, country, language: 'en', publisher: { name: publisher }, publication_type, publishing_format, issue_count }));
  const M = 'magazine', on = 'was ongoing series', one = 'one-shot', G = 'Gotham Entertainment Group';
  const spider = real([
    ['Ultimate Spider-Man', 2000, 'us', 'Marvel', M, 'was ongoing', 133], ['Ultimate Spider-Man', 2001, 'us', 'Marvel', 'book', 'collected edition', 22],
    ['Ultimate Spider-Man', 2001, 'in', G, M, on, 2], ['Ultimate Spider-Man', 2002, 'gb', 'Panini UK', M, on, 40], ['Ultimate Spider-Man', 2002, 'us', 'Marvel; Wizard', M, one, 1],
    ['Ultimate Spider-Man', 2002, 'in', G, M, on, 36], ['Ultimate Spider-Man', 2005, 'sg', G, M, on, 7], ['Ultimate Spider-Man', 2006, 'my', G, M, on, 6],
    ['Ultimate Spider-Man', 2009, 'us', 'Marvel', M, on, 26], ['Ultimate Spider-Man', 2013, 'gb', 'Panini UK', M, on, 31], ['Ultimate Spider-Man', 2024, 'us', 'Marvel', M, on, 24],
    ['Ultimate Spider-Man (Activision Edition)', 2005, 'us', 'Marvel', M, one, 1], ['Ultimate Spider-Man and X-Men', 2005, 'gb', 'Panini UK', M, on, 50],
    ['Ultimate Spider-Man Annual', 2005, 'us', 'Marvel', M, on, 3], ['Ultimate Spider-Man Collection', 2004, 'us', 'Barnes & Noble Books', 'book', '', 1],
    ['Ultimate Spider-Man Giant Super Special', 2003, 'in', G, M, on, 3], ['Ultimate Spider-Man No. 1 Facsimile Edition', 2026, 'us', 'Marvel', M, one, 1],
    ['Ultimate Spider-Man Special', 2002, 'us', 'Marvel', M, one, 1], ['Ultimate Spider-Man [Target]', 2002, 'us', 'Marvel', M, one, 1],
    ['Ultimate Spider-Man: Incursion', 2025, 'us', 'Marvel', M, 'limited series', 5], ['Marvel Universe Ultimate Spider-Man', 2012, 'us', 'Marvel', M, on, 31],
    ['Miles Morales: Ultimate Spider-Man', 2014, 'us', 'Marvel', M, 'was ongoing', 12],
  ]);
  for (const q of ['ultimate spider', 'Ultimate Spider-Man', 'ultimate spiderman'.replace('rm', 'r m')]) {
    const { best, more } = rank(q, spider);
    assert.deepEqual(best.map((s) => [s.year_began, s.issue_count]), [[2000, 133], [2009, 26], [2024, 24]], q);
    assert.deepEqual(more.map((s) => s.name), ['Marvel Universe Ultimate Spider-Man', 'Miles Morales: Ultimate Spider-Man', 'Ultimate Spider-Man: Incursion', 'Ultimate Spider-Man Annual', 'Ultimate Spider-Man', 'Ultimate Spider-Man Special'], q);
  }
  const avengers = real([
    ['New Avengers', 2005, 'us', 'Marvel', M, on, 64], ['New Avengers', 2010, 'us', 'Marvel', M, on, 35], ['New Avengers', 2013, 'us', 'Marvel', M, on, 33], ['New Avengers', 2014, 'us', 'Marvel', 'book', 'collected edition', 4],
    ['New Avengers: Illuminati', 2006, 'us', 'Marvel', M, one, 1], ['New Avengers: Illuminati', 2007, 'us', 'Marvel', M, 'limited series', 5], ['The New Avengers', 2005, 'in', G, M, on, 7],
  ]);
  assert.deepEqual(rank('new avengers', avengers).best.map((s) => s.year_began), [2005, 2010, 2013]);
  assert.deepEqual(rank('illuminati', avengers).best, [], 'nothing is guessed when no title starts that way');
  assert.equal(rank('illuminati', avengers).more.length, 5);
  assert.equal(rank('batman the killing joke', real([['Batman: The Killing Joke', 1988, 'us', 'DC', M, one, 1]])).best.length, 1, 'a one-shot can be what you mean');
});

test('undoing puts the library back in the order it was', async () => {
  const own = await startApp();
  for (const id of [1, 2]) await own.call('GET', `/api/series/${id}`);
  const mark = async (ref: number) => (await own.call('POST', '/api/reads', { items: [{ ref }] })).body.undo;
  const shelf = async () => (await own.call('GET', '/api/series')).body.map((s: any) => s.id);
  const later = () => new Promise((r) => setTimeout(r, 5));
  await mark(1001);
  await later();
  await mark(2001);
  await later();
  const undo = await mark(1002);
  assert.deepEqual(await shelf(), [1, 2]);
  await own.call('POST', '/api/reads/undo', undo);
  assert.deepEqual(await shelf(), [2, 1]);
  own.close();
});

test('a search of the Grand Comics Database reads past its first hundred series', async () => {
  const own = await startApp();
  const { best, more } = (await own.call('GET', '/api/search/comics?q=anthology&lang=en')).body;
  assert.equal(best.length + more.length, 150);
  // Where the limit runs out on the way, what was read is the answer.
  const cut = await own.call('GET', '/api/search/comics?q=sampler&lang=en');
  assert.deepEqual([cut.status, cut.body.best.length + cut.body.more.length], [200, 100]);
  own.close();
});

test('a cover that can’t be kept is still shown', async () => {
  const state = memoryState();
  const db: Db = {
    transaction: state.db.transaction,
    prepare: (sql) => (sql.includes('INTO covers')
      ? { get: () => undefined, all: () => [], run: () => { throw new Error('string or blob too big'); } }
      : state.db.prepare(sql)),
  };
  state.db.prepare("INSERT INTO series (id, name, synced_at, updated_at) VALUES (1, 'Harbour Lights', 1, 1)").run();
  state.db.prepare("INSERT INTO issues (id, series_id, number, sort, image) VALUES (1, 1, '1', 0, 'https://img.example/1.png')").run();
  const covers = createCovers(db, { coversLately: () => new Map(), renewCovers: async () => {} }, createRetries(state), async () => new Response('png', { headers: { 'content-type': 'image/png' } }));
  assert.equal((await covers.ofIssue(1)).type, 'image/png');
});

test('a recommendation you remove stays removed until you put it back', async () => {
  const id = 'image-comics/saga';
  const change = (body: unknown) => box.call('PATCH', '/api/recommendations', body);
  const gone = async () => (await box.call('GET', '/api/recommendations')).body.removed;
  assert.deepEqual(await gone(), []);
  await change({ id, removed: true });
  await change({ id, removed: true });
  assert.deepEqual(await gone(), [id]);
  assert.equal((await change({ id: 'nonsense', removed: true })).status, 400);
  assert.equal((await change({ id })).status, 400);
  await change({ id, removed: false });
  assert.deepEqual(await gone(), []);
});

test('a recommended series’ cover is downloaded once from where the list says, and nothing else can be asked for', async () => {
  const pick = RECOMMENDATIONS.flatMap((g) => g.series).find((p) => p[7])!;
  const asked: string[] = [];
  const state = memoryState();
  const covers = createCovers(state.db, { coversLately: () => new Map(), renewCovers: async () => {} }, createRetries(state), async (url) => {
    asked.push(String(url));
    return new Response('x', { headers: { 'content-type': 'image/jpeg' } });
  });
  assert.equal((await covers.ofRecommendation(pick[0])).type, 'image/jpeg');
  await covers.ofRecommendation(pick[0]);
  await assert.rejects(covers.ofRecommendation('https://example.com/picture.png'), { status: 404 });
  assert.deepEqual(asked, [COVERS + encodeURI(pick[7]!)]);
});

test('the recommendations name each series once, and their covers stay under the cover host', async () => {
  const all = RECOMMENDATIONS.flatMap((g) => g.series);
  assert.equal(new Set(all.map((p) => p[0])).size, all.length);
  assert.equal(new Set(RECOMMENDATIONS.map((g) => g.publisher)).size, RECOMMENDATIONS.length);
  for (const [id, , , , , , , path] of all) if (path !== null) assert.ok(new URL(COVERS + encodeURI(path)).href.startsWith(COVERS), id);
  assert.equal((await box.call('GET', '/covers/recommendation?id=nobody/nothing')).status, 404);
});

test('a recommended series leads to that series only where the database has it for sure', async () => {
  const found = (id: number, name: string, year: number, publisher: string, count = 6) => ({ id, gcdId: null, name, year, yearEnd: null, publisher, language: 'en', count });
  let asked = 0;
  let list = [found(1, 'Saga of the Swamp', 2012, 'Image'), found(2, 'Saga', 2012, 'Panini'), found(3, 'Saga', 2012, 'Image'), found(4, 'Saga', 1990, 'Image')];
  const state = memoryState();
  const recommendations = createRecommendations(state, { named: async () => { asked++; return list; } });
  assert.deepEqual(await recommendations.series('image-comics/saga'), { series: 3, title: 'Saga' });
  const before = asked;
  assert.deepEqual(await recommendations.series('image-comics/saga'), { series: 3, title: 'Saga' });
  assert.equal(asked, before);
  list = [found(1, 'Saga of the Swamp', 2012, 'Image')];
  state.setNote('recommended:image-comics/saga', null);
  assert.deepEqual(await recommendations.series('image-comics/saga'), { series: null, title: 'Saga' });
  await assert.rejects(recommendations.series('nobody/nothing'), { status: 404 });
  assert.equal((await box.call('GET', '/api/recommendations/series?id=nobody/nothing')).status, 404);
});

test('a recommendation counts as read when that series is finished in your library, and a dropped one as neither', () => {
  const standing = (...series: { id: number; name: string; year: number; publisher: string; done: number; skipped: number; hold?: 'wrapped' | 'dropped' | null }[]) => {
    const state = memoryState();
    for (const s of series) {
      state.db.prepare('INSERT INTO series (id, name, year, publisher, in_library, hold, synced_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, 1, 1)')
        .run(s.id, s.name, s.year, s.publisher, s.hold ?? null);
      for (let n = 1; n <= 10; n++) {
        const issue = s.id * 100 + n;
        const skipped = n > s.done && n <= s.done + s.skipped ? 1 : 0;
        state.db.prepare('INSERT INTO issues (id, series_id, number, sort, skipped) VALUES (?, ?, ?, ?, ?)').run(issue, s.id, String(n), n, skipped);
        if (n <= s.done) state.db.prepare("INSERT INTO reads (kind, ref) VALUES ('issue', ?)").run(String(issue));
      }
    }
    return createRecommendations(state, { named: async () => [] }).standing();
  };
  assert.deepEqual(standing({ id: 1, name: 'Saga', year: 2012, publisher: 'Image', done: 9, skipped: 1 }), { read: ['image-comics/saga'], dropped: [] });
  assert.deepEqual(standing({ id: 1, name: 'Saga', year: 2012, publisher: 'Image', done: 4, skipped: 0, hold: 'wrapped' }), { read: ['image-comics/saga'], dropped: [] });
  assert.deepEqual(standing({ id: 1, name: 'Saga', year: 2012, publisher: 'Image', done: 4, skipped: 0 }), { read: [], dropped: [] });
  assert.deepEqual(standing({ id: 1, name: 'Saga', year: 2012, publisher: 'Image', done: 4, skipped: 0, hold: 'dropped' }), { read: [], dropped: ['image-comics/saga'] });
  assert.deepEqual(standing({ id: 1, name: 'Saga', year: 1995, publisher: 'Image', done: 10, skipped: 0 }, { id: 2, name: 'Saga', year: 2012, publisher: 'Panini', done: 10, skipped: 0 }), { read: [], dropped: [] });
});

test('a story can be in any universe of its publisher, and stays there when changed', async () => {
  const own = await startApp();
  try {
    const entry = async (id: string, publisher = 'marvel') => (await own.call('GET', `/api/timeline/${publisher}`)).body.entries.find((e: any) => e.id === id);
    await own.call('GET', '/api/series/2');
    for (const [publisher, lane] of [['marvel', 'max'], ['marvel', 'e65'], ['dc', 'd55'], ['dc', 'dks']] as const) {
      const made = await own.call('POST', `/api/timeline/${publisher}`, { title: lane, about: '', lane, after: '', parts: [{ series: 2, numbers: '1' }] });
      assert.deepEqual([made.status, (await entry(made.body.id, publisher))?.lane], [200, lane]);
    }
    const story = (await own.call('GET', '/api/timeline/story/marvel-pmax')).body;
    const parts = story.parts.map((p: any, from: number) => ({ from, series: p.series?.id ?? 0, numbers: p.written }));
    const after = (await own.call('GET', '/api/timeline/marvel')).body.entries;
    const before = after[after.findIndex((e: any) => e.id === 'marvel-pmax') - 1].id;
    await own.call('PUT', '/api/timeline/story/marvel-pmax', { title: story.title, about: 'A note of mine.', how: story.how, lane: story.lane, after: before, parts });
    const changed = await entry('marvel-pmax');
    assert.deepEqual([changed.about, changed.lane], ['A note of mine.', 'max']);
  } finally { own.close(); }
});

test('a recommendation leads to the copy its series moved to', async () => {
  const state = memoryState();
  state.db.prepare("INSERT INTO series (id, name, synced_at, updated_at) VALUES (2, 'Saga', 1, 1), (1000000102, 'Saga', 1, 1)").run();
  state.setNote('recommended:image-comics/saga', 2);
  state.setNote('moved:2', 1000000102);
  const recommendations = createRecommendations(state, { named: async () => [] });
  assert.deepEqual(await recommendations.series('image-comics/saga'), { series: 1000000102, title: 'Saga' });
});

test('a file with a story that can’t be read is refused', async () => {
  const own = await startApp();
  try {
    const file = (parts: string) => ({ series: [], issues: [], reads: [], timeline: { added: [{ id: 1, publisher: 'marvel', after: '', lane: 'm', title: 'Broken', main: 1, about: '', parts }], notes: [] } });
    for (const parts of ['[1]', '[["Name",2000,5,7]]', '[]', '[[null,null,5,"1"]]']) assert.equal((await own.call('POST', '/api/restore', file(parts))).status, 400, parts);
    assert.equal((await own.call('GET', '/api/timeline/marvel')).status, 200);
    assert.equal((await own.call('POST', '/api/restore', file('[["Name",null,5,"1 2",1]]'))).status, 200);
  } finally { own.close(); }
});
