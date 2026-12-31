import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { METRON } from '../server/metron.ts';
import { placed, type Ranking, ranking } from '../server/ranked.ts';
import { RUNS } from '../server/runs.ts';
import { TIMELINE } from '../server/timeline-data.ts';
import { startApp } from './fake.ts';

test('every run is made of stories that exist, each in one run only', () => {
  for (const p of ['marvel', 'dc'] as const) {
    const ids = RUNS[p].flatMap(([, , list]) => list.split(' ').map((id) => `${p}-${id}`));
    const known = new Set(TIMELINE[p].entries.map((e) => e.id));
    assert.deepEqual(ids.filter((id) => !known.has(id)), []);
    assert.equal(new Set(ids).size, ids.length);
  }
});

const story = (id: string, first: number, read: number[], more: Partial<Ranking> = {}): Ranking => ({
  id, publisher: 'marvel', title: id, by: 'A. Writer, B. Artist', passed: false, issues: [0, 1].map((n) => ({ issue: first + n, read: read[n] ?? 0, out: true, waits: !read[n], hasCover: true })), ...more,
});

test('a run is offered once its last story is read, by that story only', () => {
  const look = (stories: Ranking[], order: string[] = []) => ranking(stories, [], order);
  const half = look([story('marvel-supp', 1, [1, 2]), story('marvel-supp2', 3, [])]);
  assert.equal(half.offer([1, 2]), null);
  assert.equal(half.about('marvel-supp'), null);
  assert.deepEqual(half.waiting.map((i) => [i.title, i.by, i.done, i.stories, i.finished]), [['Supreme Power', 'J. Michael Straczynski', 1, 2, false]]);
  const done = look([story('marvel-supp', 1, [1, 2]), story('marvel-supp2', 3, [3, 4])]);
  assert.equal(done.offer([4])?.id, 'marvel-supp');
  assert.equal(done.about('marvel-supp'), null);
  assert.equal(done.about('marvel-supp2')?.at, null);
  // Skipping the last story makes the one before it the last.
  assert.equal(look([story('marvel-supp', 1, [1, 2]), story('marvel-supp2', 3, [], { passed: true })]).about('marvel-supp')?.id, 'marvel-supp');
  // Once ranked, every story of it says where it is, and nothing is offered.
  const ranked = look([story('marvel-supp', 1, [1, 2]), story('marvel-supp2', 3, [3, 4]), story('marvel-hom', 5, [5, 6])], ['marvel-hom', 'marvel-supp']);
  assert.deepEqual([ranked.about('marvel-supp')?.at, ranked.about('marvel-supp2')?.at, ranked.offer([4])], [2, 2, null]);
  // What was kept under another story of the run still counts.
  assert.deepEqual(look([story('marvel-supp', 1, [1]), story('marvel-supp2', 3, [])], ['marvel-supp2']).ranked.map((i) => i.id), ['marvel-supp']);
});

test('placing', () => {
  assert.deepEqual(placed(['a', 'b', 'c'], 'x', 'b'), ['a', 'b', 'x', 'c']);
  assert.deepEqual(placed(['a', 'b', 'c'], 'c', null), ['c', 'a', 'b']);
  assert.deepEqual(placed([], 'a', null), ['a']);
});

let box: Awaited<ReturnType<typeof startApp>>;
before(async () => { box = await startApp(0, true); });
after(() => box.close());

test('the ranking is kept, can be changed and undone', async () => {
  const say = async (method: string, path: string, body?: unknown) => { const r = await box.call(method, path, body); assert.equal(r.status, 200, `${path}: ${JSON.stringify(r.body)}`); return r.body; };
  const issue = (series: number, n: number) => ({ ref: String(METRON + series * 1000 + n) });
  for (const id of [101, 130]) await say('GET', `/api/series/${METRON + id}`);
  await say('POST', '/api/reads', { items: [issue(130, 1)] });
  const all = await say('POST', '/api/reads', { items: [issue(130, 2), issue(130, 3), issue(130, 4)] });
  assert.equal(all.offer.title, 'Siege');
  await say('POST', '/api/reads', { items: [issue(101, 1)] });
  const { ranked, waiting } = await say('GET', '/api/ranking');
  assert.deepEqual(ranked, []);
  assert.equal(waiting[0].id, 'marvel-siege10');
  const other = waiting[1].id;
  assert.equal((await say('GET', '/api/timeline/story/marvel-siege10')).rank.at, null);
  assert.equal((await say('POST', '/api/ranking', { id: 'marvel-siege10', after: null })).before, undefined);
  assert.equal((await say('POST', '/api/ranking', { id: other, after: 'marvel-siege10' })).before, undefined);
  const order = async () => (await say('GET', '/api/ranking')).ranked.map((i: { id: string }) => i.id);
  assert.deepEqual(await order(), ['marvel-siege10', other]);
  assert.equal((await say('POST', '/api/ranking', { id: other, after: null })).before, 'marvel-siege10');
  assert.deepEqual(await order(), [other, 'marvel-siege10']);
  assert.equal((await say('GET', '/api/timeline/story/marvel-siege10')).rank.at, 2);
  assert.equal((await say('DELETE', `/api/ranking/${other}`)).before, null);
  assert.deepEqual(await order(), ['marvel-siege10']);
  assert.equal((await box.call('POST', '/api/ranking', { id: 'nothing', after: null })).status, 404);
  assert.equal((await box.call('POST', '/api/ranking', { id: 'marvel-siege10', after: other })).status, 400);
});
