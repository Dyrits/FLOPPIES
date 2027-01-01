import type { createComics } from './comics.ts';
import type { Retries } from './retries.ts';
import type { State } from './state.ts';
import { createEditor } from './timeline/editor.ts';
import { createLookup } from './timeline/lookup.ts';
import { createMatcher } from './timeline/match.ts';
import { migrate } from './timeline/migrate.ts';
import { createNotes } from './timeline/notes.ts';
import { createOrder } from './timeline/order.ts';
import { createViews } from './timeline/views.ts';
import { createWishes } from './timeline/wishes.ts';

export type { Publisher, TimelineData, TimelineEntry } from './timeline/types.ts';

/** The reading order of each publisher's stories. It holds issues, never editions, and what you have read of it follows from your log. */
export function createTimeline(state: State, comics: ReturnType<typeof createComics>, retries: Retries) {
  const { db } = state;
  const notes = createNotes(state);
  const order = createOrder(state, notes);
  const matcher = createMatcher(state, order, notes);
  const wishes = createWishes(state, order, matcher, notes);
  const { page, story } = createViews(order, matcher, notes);
  const { match, correct } = createLookup(comics, order, matcher, notes, wishes, retries);
  const editor = createEditor(state, comics, order, matcher, notes);
  migrate(state, order, matcher, notes, wishes);
  const { lastRead, startOrPause, status, collect, followSeries, advance, putBack } = wishes;

  return {
    page, story, match, correct, ...editor, publisherOf: order.publisherOf,
    pass: (id: string, on: boolean) => { order.entry(id); notes.setNote(`passed:${id}`, on ? 1 : null); },
    lastRead, startOrPause, status, collect, followSeries, advance, putBack,
    exported: () => ({ added: db.prepare('SELECT * FROM timeline_added').all(), notes: db.prepare('SELECT * FROM timeline_notes').all() }),
  };
}
