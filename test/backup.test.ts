import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startApp } from './fake.ts';
import { seriesStatus } from '../web/src/api.ts';

type App = Awaited<ReturnType<typeof startApp>>;
const get = async (box: App, path: string) => (await box.call('GET', path)).body;

test('an export brings everything back, and twice adds nothing', async () => {
  const [old, fresh] = [await startApp(0, true), await startApp(0, true)];
  try {
    const M = 1_000_000_000;
    const lights = (await get(old, `/api/series/${M + 101}`)).issues;
    const ferry = (await get(old, `/api/series/${M + 102}`)).issues;
    await old.call('POST', '/api/reads', { items: [lights[0], lights[1], lights[1], ferry[0]].map((i: any) => ({ ref: i.id })) });
    await old.call('PATCH', `/api/issues/${lights[2].id}`, { skipped: true });
    await old.call('PATCH', `/api/series/${M + 102}`, { inLibrary: false });
    const story = (title: string, after: string) => old.call('POST', '/api/timeline/marvel', { title, about: '', lane: 'm', after, parts: [{ series: M + 101, numbers: '1-3' }] });
    const first = (await story('One', '')).body.id;
    await story('Two', first);
    await old.call('PATCH', `/api/timeline/story/${first}`, { passed: true });
    await old.call('PATCH', '/api/recommendations', { id: 'image-comics/saga', removed: true });

    const file = await get(old, '/api/export');
    assert.deepEqual(file.series.map((s: any) => [s.id - M, s.inLibrary]).sort(), [[101, 1], [102, 0]], 'a removed series that was read is in it');
    const restored = (await fresh.call('POST', '/api/restore', file)).body;
    assert.deepEqual(restored, { series: 1, reads: 4, skips: 1, stories: 2 });
    assert.deepEqual(await get(fresh, '/api/recommendations'), { removed: ['image-comics/saga'], read: [], dropped: [] });

    for (const path of ['/api/series', '/api/stats', '/api/timeline/marvel']) {
      const [a, b] = [await get(old, path), await get(fresh, path)];
      if (path === '/api/stats') assert.deepEqual([b.issues, b.series], [a.issues, a.series]);
      else if (path === '/api/series') assert.deepEqual(b.map((s: any) => [s.id, s.done, s.total, s.skipped, s.nextNumber]), a.map((s: any) => [s.id, s.done, s.total, s.skipped, s.nextNumber]));
      else assert.deepEqual(b.entries.filter((e: any) => e.id.startsWith('own-')), a.entries.filter((e: any) => e.id.startsWith('own-')));
    }
    assert.deepEqual((await get(fresh, `/api/series/${M + 102}`)).issues.map((i: any) => i.reads), (await get(old, `/api/series/${M + 102}`)).issues.map((i: any) => i.reads));
    assert.deepEqual((await get(fresh, '/api/export')).reads, file.reads);
    assert.deepEqual((await fresh.call('POST', '/api/restore', file)).body, { series: 0, reads: 0, skips: 0, stories: 0 });
  } finally { old.close(); fresh.close(); }
});

test('your own stories move to a free number when theirs is taken', async () => {
  const [old, other] = [await startApp(0, true), await startApp(0, true)];
  try {
    const add = async (box: App, title: string, after: string) => {
      await box.call('GET', '/api/series/1000000101');
      return (await box.call('POST', '/api/timeline/marvel', { title, about: '', lane: 'm', after, parts: [{ series: 1_000_000_101, numbers: '1' }] })).body.id as string;
    };
    await add(old, 'Three', await add(old, 'Two', ''));
    await add(other, 'Mine', '');
    await other.call('POST', '/api/restore', await get(old, '/api/export'));
    const { added } = (await get(other, '/api/export')).timeline;
    const by = Object.fromEntries(added.map((r: any) => [r.title, r]));
    assert.equal(added.length, 3);
    assert.equal(by.Three.after, `own-${by.Two.id}`);
  } finally { old.close(); other.close(); }
});

test('an export from before still restores, and another file is refused without changing anything', async () => {
  const box = await startApp();
  try {
    const file = {
      series: [{ id: 2, name: 'Night Ferry', year: 2012, publisher: 'Quay Press', hold: 'paused' }],
      issues: [1, 2].map((n) => ({ id: 2000 + n, seriesId: 2, number: String(n), title: '', coverDate: null, storeDate: null, skipped: 0, hasCover: 0, reads: 0, series: 'Night Ferry', year: 2012 })),
      reads: [{ kind: 'issue', ref: '2001', date: '2024-03-01' }],
      timeline: { added: [], notes: [] },
    };
    for (const wrong of [{}, { ...file, series: 'no' }, { ...file, reads: [...file.reads, { kind: 'film', ref: '1' }] }]) {
      const answer = await box.call('POST', '/api/restore', wrong);
      assert.deepEqual([answer.status, answer.body.error], [400, 'That is not a Floppies export.']);
    }
    assert.deepEqual(await get(box, '/api/series'), []);
    await box.call('POST', '/api/restore', file);
    assert.deepEqual((await get(box, '/api/series')).map((s: any) => [s.name, s.hold, s.done, s.total, s.nextNumber]), [['Night Ferry', 'paused', 1, 2, '2']]);
  } finally { box.close(); }
});

test('a series an export says you paused, with nothing read, is to read', async () => {
  const box = await startApp();
  try {
    await box.call('POST', '/api/restore', {
      series: [{ id: 2, name: 'Night Ferry', year: 2012, publisher: 'Quay Press', hold: 'paused' }],
      issues: [{ id: 2001, seriesId: 2, number: '1', title: '', coverDate: null, storeDate: null, skipped: 0 }],
      reads: [],
      timeline: { added: [], notes: [] },
    });
    assert.deepEqual((await get(box, '/api/series')).map(seriesStatus), ['want']);
  } finally { box.close(); }
});
