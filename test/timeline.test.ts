import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { METRON } from '../server/metron.ts';
import { TIMELINE } from '../server/timeline-data.ts';
import { startApp } from './fake.ts';

let box: Awaited<ReturnType<typeof startApp>>;
before(async () => { box = await startApp(0, true); });
after(() => box.close());
const get = async (path: string) => (await box.call('GET', path)).body;
const read = (refs: number[]) => box.call('POST', '/api/reads', { items: refs.map((ref) => ({ ref })) });
const match = async (id: string, part = 0) => (await box.call('POST', `/api/timeline/story/${id}/match`, { part })).body;
const issues = async (id: string) => (await get(`/api/timeline/story/${id}`)).items.map((i: any) => i.issue);
const page = () => get('/api/timeline/marvel');
/** The issues suggested: one per story being read, then the next one in the order. */
const top = (p: any) => [p.reading.map((c: any) => c.issue), p.direct?.entry];
const HARBOUR = METRON + 101, FERRY = METRON + 102;

test('the order names stories and issues, never editions', () => {
  for (const { entries, sections, lanes } of Object.values(TIMELINE)) {
    assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
    for (const e of entries) {
      assert.doesNotMatch(`${e.title} ${e.how ?? ''}`, /omnibus|\bvol\.|ultimate collection|hardcover|paperback/i, e.id);
      assert.doesNotMatch(e.title, / by [A-Z]/, e.id);
      assert.ok(sections[e.section] && lanes.some((l) => l.key === e.lane) && e.runs.length, e.id);
      for (const [part, numbers] of e.runs) assert.ok(e.parts[Number(part)] && /^\S+( \S+)*$/.test(String(numbers)), e.id);
    }
  }
});

const FIRST = TIMELINE.marvel.entries[0]!.id;
test('a fresh log starts with the first story, and asks for nothing by itself', async () => {
  const p = await page();
  assert.deepEqual([p.reading, p.direct.entry, p.direct.issue, p.then.length], [[], FIRST, null, 11]);
  assert.equal(box.fake.log.length, 0);
});

test('the last chapters follow the dates, and nothing speaks of the present', () => {
  for (const { entries, sections } of Object.values(TIMELINE)) {
    for (const [i, e] of entries.entries()) if (i) assert.ok(e.section >= entries[i - 1]!.section && e.section - entries[i - 1]!.section <= 1, e.id);
    const said = [...sections.flatMap((s) => [s.title, s.lead]), ...entries.flatMap((e) => [e.title, e.about, e.how ?? '', e.when])];
    for (const words of said) assert.doesNotMatch(words.replace('Marvel NOW!', ''), /\btoday\b|\bnow\b(?! on)|\bcurrent|still running|\bto now\b|\bsince\b|so far|new ultimate/i, words);
  }
  const at = (id: string) => TIMELINE.marvel.entries.findIndex((e) => e.id === `marvel-${id}`);
  const order = ['axe', 'inv', 'ithor', 'us1', 'ul1', 'oyi', 'ul2', 'owud', 'imper', 'end', 'fin', 'arm', 'kx', 'av26'].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('each series of a story has a line of its own, with its years', async () => {
  const { entries } = await page();
  const of = (id: string) => entries.find((e: any) => e.id === id);
  assert.deepEqual([of('marvel-uxm1').title, of('marvel-uxm1').issues], ['Ultimate X-Men (Part 1)', ['Ultimate X-Men (2001) by Mark Millar, Geoff Johns #1–12, ½ (2001–02)']]);
  assert.equal(of('marvel-jms').title, 'Amazing Spider-Man, Coming Home');
  assert.deepEqual(of('marvel-av1').issues, ['New Avengers (2013) by Jonathan Hickman #1–7 (2012–13)', 'Avengers (2012) by Jonathan Hickman #1–17 (2012–13)']);
});

test('two series of the same name are told apart by year, and nothing is asked twice', async () => {
  assert.deepEqual([await match('marvel-siege10'), await match('marvel-siege')], [{ missing: 0 }, { missing: 0 }]);
  assert.deepEqual(await issues('marvel-siege10'), [1, 2, 3, 4].map((n) => METRON + 130000 + n));
  assert.deepEqual(await issues('marvel-siege'), [1, 2, 3, 4].map((n) => METRON + 131000 + n));
  const asked = box.fake.log.length;
  await match('marvel-siege10');
  assert.equal(await match('marvel-alias').then((m) => m.missing), 28);
  const once = box.fake.log.length;
  assert.equal(await match('marvel-alias').then((m) => m.missing), 28);
  assert.deepEqual([once > asked, box.fake.log.length], [true, once]);
  assert.equal((await get('/api/timeline/story/marvel-alias')).parts[0].tried, true);
});

test('a series that went back to its old numbers is found in both places', async () => {
  assert.deepEqual(await match('marvel-jms2b'), { missing: 0 });
  const found = await issues('marvel-jms2b');
  assert.deepEqual([found[0], found.at(-1)], [METRON + 132046, METRON + 133502]);
  assert.match((await page()).entries.find((e: any) => e.id === 'marvel-jms2b').issues[0], /^Amazing Spider-Man \(1999\) by J. Michael Straczynski #46–58, 500–502 /);
});

test('everything being read is on top with its next issue, then the first story still unread', async () => {
  const { undo: both } = (await read([METRON + 130001, METRON + 130002])).body;
  assert.deepEqual(top(await page()), [[METRON + 130003], FIRST], 'whatever was read last, the order starts at its first gap');
  await read([METRON + 132046]);
  assert.deepEqual(top(await page()), [[METRON + 132047, METRON + 130003], FIRST], 'two at a time, in the order of the timeline');
  await box.call('PATCH', `/api/issues/${METRON + 130003}`, { skipped: true });
  assert.equal((await page()).reading[1].number, '4');
  const { undo } = (await read([METRON + 130004])).body;
  let p = await page();
  assert.deepEqual(top(p), [[METRON + 132047], FIRST], 'a finished story leaves');
  assert.equal(p.entries.find((e: any) => e.id === 'marvel-siege10').finished, true);
  await box.call('POST', '/api/reads/undo', undo);
  // The status on the shelf decides.
  await box.call('PATCH', `/api/series/${METRON + 130}`, { hold: 'paused' });
  assert.deepEqual(top(await page()), [[METRON + 132047], FIRST]);
  await box.call('PATCH', `/api/series/${METRON + 130}`, { hold: 'wrapped' });
  p = await page();
  assert.equal(p.entries.find((e: any) => e.id === 'marvel-siege10').finished, true, 'a wrapped series counts as read');
  await box.call('PATCH', `/api/series/${METRON + 130}`, { hold: 'reading' });
  assert.equal((await page()).reading.length, 2);
  assert.ok(both.drop.length === 2);
});

test('the timeline one is the first unread issue, shown only when no card has it', async () => {
  const added = (await box.call('POST', '/api/timeline/marvel', { title: 'First', about: '', lane: 'm', after: '', parts: [{ series: FERRY, numbers: '1-4' }] })).body.id;
  const { undo } = (await read([METRON + 102001])).body;
  let p = await page();
  assert.deepEqual([p.reading[0].number, p.direct], ['2', null], 'the same issue is not shown twice');
  await read([METRON + 102003]);
  p = await page();
  assert.deepEqual([p.reading[0].number, p.direct.entry, p.direct.number], ['4', added, '2'], 'a gap left behind is the first unread one');
  await box.call('POST', '/api/reads/remove', { items: [{ ref: METRON + 102003 }] });
  await box.call('POST', '/api/reads/undo', undo);
  await box.call('DELETE', `/api/timeline/story/${added}`);
});

test('a series goes on in its next story once one is done', async () => {
  const done = (await get('/api/timeline/story/marvel-jms2b')).items.map((i: any) => i.issue).filter((i: number) => i !== METRON + 132046);
  const { undo } = (await read(done)).body;
  const p = await page();
  assert.equal(p.reading[0].entry, 'marvel-jms2c', 'the story after, not the ones left behind');
  await box.call('POST', '/api/reads/undo', undo);
});

test('a story can be started, paused and skipped by hand', async () => {
  const set = (body: object, id = 'marvel-siege') => box.call('PATCH', `/api/timeline/story/${id}`, body);
  await set({ reading: true });
  assert.ok((await page()).reading.some((c: any) => c.issue === METRON + 131001));
  await set({ reading: false });
  assert.ok(!(await page()).reading.some((c: any) => c.entry === 'marvel-siege'));
  await read([METRON + 131001]);
  assert.ok((await page()).reading.some((c: any) => c.issue === METRON + 131002), 'reading on resumes it');
  await set({ passed: true });
  assert.ok(!(await page()).reading.some((c: any) => c.entry === 'marvel-siege'));
  await set({ passed: false });
  await set({ passed: true }, FIRST);
  assert.equal((await page()).direct.entry, TIMELINE.marvel.entries[1]!.id);
  await set({ passed: false }, FIRST);
});

test('a wrong match can be corrected and put back', async () => {
  assert.equal((await box.call('PUT', '/api/timeline/story/marvel-siege/series', { part: 0, series: METRON + 130 })).status, 200);
  assert.equal((await issues('marvel-siege'))[0], METRON + 130001);
  await box.call('PUT', '/api/timeline/story/marvel-siege/series', { part: 0, series: null });
  assert.equal((await issues('marvel-siege'))[0], METRON + 131001);
});

test('your own entries: added, read, changed, removed and brought back', async () => {
  const add = (body: object) => box.call('POST', '/api/timeline/marvel', { title: 'The Harbour', about: '', lane: 'm', after: 'marvel-siege10', parts: [{ series: HARBOUR, numbers: '1-3, 7' }, { series: FERRY, numbers: '5+' }], ...body });
  const { body: { id } } = await add({});
  let p = await page();
  const at = p.entries.findIndex((e: any) => e.id === id);
  assert.deepEqual([p.entries[at - 1].id, p.entries[at].issues], ['marvel-siege10', ['Harbour Lights (2009) by Ines Calder #1–3, 7 (2009)', 'Night Ferry (2012) by Ines Calder #5–6 (2012)']]);
  assert.deepEqual((await get(`/api/timeline/story/${id}`)).items.map((i: any) => i.number), ['1', '2', '3', '7', '5', '6']);
  const second = (await add({ title: 'After it', after: id, parts: [{ series: FERRY, numbers: '' }] })).body.id;
  assert.equal((await page()).entries[at + 1].id, second);
  for (const [bad, message] of [[{ parts: [{ series: HARBOUR, numbers: '999' }] }, 'Harbour Lights has no issue 999.'], [{ parts: [{ series: HARBOUR, numbers: '5-2' }] }, '5-2 runs backwards.'], [{ title: ' ' }, 'Give it a title.'], [{ parts: [] }, 'Choose at least one series.'], [{ lane: 'z' }, 'Choose a universe.'], [{ after: 'nowhere' }, 'Choose where it goes.']] as const) {
    const answer = await add(bad);
    assert.deepEqual([answer.status, answer.body.error], [400, message]);
  }
  const change = (after: string) => box.call('PUT', `/api/timeline/story/${id}`, { title: 'The Pier', about: 'Mine', lane: 'u', after, parts: [{ series: HARBOUR, numbers: '1' }] });
  assert.equal((await change(second)).status, 400, 'not after what follows it');
  assert.equal((await change('')).status, 200);
  p = await page();
  assert.deepEqual([p.entries[0].title, p.entries[0].lane, p.entries[1].id], ['The Pier', 'u', second]);
  const gone = (await box.call('DELETE', `/api/timeline/story/${id}`)).body;
  assert.equal((await page()).entries[0].id, second);
  await box.call('POST', '/api/timeline/restore', gone);
  assert.deepEqual((await page()).entries.slice(0, 2).map((e: any) => e.id), [id, second]);
  assert.equal((await get('/api/export')).timeline.added.length, 2);
  for (const [method, path] of [['DELETE', '/api/timeline/story/marvel-siege'], ['GET', '/api/timeline/story/nope'], ['GET', '/api/timeline/image']] as const) assert.equal((await box.call(method, path)).status, 404);
});
