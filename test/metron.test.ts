import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { daysOf, METRON } from '../server/metron.ts';
import { CLOUDFLARE, startApp } from './fake.ts';

let box: Awaited<ReturnType<typeof startApp>>;
before(async () => { box = await startApp(0, true); });
after(() => box.close());
const get = async (path: string) => (await box.call('GET', path)).body;
const read = (refs: number[]) => box.call('POST', '/api/reads', { items: refs.map((ref) => ({ ref })) });

test('with a Metron login, search gives the series and no collection', async () => {
  const { best, more } = await get('/api/search/comics?q=harbour%20lights&lang=en');
  assert.deepEqual(best.map((s: any) => [s.name, s.year, s.count]), [['Harbour Lights', 2009, 250], ['Harbour Lights', 2024, 1]]);
  assert.deepEqual(more.map((s: any) => s.name), ['Harbour Lights Annual', 'Harbour Lights: Dawn']);
});

test('results get the cover of their first issue, in one request, even after a restart', async () => {
  const asked = box.fake.log.length;
  const covers = await get('/api/search/covers?q=harbour%20lights');
  assert.equal(box.fake.log.length, asked + 1);
  assert.equal(covers[METRON + 121], METRON + 121001);
  assert.equal((await fetch(`${box.url}/covers/issue/${covers[METRON + 121]}`, { headers: { Cookie: box.cookie } })).status, 200);
});

test('a Metron series arrives whole and in order, with covers, details and a link back', async () => {
  const series = await get(`/api/series/${METRON + 101}`);
  assert.deepEqual([series.name, series.issues.length, series.issues[9].number, series.issues[249].number], ['Harbour Lights', 250, '10', '250']);
  const [first] = series.issues;
  const cover = await fetch(`${box.url}/covers/issue/${first.id}`, { headers: { Cookie: box.cookie } });
  assert.deepEqual([cover.status, cover.headers.get('content-type')], [200, 'image/png']);
  const details = await get(`/api/issues/${first.id}`);
  assert.deepEqual(details.credits, [{ name: 'Ines Calder', roles: ['Writer'] }, { name: 'Tom Arrieta', roles: ['Artist', 'Cover'] }]);
  assert.equal(details.characters, 'The Keeper; Mr Gull');
  assert.equal(details.pages, 32);
  assert.match(details.synopsis, /Text from Wikipedia/);
  assert.equal(details.link, `https://metron.cloud/issue/${first.id - METRON}/`);
  await read([first.id, series.issues[1].id]);
  const [mine] = await get('/api/series');
  assert.deepEqual([mine.id, mine.done, mine.nextNumber], [METRON + 101, 2, '3']);
});

test('the week leaves collections out and puts your series first', async () => {
  const week = await get('/api/new?week=2026-W51');
  assert.deepEqual(week.map((i: any) => [i.name, i.number, i.mine]), [['Harbour Lights', '250', true], ['Harbour Lights', '1', false]]);
  assert.ok(box.fake.log.includes('/metron/api/issue/?store_date_range_after=2026-12-14&store_date_range_before=2026-12-20'));
  assert.deepEqual([daysOf('2026-W01'), daysOf('2026-W53'), daysOf('2027-W01')], [['2025-12-29', '2026-01-04'], ['2026-12-28', '2027-01-03'], ['2027-01-04', '2027-01-10']]);
});

test('a short limit is waited out', async () => {
  box.fake.state.burst = 0;
  assert.equal((await get(`/api/series/${METRON + 105}`)).issues.length, 36);
});

test('a log from before Metron moves over when a series is opened, or stays whole', { skip: CLOUDFLARE }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'longbox-'));
  const old = await startApp(0, false, data);
  for (const id of [5, 7]) await old.call('GET', `/api/series/${id}`);
  const mark = (refs: number[]) => old.call('POST', '/api/reads', { items: refs.map((ref) => ({ ref })) });
  await mark([5001, 5002, 5002]);
  await mark([7001, 7008]); // Metron has only five issues of this one
  await old.call('PATCH', '/api/issues/5003', { skipped: true });
  await old.call('PATCH', '/api/series/5', { hold: 'paused' });
  old.close();
  // The Grand Comics Database often adds the old numbering in brackets.
  const written = new DatabaseSync(join(data, 'longbox.db'));
  written.exec("UPDATE issues SET number = '2 [471]' WHERE id = 5002; DELETE FROM lists");
  written.close();

  const now = await startApp(0, true, data);
  const see = async (path: string) => (await now.call('GET', path)).body;
  const before = await see('/api/stats');
  assert.equal((await see('/api/search/comics?q=copper&lang=en')).best[0].inLibrary, true, 'known in search already');
  const moved = await see('/api/series/5');
  assert.deepEqual([moved.id, moved.hold, moved.inLibrary], [METRON + 105, 'paused', 1]);
  assert.deepEqual(moved.issues.slice(0, 4).map((i: any) => [i.reads, i.skipped]), [[1, 0], [2, 0], [0, 1], [0, 0]]);
  assert.deepEqual((await see('/api/series/7')).issues.map((i: any) => i.reads), [1, 0, 0, 0, 0, 0, 0, 1], 'an issue without a match keeps everything in place');
  assert.deepEqual((await see('/api/series')).map((s: any) => s.id).sort((a: number, b: number) => a - b), [7, METRON + 105]);
  assert.equal((await see('/api/stats')).issues, before.issues);
  assert.equal((await see(`/api/series/${METRON + 105}`)).issues[1].reads, 2, 'and only once');
  now.close();
});

test('a story you gave a series from before Metron still shows what you read, once the series moves', { skip: CLOUDFLARE }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'longbox-'));
  const old = await startApp(0, false, data);
  for (const id of [2, 5, 7]) await old.call('GET', `/api/series/${id}`);
  const add = async (title: string, series: number, numbers: string) => (await old.call('POST', '/api/timeline/marvel', { title, about: '', lane: 'm', after: '', parts: [{ series, numbers }] })).body.id;
  const own = await add('Mine', 5, '1-3');
  await old.call('PUT', '/api/timeline/story/marvel-siege/series', { part: 0, series: 2 });
  const how = (await old.call('GET', '/api/timeline/story/marvel-alias')).body;
  await old.call('PUT', '/api/timeline/story/marvel-alias', { title: how.title, about: how.about, how: how.how, lane: how.lane, after: '', parts: [{ series: 5, numbers: '4-5' }] });
  const beyond = await add('Beyond Metron', 7, '6-8'); // Metron has only five issues of this one
  await old.call('POST', '/api/reads', { items: [5001, 5002, 5004, 2001, 7001].map((ref) => ({ ref })) });
  const read = async (app: typeof old, id: string) => (await app.call('GET', `/api/timeline/story/${id}`)).body.items.map((i: any) => Math.min(1, i.read));
  const stories = [own, 'marvel-siege', 'marvel-alias', beyond];
  const before = await Promise.all(stories.map((id) => read(old, id)));
  assert.deepEqual(before, [[1, 1, 0], [1, 0, 0, 0], [1, 0], [0, 0, 0]]);
  old.close();

  const now = await startApp(0, true, data);
  const see = async (path: string) => (await now.call('GET', path)).body;
  for (const id of [2, 5]) assert.equal((await see(`/api/series/${id}`)).id, METRON + 100 + id);
  assert.deepEqual(await Promise.all(stories.map((id) => read(now, id))), before);
  assert.equal((await see(`/api/timeline/story/${own}`)).parts[0].series.id, METRON + 105);
  assert.equal((await see('/api/series/7')).id, 7, 'an issue one of your stories names has no match, so nothing moves');
  now.close();

  // A log whose series had already moved, without the stories knowing, puts itself right when the series is next fetched.
  const db = new DatabaseSync(join(data, 'longbox.db'));
  assert.equal(db.prepare("DELETE FROM timeline_notes WHERE key LIKE 'moved:%'").run().changes, 2);
  db.close();
  const later = await startApp(0, true, data);
  for (const id of [2, 5]) await later.call('POST', `/api/series/${METRON + 100 + id}/refresh`);
  assert.deepEqual(await Promise.all(stories.map((id) => read(later, id))), before);
  later.close();
});

test('stats rank characters, writers and artists, fetched on their own and only once', async () => {
  const own = await startApp(0, true, undefined, 30);
  const stats = async () => (await own.call('GET', '/api/stats')).body;
  const [first] = (await own.call('GET', `/api/series/${METRON + 101}`)).body.issues;
  await own.call('GET', `/api/series/${METRON + 102}`);
  await own.call('POST', '/api/reads', { items: [first.id, first.id + 1, METRON + 102001].map((ref) => ({ ref })) });
  for (let i = 0; i < 100 && (await stats()).known < 3; i++) await new Promise((r) => setTimeout(r, 100));
  const s = await stats();
  assert.deepEqual([s.known, s.all, s.quick], [3, 3, true]);
  assert.deepEqual(s.characters, [{ label: 'Mr Gull', n: 3 }, { label: 'The Keeper', n: 3 }]);
  assert.deepEqual([s.writers, s.artists], [[{ label: 'Ines Calder', n: 3 }], [{ label: 'Tom Arrieta', n: 3 }]]);
  assert.ok(s.series.every((b: any) => b.id > 0));
  const named = async (q: string) => (await own.call('GET', `/api/search/names?q=${encodeURIComponent(q)}`)).body.map((k: any) => [k.role, k.name, k.series.reduce((sum: number, x: any) => sum + x.n, 0)]);
  assert.deepEqual([await named('calder'), await named('TOM ARRIETA'), await named('ines'), await named('')], [[['writers', 'Ines Calder', 3]], [['artists', 'Tom Arrieta', 3]], [], []]);
  assert.deepEqual(await named(s.characters[0].label), [['characters', s.characters[0].label, s.characters[0].n]]);
  const pages = () => own.fake.log.filter((u) => /\/issue\/\d+\/$/.test(u)).length;
  assert.equal(pages(), 3);
  await own.call('POST', '/api/reads/remove', { items: [{ ref: first.id }] });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(pages(), 3, 'nothing is asked twice');
  own.close();
});

test('two series of one name and year each have their own bar', async () => {
  const own = await startApp(0, true);
  for (const id of [150, 151]) await own.call('GET', `/api/series/${METRON + id}`);
  await own.call('POST', '/api/reads', { items: [150001, 151001, 151002].map((n) => ({ ref: METRON + n })) });
  assert.deepEqual((await own.call('GET', '/api/stats')).body.series, [{ label: 'Silk (2015)', n: 2, id: METRON + 151 }, { label: 'Silk (2015)', n: 1, id: METRON + 150 }]);
  own.close();
});

test('a series that fails to move to Metron leaves the copy you have within reach', { skip: CLOUDFLARE }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'longbox-'));
  const old = await startApp(0, false, data);
  await old.call('PATCH', '/api/series/5', { inLibrary: true }).then(() => old.call('GET', '/api/series/5'));
  await old.call('PATCH', '/api/series/5', { inLibrary: true });
  old.close();
  const now = await startApp(0, true, data);
  now.fake.state.broken = 105;
  const answer = await now.call('GET', '/api/series/5');
  assert.deepEqual([answer.status, answer.body.id], [200, 5]);
  now.fake.state.broken = 0;
  assert.equal((await now.call('GET', '/api/series/5')).body.id, METRON + 105);
  now.close();
});

test('asking for new issues while the series is already being fetched fetches it again', async () => {
  const own = await startApp(0, true);
  own.fake.state.burst = 0;
  const first = own.call('GET', `/api/series/${METRON + 105}`);
  await new Promise((r) => setTimeout(r, 300));
  const again = own.call('POST', `/api/series/${METRON + 105}/refresh`);
  assert.deepEqual([(await first).status, (await again).status], [200, 200]);
  assert.equal(own.fake.log.filter((u) => u.includes('/series/105/issue_list/')).length, 2);
  own.close();
});

test('a corrected story needs only its own numbers on Metron, and an unnumbered issue is not #1', { skip: CLOUDFLARE }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'longbox-'));
  const old = await startApp(0, false, data);
  for (const id of [5, 7]) await old.call('GET', `/api/series/${id}`);
  // Eight issues here and five on Metron. The story is #1-4.
  await old.call('PUT', '/api/timeline/story/marvel-siege/series', { part: 0, series: 7 });
  await old.call('POST', '/api/reads', { items: [7001, 7002, 5001].map((ref) => ({ ref })) });
  old.close();
  const written = new DatabaseSync(join(data, 'longbox.db'));
  written.exec("UPDATE issues SET number = '[nn]' WHERE id = 5001; DELETE FROM lists");
  written.close();
  const now = await startApp(0, true, data);
  assert.equal((await now.call('GET', '/api/series/7')).body.id, METRON + 107);
  assert.deepEqual((await now.call('GET', '/api/timeline/story/marvel-siege')).body.items.map((i: any) => Math.min(1, i.read)), [1, 1, 0, 0]);
  assert.equal((await now.call('GET', '/api/series/5')).body.id, 5);
  now.close();
});
