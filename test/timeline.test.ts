import { CHAINS } from '../server/chains.ts';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { METRON } from '../server/metron.ts';
import { clean, expand, rearrange } from '../server/ranges.ts';
import { TIMELINE } from '../server/timelines.ts';
import { CLOUDFLARE, startApp } from './fake.ts';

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
    for (const words of said) assert.doesNotMatch(words.replace(/Marvel NOW!|You Really Got Me Now/, ''), /\btoday\b|\bnow\b(?! on)|\bcurrent|still running|\bto now\b|\bsince\b|so far|new ultimate/i, words);
  }
  const at = (id: string) => TIMELINE.marvel.entries.findIndex((e) => e.id === `marvel-${id}`);
  const order = ['axe', 'inv', 'ithor', 'us1', 'ul1', 'oyi', 'ul2', 'owud', 'imper', 'end', 'fin', 'arm', 'kx', 'av26'].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('a story comes after the ones it was cut from, and no issue is in two of them', () => {
  for (const { entries } of Object.values(TIMELINE)) for (const [i, e] of entries.entries()) if (e.of) {
    const whole = entries.findIndex((o) => o.id === e.of);
    assert.ok(whole >= 0 && (whole < i || ['dc-ic', 'dc-wwr1'].includes(e.of)), e.id);
  }
  for (const id of ['marvel-usm1', 'marvel-ihulk', 'dc-gc']) {
    const seen = TIMELINE[id.startsWith('dc') ? 'dc' : 'marvel'].entries.filter((e) => e.id === id || e.of === id).flatMap((e) => e.runs.flatMap(([k, n]) => String(n).split(' ').map((x) => `${e.parts[Number(k)]![0]} ${x}`)));
    assert.equal(new Set(seen).size, seen.length, id);
  }
});

test('each series of a story has a line of its own, with its years', async () => {
  const { entries } = await page();
  const of = (id: string) => entries.find((e: any) => e.id === id);
  assert.deepEqual([of('marvel-uxm1').title, of('marvel-uxm1').issues], ['Ultimate X-Men, The Tomorrow People', ['Ultimate X-Men (2001) by Mark Millar, Geoff Johns #1–6, ½ (2001–02)']]);
  assert.equal(of('marvel-jms').title, 'Amazing Spider-Man, Coming Home');
  assert.deepEqual(of('marvel-av1').issues, ['New Avengers (2013) by Jonathan Hickman #1–6 (2012–13)', 'Avengers (2012) by Jonathan Hickman #1–6 (2012–13)']);
  assert.deepEqual(of('marvel-av1w').issues, ['New Avengers (2013) by Jonathan Hickman #7 (2013)', 'Avengers (2012) by Jonathan Hickman #7–17 (2013)']);
});

test('two series of the same name are told apart by year, and nothing is asked twice', async () => {
  assert.deepEqual([await match('marvel-siege10'), await match('marvel-siege')], [{ missing: 0 }, { missing: 0 }]);
  assert.deepEqual(await issues('marvel-siege10'), [1, 2, 3, 4].map((n) => METRON + 130000 + n));
  assert.deepEqual(await issues('marvel-siege'), [1, 2, 3, 4].map((n) => METRON + 131000 + n));
  const asked = box.fake.log.length;
  await match('marvel-siege10');
  assert.equal(await match('marvel-alias').then((m) => m.missing), 10);
  const once = box.fake.log.length;
  assert.equal(await match('marvel-alias').then((m) => m.missing), 10);
  assert.deepEqual([once > asked, box.fake.log.length], [true, once]);
  assert.equal((await get('/api/timeline/story/marvel-alias')).parts[0].tried, true);
});

test('the parts of a run know each other, in the order of the timeline', async () => {
  for (const p of ['marvel', 'dc', 'valiant'] as const) {
    const at = new Map(TIMELINE[p].entries.map((e, i) => [e.id, i]));
    for (const chain of CHAINS[p]) {
      const places = chain.split(' ').map((id) => at.get(`${p}-${id}`) ?? -1);
      assert.ok(places[0]! >= 0 && places.every((n, i) => !i || n > places[i - 1]!), chain);
    }
  }
  const { before, after } = (await box.call('GET', '/api/timeline/story/marvel-bota')).body;
  assert.deepEqual([before, after], [['marvel-anxm', 'marvel-uxr1', 'marvel-wolverine-x-men-3'], ['marvel-anx2', 'marvel-uxr2', 'marvel-wolverine-x-men-finale']]);
  assert.deepEqual((await box.call('GET', '/api/timeline/story/marvel-hom')).body.after, []);
});

test('any story can be taken out and put back in its place, and the parts around it meet', async () => {
  const ids = async () => (await page()).entries.map((e: any) => e.id);
  const all = await ids();
  const own = (await box.call('POST', '/api/timeline/marvel', { title: 'After it', about: '', lane: 'm', after: 'marvel-newx2', parts: [{ series: FERRY, numbers: '1' }] })).body.id;
  assert.equal((await box.call('PATCH', '/api/timeline/story/marvel-newx2', { removed: true })).status, 200);
  const at = all.indexOf('marvel-newx2');
  assert.deepEqual(await ids(), [...all.slice(0, at), own, ...all.slice(at + 1)], 'what followed it stays there');
  assert.deepEqual((await page()).gone, [{ id: 'marvel-newx2', title: 'New X-Men, New Worlds / Riot at Xavier’s' }]);
  assert.equal((await box.call('GET', '/api/timeline/story/marvel-newx2')).status, 404);
  assert.deepEqual((await box.call('GET', '/api/timeline/story/marvel-newx')).body.after, ['marvel-newx3']);
  await box.call('DELETE', `/api/timeline/story/${own}`);
  await box.call('PATCH', '/api/timeline/story/marvel-newx2', { removed: false });
  assert.deepEqual([await ids(), (await page()).gone], [all, []]);
  assert.equal((await box.call('PATCH', '/api/timeline/story/marvel-nothing', { removed: true })).status, 404);
});

test('a series that belongs to another story of the same name is not mistaken for this one', async () => {
  // Only the one of 2018 is known, and its first issues came out within a year of the older story.
  await box.call('GET', `/api/series/${METRON + 152}`);
  assert.deepEqual([...new Set(await issues('marvel-bp1'))], [null]);
  assert.deepEqual(await issues('marvel-bp3'), Array.from({ length: 12 }, (_, i) => METRON + 152001 + i));
});

test('two series of the same name and year are told apart by when their issues came out', async () => {
  assert.deepEqual([await match('marvel-silk1'), await match('marvel-silk2')], [{ missing: 0 }, { missing: 0 }]);
  assert.deepEqual(await issues('marvel-silk1'), [1, 2, 3, 4, 5, 6, 7].map((n) => METRON + 150000 + n));
  assert.deepEqual(await issues('marvel-silk2'), Array.from({ length: 19 }, (_, i) => METRON + 151001 + i));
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
  await box.call('PATCH', `/api/series/${FERRY}`, { hold: 'paused' });
  p = await page();
  assert.deepEqual([p.reading.some((c: any) => c.entry === added), p.direct.entry, p.direct.number], [false, added, '2'], 'a paused series keeps its place in the order');
  await box.call('PATCH', `/api/series/${FERRY}`, { hold: 'dropped' });
  assert.equal((await page()).direct.entry, FIRST, 'a dropped one does not');
  await box.call('PATCH', `/api/series/${FERRY}`, { hold: 'reading' });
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

test('a story that came with the app: changed, moved, and put back', async () => {
  const id = 'marvel-siege';
  const was = await page();
  const order = was.entries.map((e: any) => e.id);
  const s = await get(`/api/timeline/story/${id}`);
  const place = order[order.indexOf(id) - 1];
  const same = s.parts.map((p: any, from: number) => ({ from, numbers: p.written }));
  const change = (body: object, on = id) => box.call('PUT', `/api/timeline/story/${on}`, { title: s.title, about: s.about, how: s.how, lane: s.lane, after: place, parts: same, ...body });
  const list = async () => (await get(`/api/timeline/story/${id}`)).items.map((i: any) => `${i.part}/${i.number}`);
  const before = await list();
  assert.equal((await change({})).status, 200);
  assert.equal((await get(`/api/timeline/story/${id}`)).edited, false, 'nothing changed, nothing kept');
  // Words only: the issues stay as they are.
  await change({ title: 'My Siege', how: 'Slowly.' });
  let now = await get(`/api/timeline/story/${id}`);
  assert.deepEqual([now.title, now.how, now.about, now.edited, await list()], ['My Siege', 'Slowly.', s.about, true, before]);
  // One issue out, and another series in.
  const [first, ...rest] = before.filter((x: string) => x.startsWith('0/')).map((x: string) => x.slice(2));
  await change({ parts: [{ from: 0, numbers: rest.join(', ') }, ...same.slice(1), { series: FERRY, numbers: '2-3' }] });
  assert.deepEqual(await list(), [...before.filter((x: string) => x !== `0/${first}`), `${same.length}/2`, `${same.length}/3`]);
  now = await get(`/api/timeline/story/${id}`);
  assert.deepEqual([now.title, now.parts.at(-1).fixed, now.items.at(-1).issue !== null], [s.title, true, true]);
  // And back in, at its place.
  await change({ parts: [{ from: 0, numbers: [first, ...rest].join(' ') }, ...same.slice(1)] });
  assert.deepEqual(await list(), before);
  for (const [bad, message] of [[{ parts: [{ from: 0, numbers: '1, 999' }] }, /has no issue 999/], [{ parts: [{ from: 0, numbers: '3-1' }] }, /runs backwards/], [{ parts: [] }, /at least one series/], [{ title: '' }, /title/], [{ after: 'nowhere' }, /where it goes/], [{ after: id }, /after itself/]] as const) {
    const answer = await change(bad);
    assert.equal(answer.status, 400);
    assert.match(answer.body.error, message);
  }
  // Moved to the start, then everything back, and undone.
  await change({ after: '' });
  assert.deepEqual((await page()).entries.map((e: any) => e.id), [id, ...order.filter((x: string) => x !== id)]);
  const gone = (await box.call('DELETE', `/api/timeline/story/${id}`)).body;
  assert.deepEqual([(await page()).entries, await list()], [was.entries, before]);
  await box.call('POST', '/api/timeline/restore', gone);
  assert.equal((await page()).entries[0].id, id);
  await box.call('DELETE', `/api/timeline/story/${id}`);
  // Behind one of your own, which then goes away: it returns to its place.
  const own = (await box.call('POST', '/api/timeline/marvel', { title: 'Mine', lane: 'm', after: order[2], parts: [{ series: FERRY, numbers: '1' }] })).body.id;
  await change({ after: own });
  assert.equal((await page()).entries[4].id, id);
  await box.call('DELETE', `/api/timeline/story/${own}`);
  assert.deepEqual((await page()).entries.map((e: any) => e.id), order);
  await box.call('DELETE', `/api/timeline/story/${id}`);
});

test('a number the book does not print is the same number without its brackets', () => {
  assert.deepEqual(['[1]', '[1] [Eighth Printing]', '30 [471]', '[nn]'].map(clean), ['1', '1', '30', '[nn]']);
});

test('a mixed reading order survives a change', () => {
  const order = [[0, '1'], [1, '7'], [0, '2'], [1, '8'], [0, '4']].map(([part, number]) => ({ part: Number(part), number: String(number) }));
  const says = (parts: Parameters<typeof rearrange>[1]) => rearrange(order, parts).map((s) => `${s.part}/${s.number}`).join(' ');
  assert.equal(says([{ from: 0, numbers: ['1', '2', '3', '4'] }, { from: 1, numbers: null }]), '0/1 1/7 0/2 0/3 1/8 0/4');
  assert.equal(says([{ from: 0, numbers: ['0', '1', '4'] }, { from: 1, numbers: ['8'] }]), '0/0 0/1 1/8 0/4');
  assert.equal(says([{ from: 1, numbers: null }, { from: null, numbers: ['5'] }]), '0/7 0/8 1/5');
  assert.deepEqual(expand('1-3, 5, ½ 8+'), { numbers: ['1', '2', '3', '5', '½', '8'], from: '8' });
});

test('a story and the library share one status for each series', async () => {
  const id = (await box.call('POST', '/api/timeline/marvel', { title: 'Both', about: '', lane: 'm', after: '', parts: [{ series: FERRY, numbers: '1-2' }, { series: HARBOUR, numbers: '20-22' }] })).body.id;
  for (const s of [FERRY, HARBOUR]) await box.call('PATCH', `/api/series/${s}`, { inLibrary: false });
  const shelf = async (s: number) => { const x = (await get('/api/series')).find((y: any) => y.id === s); return x ? x.hold : 'out'; };
  const set = async (body: object) => (await box.call('PATCH', `/api/timeline/story/${id}`, body)).body.undo;
  const here = async () => (await page()).reading.some((c: any) => c.entry === id);
  assert.equal(await shelf(FERRY), 'out');
  const undo = await set({ reading: true });
  assert.deepEqual([await shelf(FERRY), await shelf(HARBOUR), await here()], ['reading', 'out', true], 'starting it puts its series in the library');
  await box.call('POST', '/api/timeline/restore', { status: undo });
  assert.deepEqual([await shelf(FERRY), await here()], ['out', false]);
  await set({ reading: true });
  await set({ reading: false });
  assert.deepEqual([await shelf(FERRY), await here()], [null, false], 'paused with nothing read is to read');
  await box.call('PATCH', `/api/series/${FERRY}`, { hold: 'reading' });
  assert.equal(await here(), true, 'started in the library, started here');
  await box.call('PATCH', `/api/series/${FERRY}`, { hold: 'paused' });
  assert.deepEqual([await shelf(FERRY), await here()], [null, false]);
  // Reading on brings in the next series.
  const { undo: one } = (await read([METRON + 102001])).body;
  assert.deepEqual([await shelf(FERRY), await shelf(HARBOUR), await here()], [null, 'out', true]);
  await set({ reading: false });
  assert.deepEqual([await shelf(FERRY), await here()], ['paused', false]);
  const { undo: two } = (await read([METRON + 102002])).body;
  assert.deepEqual([await shelf(HARBOUR), await here()], ['reading', true], 'the next one joins the library');
  let s = await get(`/api/timeline/story/${id}`);
  assert.deepEqual(s.parts.map((p: any) => [p.series.done, p.series.total, p.series.hold]), [[2, 6, null], [0, 250, 'reading']]);
  await set({ series: HARBOUR, hold: 'paused' });
  assert.deepEqual([await shelf(HARBOUR), await here()], [null, false], 'pausing the next series puts the story aside');
  await set({ series: HARBOUR, hold: 'reading' });
  assert.equal(await here(), true);
  await set({ series: HARBOUR, hold: 'dropped' });
  assert.deepEqual([await shelf(HARBOUR), await here(), (await page()).direct?.entry === id], ['dropped', false, false]);
  assert.equal((await box.call('PATCH', `/api/timeline/story/${id}`, { series: 1, hold: 'paused' })).status, 404);
  await box.call('POST', '/api/reads/undo', two);
  assert.equal(await shelf(HARBOUR), 'out');
  await box.call('POST', '/api/reads/undo', one);
  await box.call('DELETE', `/api/timeline/story/${id}`);
});

test('every series of a story can join the library without being started', async () => {
  const id = (await box.call('POST', '/api/timeline/marvel', { title: 'Keep', about: '', lane: 'm', after: '', parts: [{ series: FERRY, numbers: '1-2' }, { series: HARBOUR, numbers: '20-22' }] })).body.id;
  for (const s of [FERRY, HARBOUR]) await box.call('PATCH', `/api/series/${s}`, { inLibrary: false, hold: null });
  const shelf = async () => (await get('/api/series')).filter((y: any) => y.id === FERRY || y.id === HARBOUR).map((y: any) => y.id).sort();
  const parts = async () => (await get(`/api/timeline/story/${id}`)).parts.map((p: any) => [p.series.inLibrary, p.series.hold]);
  const { undo } = (await box.call('PATCH', `/api/timeline/story/${id}`, { library: true })).body;
  assert.deepEqual(await shelf(), [FERRY, HARBOUR].sort());
  assert.deepEqual(await parts(), [[1, null], [1, null]]);
  assert.ok(!(await page()).reading.some((c: any) => c.entry === id), 'in the library is not being read');
  await box.call('POST', '/api/timeline/restore', { status: undo });
  assert.deepEqual(await shelf(), []);
  await box.call('DELETE', `/api/timeline/story/${id}`);
});

test('a title filed under another spelling is found', async () => {
  const part = TIMELINE.dc.entries.find((e) => e.id === 'dc-rtw')!.parts.findIndex((p) => p[0] === 'Rann-Thanagar War');
  assert.deepEqual(await match('dc-rtw', part), { missing: 0 });
  assert.equal((await get('/api/timeline/story/dc-rtw')).parts[part].series.name, 'Rann/Thanagar War');
});

test('an annual is found however its year is written, also where Metron has none', async () => {
  const at = (id: string, name: string) => Object.values(TIMELINE).flatMap((t) => t.entries).find((e) => e.id === id)!.parts.findIndex((p) => p[0] === name);
  const of = async (id: string, part: number) => (await get(`/api/timeline/story/${id}`)).parts[part];
  const newx = at('marvel-newx', 'New X-Men Annual');
  assert.deepEqual(await match('marvel-newx', newx), { missing: 0 });
  assert.equal((await of('marvel-newx', newx)).series.name, 'X-Men 2001');
  const annual = (await get('/api/timeline/story/marvel-newx')).items[3];
  assert.deepEqual([annual.issue, annual.hasCover], [9001, true]);
  await read([9001]);
  assert.ok((await get('/api/timeline/story/marvel-newx')).items[3].read);
  const nw = at('dc-nw', 'Nightwing 2021 Annual');
  assert.deepEqual(await match('dc-nw', nw), { missing: 0 });
  assert.equal((await of('dc-nw', nw)).series.name, 'Nightwing Annual');
  // The annual of the year after is another one.
  assert.equal((await match('dc-nwb', at('dc-nwb', 'Nightwing 2022 Annual'))).missing, 1);
});

test('saving your own story without touching a part leaves its issues as they are, whatever came out since', async () => {
  const body = { title: 'Early days', about: '', lane: 'm', after: '', parts: [{ series: HARBOUR, numbers: '1-3' }] };
  const { body: { id } } = await box.call('POST', '/api/timeline/marvel', body);
  const numbers = async () => (await get(`/api/timeline/story/${id}`)).items.map((i: any) => i.number);
  box.fake.state.point = HARBOUR - METRON;
  await box.call('POST', `/api/series/${HARBOUR}/refresh`);
  assert.deepEqual(await numbers(), ['1', '2', '3']);
  // As the editor sends it: the part it was, and the numbers as they are written.
  const save = async (title: string, typed: string) => {
    const s = await get(`/api/timeline/story/${id}`);
    const answer = await box.call('PUT', `/api/timeline/story/${id}`, { ...body, title, parts: [{ from: 0, series: s.parts[0].series.id, numbers: typed || s.parts[0].written }] });
    assert.equal(answer.status, 200);
  };
  await save('Early days, renamed', '');
  assert.deepEqual(await numbers(), ['1', '2', '3']);
  // What you do type is read as ever.
  await save('Early days', '1-4');
  assert.deepEqual(await numbers(), ['1', '2', '2.1', '3', '4']);
  box.fake.state.point = 0;
  await box.call('DELETE', `/api/timeline/story/${id}`);
});

test('a story you paused comes back when you read on, also after unmarking an issue', async () => {
  const own = await startApp(0, true);
  const { body: { id } } = await own.call('POST', '/api/timeline/marvel', { title: 'Mine', about: '', lane: 'm', after: '', parts: [{ series: HARBOUR, numbers: '30-35' }] });
  const [first, second] = (await own.call('GET', `/api/timeline/story/${id}`)).body.items.map((i: any) => i.issue);
  const mark = (ref: number) => own.call('POST', '/api/reads', { items: [{ ref }] });
  const onTop = async () => (await own.call('GET', '/api/timeline/marvel')).body.reading.some((c: any) => c.entry === id);
  await mark(first);
  await mark(second);
  await own.call('PATCH', `/api/timeline/story/${id}`, { reading: false });
  assert.equal(await onTop(), false);
  await own.call('POST', '/api/reads/remove', { items: [{ ref: second }] });
  assert.equal(await onTop(), false, 'unmarking is not reading on');
  await mark(second);
  assert.equal(await onTop(), true);
  own.close();
});

test('two stories can’t end up behind each other, also with a removed one in between', async () => {
  const own = await startApp(0, true);
  const order = async () => (await own.call('GET', '/api/timeline/marvel')).body.entries.map((e: any) => e.id);
  const [, , b, r, x] = await order();
  const move = async (id: string, after: string) => {
    const s = (await own.call('GET', `/api/timeline/story/${id}`)).body;
    return own.call('PUT', `/api/timeline/story/${id}`, { title: s.title, about: s.about, how: s.how, lane: s.lane, after, parts: s.parts.map((p: any, from: number) => ({ from, numbers: p.written })) });
  };
  const far = (await order())[8];
  assert.equal((await move(r, far)).status, 200);
  assert.equal((await move(x, r)).status, 200);
  await own.call('PATCH', `/api/timeline/story/${r}`, { removed: true });
  const was = await order();
  const answer = await move(far, x);
  assert.deepEqual([answer.status, answer.body.error], [400, 'It can’t go after itself, or after a story placed behind it.']);
  assert.deepEqual(await order(), was);
  assert.equal((await move(b, x)).status, 200, 'another story still can');
  assert.equal((await move(far, r)).body.error, 'Choose where it goes.');
  own.close();
});

test('saving your own story leaves it behind the story it follows, also while that one is removed', async () => {
  const own = await startApp(0, true);
  const order = async () => (await own.call('GET', '/api/timeline/marvel')).body.entries.map((e: any) => e.id);
  const was = await order();
  const behind = was[3];
  const body = { title: 'Mine', about: '', lane: 'm', after: behind, parts: [{ series: FERRY, numbers: '1' }] };
  const { body: { id } } = await own.call('POST', '/api/timeline/marvel', body);
  await own.call('PATCH', `/api/timeline/story/${behind}`, { removed: true });
  // What the form holds when its place isn't changed: the story before it.
  const before = (await order())[(await order()).indexOf(id) - 1];
  assert.equal(before, was[2]);
  assert.equal((await own.call('PUT', `/api/timeline/story/${id}`, { ...body, title: 'Mine still', after: before, parts: [{ from: 0, series: FERRY, numbers: '1' }] })).status, 200);
  await own.call('PATCH', `/api/timeline/story/${behind}`, { removed: false });
  assert.deepEqual((await order()).slice(2, 5), [was[2], behind, id]);
  // A place you do choose is taken.
  await own.call('PUT', `/api/timeline/story/${id}`, { ...body, after: was[1], parts: [{ from: 0, series: FERRY, numbers: '1' }] });
  assert.deepEqual((await order()).slice(1, 3), [was[1], id]);
  own.close();
});

test('a correction made while a series is being looked up is kept', async () => {
  const own = await startApp(0, true);
  await own.call('GET', `/api/series/${FERRY}`);
  own.fake.state.burst = 0; // The lookup has to wait, long enough to correct it meanwhile.
  const looking = own.call('POST', '/api/timeline/story/marvel-siege10/match', { part: 0 });
  await new Promise((r) => setTimeout(r, 300));
  await own.call('PUT', '/api/timeline/story/marvel-siege10/series', { part: 0, series: FERRY });
  await looking;
  const part = (await own.call('GET', '/api/timeline/story/marvel-siege10')).body.parts[0];
  assert.deepEqual([part.corrected, part.series.id], [true, FERRY]);
  own.close();
});

test('every part with a plus keeps up with new issues, each after its own last one', async () => {
  const own = await startApp(0, true);
  const body = { title: 'Both', about: '', lane: 'm', after: '', parts: [{ series: FERRY, numbers: '' }, { series: HARBOUR, numbers: '1-3' }] };
  const { body: { id } } = await own.call('POST', '/api/timeline/marvel', body);
  const story = async () => (await own.call('GET', `/api/timeline/story/${id}`)).body;
  const list = async () => (await story()).items.map((i: any) => `${i.part}/${i.number}`).join(' ');
  const out = async (series: number, more: number) => {
    own.fake.state.more[series - METRON] = more;
    await own.call('POST', `/api/series/${series}/refresh`);
  };
  await out(FERRY, 2);
  assert.equal(await list(), '0/1 0/2 0/3 0/4 0/5 0/6 0/7 0/8 1/1 1/2 1/3');
  assert.deepEqual((await story()).parts.map((p: any) => p.written), ['1+', '1–3']);
  // Saved as it stands, or without the part behind it, it goes on growing.
  const save = async (parts: object[]) => { const a = await own.call('PUT', `/api/timeline/story/${id}`, { ...body, parts }); assert.deepEqual([a.status, a.body.error], [200, undefined]); };
  await save((await story()).parts.map((p: any, from: number) => ({ from, series: p.series.id, numbers: p.written })));
  await out(FERRY, 3);
  assert.equal(await list(), '0/1 0/2 0/3 0/4 0/5 0/6 0/7 0/8 0/9 1/1 1/2 1/3');
  await save([{ from: 0, series: FERRY, numbers: '1+' }]);
  await out(FERRY, 4);
  assert.equal(await list(), '0/1 0/2 0/3 0/4 0/5 0/6 0/7 0/8 0/9 0/10');
  // Where the story takes the same series up again later, the new ones belong there.
  await save([{ from: 0, series: FERRY, numbers: '1+' }, { series: HARBOUR, numbers: '1' }, { series: FERRY, numbers: '9, 10+' }]);
  await out(FERRY, 5);
  assert.equal((await story()).items.map((i: any) => `${i.part}/${i.number}`).slice(-4).join(' '), '1/1 2/9 2/10 2/11');
  own.close();
});

test('a story that came with the app, with a series you added to it, keeps up with both', async () => {
  const own = await startApp(0, true);
  const id = 'marvel-siege';
  const story = async () => (await own.call('GET', `/api/timeline/story/${id}`)).body;
  const s = await story();
  const change = (parts: object[]) => own.call('PUT', `/api/timeline/story/${id}`, { title: s.title, about: s.about, how: s.how, lane: s.lane, after: '', parts });
  assert.equal((await change([{ from: 0, numbers: s.parts[0].written }, { series: FERRY, numbers: '5+' }])).status, 200);
  assert.equal((await change([{ from: 0, numbers: s.parts[0].written }, { from: 1, numbers: '5+' }, { series: HARBOUR, numbers: '1' }])).status, 200);
  own.fake.state.more[FERRY - METRON] = 2;
  await own.call('POST', `/api/series/${FERRY}/refresh`);
  const now = await story();
  assert.deepEqual(now.items.filter((i: any) => i.part > 0).map((i: any) => `${i.part}/${i.number}`), ['1/5', '1/6', '1/7', '1/8', '2/1']);
  assert.equal(now.parts[1].written, '5+');
  own.close();
});

test('undo gives a reading back its number, so a story stays as paused or not as it was', async () => {
  const own = await startApp(0, true);
  const { body: { id } } = await own.call('POST', '/api/timeline/marvel', { title: 'Mine', about: '', lane: 'm', after: '', parts: [{ series: HARBOUR, numbers: '30-35' }] });
  const [first, second] = (await own.call('GET', `/api/timeline/story/${id}`)).body.items.map((i: any) => i.issue);
  const mark = (ref: number) => own.call('POST', '/api/reads', { items: [{ ref }] });
  const unmark = async (ref: number) => (await own.call('POST', '/api/reads/remove', { items: [{ ref }] })).body.undo;
  const onTop = async () => (await own.call('GET', '/api/timeline/marvel')).body.reading.some((c: any) => c.entry === id);
  await mark(first);
  await mark(second);
  await own.call('PATCH', `/api/timeline/story/${id}`, { reading: false });
  await unmark(second);
  await mark(second);
  const undo = await unmark(second);
  await own.call('POST', '/api/reads/undo', undo);
  assert.equal(await onTop(), true);
  own.close();
});

test('a story changed before every part could grow goes on growing at its end', { skip: CLOUDFLARE }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'longbox-'));
  const old = await startApp(0, true, data);
  await old.call('GET', `/api/series/${FERRY}`);
  old.close();
  // As such a change was stored: one plus for the whole story, and none on the parts.
  const edit = { issues: { parts: [{ name: 'Night Ferry', year: 2012, series: FERRY }], list: [{ part: 0, number: '5' }, { part: 0, number: '6' }], open: true } };
  const db = new DatabaseSync(join(data, 'longbox.db'));
  db.prepare("INSERT INTO timeline_notes (key, value) VALUES ('edit:marvel-siege', ?)").run(JSON.stringify(edit));
  // One whose last number is not the furthest in the series.
  const around = { issues: { ...edit.issues, list: ['6', '1', '2', '3'].map((number) => ({ part: 0, number })) } };
  db.prepare("INSERT INTO timeline_notes (key, value) VALUES ('edit:marvel-siege10', ?)").run(JSON.stringify(around));
  db.close();
  const now = await startApp(0, true, data);
  now.fake.state.more[FERRY - METRON] = 1;
  await now.call('POST', `/api/series/${FERRY}/refresh`);
  const story = (await now.call('GET', '/api/timeline/story/marvel-siege')).body;
  assert.deepEqual([story.items.map((i: any) => i.number), story.parts[0].written], [['5', '6', '7'], '5+']);
  // It goes on from its last listed one, with none twice.
  assert.deepEqual((await now.call('GET', '/api/timeline/story/marvel-siege10')).body.items.map((i: any) => i.number), ['6', '1', '2', '3', '4', '5', '7']);
  now.close();
});

test('an issue that grew into a story stays in it when you change another part', async () => {
  const own = await startApp(0, true);
  const id = 'marvel-siege';
  await own.call('POST', `/api/timeline/story/${id}/match`, { part: 0 });
  const story = async () => (await own.call('GET', `/api/timeline/story/${id}`)).body;
  const s = await story();
  const change = async (parts: object[]) => assert.equal((await own.call('PUT', `/api/timeline/story/${id}`, { title: s.title, about: s.about, how: s.how, lane: s.lane, after: '', parts })).status, 200);
  await change([{ from: 0, numbers: '1+' }, { series: FERRY, numbers: '1' }]);
  // Years after the story, so only its place in the part holds it there.
  own.fake.state.more[131] = 30;
  await own.call('POST', `/api/series/${METRON + 131}/refresh`);
  await own.call('POST', '/api/reads', { items: [{ ref: METRON + 131030 }] });
  await change([{ from: 0, numbers: (await story()).parts[0].written }, { from: 1, numbers: '1-2' }]);
  const item = (await story()).items.find((i: any) => i.part === 0 && i.number === '30');
  assert.deepEqual([item.issue, Boolean(item.read)], [METRON + 131030, true]);
  own.close();
});

test('no section or story is called optional, and none is to be skipped', () => {
  for (const { entries, sections } of Object.values(TIMELINE)) {
    const said = [...sections.flatMap((s) => [s.title, s.lead]), ...entries.flatMap((e) => [e.title, e.about, e.how ?? ''])];
    for (const words of said) assert.doesNotMatch(words, /\boptional\b|\bskip(s|ped|pable|ping)?\b|not (needed|essential)/i, words);
  }
});

test('Valiant has a timeline of its own, which takes your stories too', async () => {
  const { body: p } = await box.call('GET', '/api/timeline/valiant');
  assert.deepEqual([p.name, p.entries[0].id, p.entries.length], ['Valiant', 'valiant-xo1', TIMELINE.valiant.entries.length]);
  const story = (await box.call('GET', '/api/timeline/story/valiant-harbinger-wars')).body;
  assert.deepEqual([story.publisher, story.before, story.after], ['valiant', ['valiant-harbinger1', 'valiant-bloodshot1'], ['valiant-harbinger2', 'valiant-hardcorps']]);
  const own = await box.call('POST', '/api/timeline/valiant', { title: 'Mine', about: '', lane: 'm', after: 'valiant-xo1', parts: [{ series: FERRY, numbers: '1' }] });
  assert.equal(own.status, 200);
  assert.equal((await box.call('GET', '/api/timeline/valiant')).body.entries[1].id, own.body.id);
  assert.equal((await box.call('DELETE', `/api/timeline/story/${own.body.id}`)).status, 200);
  assert.equal((await box.call('GET', '/api/timeline/image')).status, 404);
  assert.equal((await box.call('GET', '/api/timeline/toString')).status, 404);
});

test('what you decided about a story that was then cut in pieces holds for all of it', { skip: CLOUDFLARE }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'longbox-'));
  const old = await startApp(0, true, data);
  // Nightwing is pointed at a series the fake has, and read up to where the story was cut.
  const { issues } = (await old.call('GET', `/api/series/${HARBOUR}`)).body;
  await old.call('POST', '/api/reads', { items: issues.slice(0, 8).map((i: any) => ({ ref: i.id })) });
  old.close();
  const db = new DatabaseSync(join(data, 'longbox.db'));
  const put = (key: string, value: unknown) => db.prepare('INSERT OR REPLACE INTO timeline_notes (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
  const list = [{ part: 0, number: '546' }];
  put('series:nightwing|2016', { series: HARBOUR, tried: 1 });
  put('reading:dc-nightwing2016-1', { on: true, after: 0 });
  put('passed:marvel-av1', 1);
  put('gone:marvel-loki', 1);
  put('edit:marvel-bnd', { issues: { parts: [{ name: 'Amazing Spider-Man', year: 1999, series: null }], list } });
  put('edit:marvel-bw14', { title: 'Natasha', lane: 'o' });
  put('edit:marvel-jms', { after: 'marvel-bnde' });
  put('reading:marvel-xf6', { on: false, after: 3 });
  put('series:marvel-av2|new avengers|', { series: HARBOUR, tried: 1 });
  db.prepare('INSERT INTO timeline_added (publisher, after, lane, title, main, about, parts) VALUES (?, ?, ?, ?, ?, ?, ?)').run('dc', 'dc-jsa1999-59', 'n', 'Mine', 0, '', JSON.stringify([['Night Ferry', 2012, FERRY, '1', 0]]));
  put('synced', 5);
  db.close();
  (await startApp(0, true, data)).close();
  const after = new DatabaseSync(join(data, 'longbox.db'));
  const note = (key: string) => { const row = after.prepare('SELECT value FROM timeline_notes WHERE key = ?').get(key); return row ? JSON.parse(String(row.value)) : null; };
  assert.equal(note('synced'), 6);
  assert.deepEqual([note('passed:marvel-av1w'), note('gone:marvel-lokit'), note('gone:marvel-bndp')], [1, 1, 1]);
  assert.deepEqual([note('edit:marvel-bw14b'), note('edit:marvel-jms')], [{ lane: 'o' }, { after: 'marvel-bnde2' }]);
  assert.deepEqual([note('reading:marvel-xf6'), note('reading:marvel-xf6b')], [{ on: false, after: 3 }, { on: false, after: 3 }]);
  assert.deepEqual(note('series:marvel-av2i|new avengers|'), { series: HARBOUR, tried: 1 });
  assert.deepEqual([note('reading:dc-nightwing2016-1'), note('reading:dc-nightwing2016-1b')], [null, { on: true, after: 0 }]);
  assert.equal(after.prepare('SELECT after FROM timeline_added').get()!.after, 'dc-jsa1999-76');
  after.close();
});

test('every story that was cut in pieces is in the order, and each piece links to the next', () => {
  for (const ids of [['marvel-av1', 'marvel-av1w'], ['marvel-av2', 'marvel-av2i'], ['marvel-bnd', 'marvel-bndp'], ['marvel-bnde', 'marvel-bnde2'], ['marvel-loki', 'marvel-lokit'], ['marvel-black-panther-1998', 'marvel-black-panther-1998-2'], ['marvel-xf6', 'marvel-xf6b'], ['marvel-bw14', 'marvel-bw14b'], ['dc-jsa1999-59', 'dc-jsa1999-68', 'dc-jsa1999-76'], ['dc-i-vampire-2011', 'dc-i-vampire-2011-2'], ['dc-nightwing2016-1', 'dc-nightwing2016-1b']]) {
    const publisher = ids[0]!.split('-')[0] as 'marvel' | 'dc';
    const short = ids.map((id) => id.slice(publisher.length + 1));
    assert.ok(CHAINS[publisher].some((c) => ` ${c} `.includes(` ${short.join(' ')} `)), ids[0]);
    const at = ids.map((id) => TIMELINE[publisher].entries.findIndex((e) => e.id === id));
    assert.ok(at.every((n, i) => n >= 0 && (!i || n > at[i - 1]!)), ids[0]);
  }
});
