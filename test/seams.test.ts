import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackup } from '../server/backup.ts';
import type { TimelinePage, TimelineStory } from '../server/contract.ts';
import { sweep } from '../server/db.ts';
import { createLog } from '../server/log.ts';
import { createRetries } from '../server/retries.ts';
import { createState } from '../server/state.ts';
import { seriesStatus } from '../server/status.ts';
import { createOrder } from '../server/timeline/order.ts';
import { createTimeline } from '../server/timeline.ts';
import { finder, matchesCreator } from '../web/src/find.ts';
import { readSpot, restoreSpot, saveSpot, type SpotAdapter, toggleRow } from '../web/src/rows.ts';
import { computeTimelineView, revealStory, storyParam, toggleSection } from '../web/src/timeline/view.ts';
import { memoryDb } from './fake.ts';

test('state owns typed JSON notes, moved-series lookup, list invalidation, and retries coherence', () => {
  const state = createState(memoryDb());
  state.db.prepare("INSERT INTO series (id, name, in_library, synced_at, updated_at) VALUES (1, 'Saga', 1, 100, 100)").run();
  state.db.prepare("INSERT INTO issues (id, series_id, number, sort) VALUES (10, 1, '1', 0), (11, 1, '2', 1)").run();

  // Typed JSON notes
  state.setNote('custom:a', { x: 1 });
  assert.deepEqual(state.note<{ x: number }>('custom:a'), { x: 1 });
  assert.deepEqual([...state.noted<{ x: number }>('custom')], [['a', { x: 1 }]]);
  state.setNote('custom:a', null);
  assert.equal(state.note('custom:a'), null);

  // moved() only redirects when target series is stored
  state.setNote('moved:1', 999);
  assert.equal(state.moved(1), 1);
  state.db.prepare("INSERT INTO series (id, name, in_library, synced_at, updated_at) VALUES (999, 'Saga', 1, 100, 100)").run();
  assert.equal(state.moved(1), 999);

  // list() auto-invalidates on issue inserts and deletes without manual forget()
  assert.deepEqual(state.list(1).map((i) => i.id), [10, 11]);
  state.db.prepare("INSERT INTO issues (id, series_id, number, sort) VALUES (12, 1, '3', 2)").run();
  assert.deepEqual(state.list(1).map((i) => i.id), [10, 11, 12]);
  state.db.prepare('DELETE FROM issues WHERE id = 11').run();
  assert.deepEqual(state.list(1).map((i) => i.id), [10, 12]);

  // retries follows writes and sweep()
  const retries = createRetries(state);
  retries.hold('test:expired', -10_000);
  retries.hold('test:active', 60_000);
  assert.ok(retries.at('test:expired') < Date.now());
  assert.ok(retries.at('test:active') > Date.now());
  sweep(state.db, state.note<number>('swept'));
  assert.equal(retries.at('test:expired'), 0);
  assert.ok(retries.at('test:active') > Date.now());
});

test('order.namedByStories gathers issue numbers from edits, reset edits, corrections, and own entries', () => {
  const state = createState(memoryDb());
  state.setNote('edit:marvel-usm1', { issues: { parts: [{ name: 'Ultimate Spider-Man', year: 2000, series: 42 }], list: [{ part: 0, number: '1' }, { part: 0, number: '2' }], open: false } });
  state.setNote('was:marvel-usm1b', { issues: { parts: [{ name: 'Ultimate Spider-Man', year: 2000, series: 42 }], list: [{ part: 0, number: '8' }], open: false } });
  state.db.prepare("INSERT INTO timeline_added (publisher, after, lane, title, main, about, parts) VALUES ('marvel', '', 'm', 'Own', 1, '', ?)").run(JSON.stringify([['Ultimate Spider-Man', 2000, 42, '10 11', 0]]));
  const order = createOrder(state);
  assert.deepEqual([...order.namedByStories(42)].sort(), ['1', '10', '11', '2', '8']);
});

test('seriesStatus treats paused with zero reads as To read, and backup restore normalizes it in SQLite', () => {
  assert.equal(seriesStatus({ hold: 'paused', done: 0, total: 10, skipped: 0 }), 'want');
  assert.equal(seriesStatus({ hold: 'paused', done: 2, total: 10, skipped: 0 }), 'paused');
  assert.equal(seriesStatus({ hold: 'wrapped', done: 0, total: 10, skipped: 0 }), 'read');
  assert.equal(seriesStatus({ hold: 'dropped', done: 0, total: 10, skipped: 0 }), 'dropped');
  assert.equal(seriesStatus({ hold: 'reading', done: 0, total: 10, skipped: 0 }), 'reading');
  assert.equal(seriesStatus({ hold: null, done: 0, total: 10, skipped: 0 }), 'want');
  assert.equal(seriesStatus({ hold: null, done: 5, total: 10, skipped: 0 }), 'reading');
  assert.equal(seriesStatus({ hold: null, done: 8, total: 10, skipped: 2 }), 'read');

  const state = createState(memoryDb());
  const retries = createRetries(state);
  const timeline = createTimeline(state, {} as Parameters<typeof createTimeline>[1], retries);
  const backup = createBackup(state, timeline);
  backup.restore({
    series: [
      { id: 1, name: 'Unread Paused', year: 2020, hold: 'paused' },
      { id: 2, name: 'Read Paused', year: 2020, hold: 'paused' },
    ],
    issues: [
      { id: 101, seriesId: 1, number: '1' },
      { id: 201, seriesId: 2, number: '1' },
      { id: 202, seriesId: 2, number: '2' },
    ],
    reads: [{ kind: 'issue', ref: '201', date: null }],
    timeline: { added: [], notes: [] },
  });
  assert.equal(state.series().get(1)!.hold, null, 'paused with 0 reads normalized to null (To read)');
  assert.equal(state.series().get(2)!.hold, 'paused', 'paused with reads stays paused');

  // Corrupt JSON on an already-present non-timeline note still fails with 400 and rolls back
  state.setNote('unrecommended:image-comics/saga', 1);
  assert.throws(() => backup.restore({
    series: [{ id: 3, name: 'Should Rollback', year: 2020 }],
    issues: [],
    reads: [],
    timeline: { added: [], notes: [{ key: 'unrecommended:image-comics/saga', value: '{bad json' }] },
  }), { status: 400 });
  assert.equal(state.series().has(3), false);

  // log.decide rejects invalid hold including explicit undefined
  const log = createLog(state, timeline);
  assert.throws(() => log.decide(1, { hold: undefined }), { status: 400 });
});

test('rows return-spot saves, restores, cancels cleanly, and preserves sibling history state', () => {
  let historyState: Record<string, unknown> | undefined = { other: 'kept' };
  let scrolledBy = 0;
  let railScroll = 0;
  let scheduled: (() => void) | null = null;
  let cancelled = false;
  const adapter: SpotAdapter = {
    readState: () => historyState,
    replaceState: (next) => { historyState = next; },
    find: (anchor) => (anchor === 'image-comics/saga' ? { top: 420, setAlong: (x) => { railScroll = x; } } : null),
    scrollBy: (dy) => { scrolledBy += dy; },
    schedule(work) { scheduled = work; return () => { cancelled = true; scheduled = null; }; },
  };

  const open = new Set<string>();
  toggleRow(open, 'image-comics', true);
  toggleRow(open, 'vertigo', true);
  toggleRow(open, 'vertigo', false);
  saveSpot(adapter, 'spot', { anchor: 'image-comics/saga', top: 120, along: 250, open: [...open], extra: { text: 'sa', show: 'left' } });
  assert.equal(historyState?.other, 'kept');

  const loaded = readSpot<{ text: string; show: string }>(adapter, 'spot');
  assert.deepEqual(loaded, { anchor: 'image-comics/saga', top: 120, along: 250, open: ['image-comics'], extra: { text: 'sa', show: 'left' } });

  let runs = 0;
  const cancel = restoreSpot(adapter, loaded!, () => { runs++; });
  scheduled!();
  assert.equal(runs, 1);
  assert.equal(railScroll, 250);
  assert.equal(scrolledBy, 300);

  const cancel2 = restoreSpot(adapter, loaded!, () => { runs++; });
  cancel2();
  assert.equal(cancelled, true);
  assert.equal(scheduled, null);
  assert.equal(runs, 1, 'cancelled frame does not fire onRun so StrictMode remount can reschedule');
  cancel();
});

test('timeline view state handles auto-widening, pinning open stories, section folding, revealStory, and creator matching', () => {
  const mk = (id: string, section: number, overrides: Partial<TimelineStory> = {}): TimelineStory => ({
    id, section, lane: 'm', also: [], title: id, by: '', about: '', how: '', year: 2013, issues: [], total: 4, read: 0, finished: false, passed: false, out: true, sale: null, ...overrides,
  });
  const entries = [
    mk('s1', 0, { title: 'Avengers', by: 'Jonathan Hickman', about: 'Thanos arrives', issues: ['Avengers (2013) by Jonathan Hickman #1–6 (2013)'] }),
    mk('s2', 1, { title: 'Thanos Wins', lane: 'u', finished: true, issues: ['Thanos (2016) by Donny Cates #13–18 (2017–18)'] }),
    mk('s3', 1, { title: 'Passed Story', passed: true }),
  ];
  const page = {
    name: 'Marvel', lanes: [{ key: 'm', name: 'Earth-616', color: '#000', x: 0 }, { key: 'u', name: 'Cosmic', color: '#111', x: 1 }],
    map: { h: 1, end: 1, Y: {}, uni: [], cross: [], years: [] },
    sections: [{ title: 'Era 1', lead: '', lanes: ['m'] }, { title: 'Era 2', lead: '', lanes: ['m', 'u'] }],
    sources: [], gone: [], reading: [], direct: null, then: [], entries,
  } as TimelinePage;

  // Creator matching reuses line()
  assert.equal(matchesCreator(entries[0]!, 'hickman'), true);
  assert.equal(matchesCreator(entries[1]!, 'Donny Cates'), true);
  assert.equal(matchesCreator(entries[1]!, 'Bendis'), false);

  // Open story stays pinned under 'left' even though it is finished
  const base = { find: { text: '', lane: null }, only: 'left' as const, wide: false, open: null, shut: new Set<number>(), story: 's2' };
  const pinned = computeTimelineView(page, base, null);
  assert.deepEqual(pinned.shown.map((e) => e.id), ['s1', 's2']);
  assert.equal(pinned.isSectionOpen(0), true);
  assert.equal(pinned.isSectionOpen(1), false);

  // Search "thanos": s2 is sure (2), s1 is maybe (1); narrow shows s2 only, wide shows both
  const fits = finder(entries, page)('thanos');
  const narrow = computeTimelineView(page, { ...base, find: { text: 'thanos', lane: null }, only: 'all' }, fits);
  assert.deepEqual([narrow.sure, narrow.maybe, narrow.found.map((e) => e.id)], [1, 1, ['s2']]);
  const widened = computeTimelineView(page, { ...base, find: { text: 'thanos', lane: null }, only: 'all', wide: true }, fits);
  assert.deepEqual(widened.found.map((e) => e.id), ['s1', 's2']);

  // revealStory clears blocking filter and resets 'only' and all shut sections so a passed story becomes visible
  const revealed = revealStory(page, { ...base, find: { text: 'thanos', lane: null }, only: 'left', shut: new Set([0, 1]) }, fits, 's3');
  assert.ok(revealed);
  assert.equal(revealed.clearFind, true);
  assert.equal(revealed.resetOnly, true);
  assert.equal(revealed.shut.size, 0);
  assert.equal(revealed.open.has(1), true);
  assert.equal(revealed.story, 's3');

  // toggleSection respects flat vs normal mode
  const toggledFlat = toggleSection(narrow, new Set(), 1);
  assert.deepEqual([...toggledFlat.shut!], [1]);
  const toggledNormal = toggleSection(pinned, new Set(), 1);
  assert.deepEqual([...toggledNormal.open!].sort(), [0, 1]);

  // storyParam parses ?story=
  assert.equal(storyParam('story=marvel-siege10'), 'marvel-siege10');
  assert.equal(storyParam(''), null);
});
