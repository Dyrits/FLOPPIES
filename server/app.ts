import express, { type NextFunction, type Request, type Response } from 'express';
import { createBackup } from './backup.ts';
import { DAY } from './client.ts';
import { createComics } from './comics.ts';
import { createCovers, type Picture } from './covers.ts';
import type { Db, Read } from './db.ts';
import { HttpError } from './errors.ts';
import { createGcd, type GcdOptions } from './gcd.ts';
import { createLog, type Undo } from './log.ts';
import { createMetron, type MetronOptions } from './metron.ts';
import { createOverview } from './overview.ts';
import { createPeople } from './people.ts';
import { createRecommendations } from './recommendations.ts';
import { createRefresh, patient } from './refresh.ts';
import { createRetries } from './retries.ts';
import { createState } from './state.ts';
import { checkStandings, HOLD, type Standing } from './status.ts';
import { createTimeline } from './timeline.ts';
import { isPublisher } from './timelines.ts';
import { ownNumber } from './timeline/order.ts';

export interface AppOptions { db: Db; metron?: MetronOptions; gcd?: GcdOptions;
  /** Milliseconds between two requests made in the background. 0 makes none. */ pace?: number;
  /** Called when `gather` may have something to do. */ wake?: () => void }

const id = (value: unknown) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new HttpError(400, 'That id is not valid.');
  return n;
};
const text = (value: unknown, max = 5000) => (typeof value === 'string' ? value.slice(0, max) : '');
const date = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value) || Number.isNaN(Date.parse(value))) throw new HttpError(400, 'That date is not valid.');
  return value;
};
const items = (body: unknown): Read[] => {
  const list = (body as { items?: unknown })?.items;
  if (!Array.isArray(list) || !list.length || list.length > 5000) throw new HttpError(400, 'Nothing to record.');
  return list.map((r) => ({ ref: String(id(r?.ref)), date: date(r?.date), ...(Number.isSafeInteger(r?.id) && { id: r.id as number }) }));
};
const array = <T,>(value: T[] | undefined) => (Array.isArray(value) ? value : []);
/** Series as they stood, sent back by the browser to be put back. */
const standings = (value: unknown): Standing[] => {
  const list = (Array.isArray(value) ? value : []).map((x: Record<string, unknown>) => ({ id: id(x?.id), hold: (x.hold ?? null) as string | null, inLibrary: x.inLibrary ? 1 : 0, ...(Number.isSafeInteger(x.updatedAt) && { updatedAt: x.updatedAt as number }) }));
  checkStandings(list);
  return list;
};

/** Half of what Metron allows in a minute. */
export const PACE = 6000;

export function createApp({ db: given, metron = {}, gcd = {}, pace = PACE, wake = () => {} }: AppOptions) {
  const state = createState(given);
  const { db } = state;
  // Lists of issues are copied into the database, and nothing here is used after 30 days. Looking for them reads the whole table, so once a day will do.
  if (Number(state.note('swept') ?? 0) < Date.now() - DAY) {
    db.prepare("DELETE FROM cache WHERE at < ? OR (at < ? AND (url LIKE '/issues/?%' OR url LIKE 'metron:%/issue_list/%' OR url LIKE 'metron:/issue/?store%'))").run(Date.now() - 30 * DAY, Date.now() - DAY);
    db.prepare('DELETE FROM retries WHERE until < ?').run(Date.now());
    db.prepare("INSERT OR REPLACE INTO timeline_notes (key, value) VALUES ('swept', ?)").run(String(Date.now()));
  }
  const source = metron.token || (metron.username && metron.password) ? createMetron(db, metron) : null;
  const comics = createComics(state, createGcd(db, gcd), source);
  const retries = createRetries(db);
  const people = createPeople(state, { details: comics.issueDetails, metron: Boolean(source), pace, retries });
  const timeline = createTimeline(state, comics, retries);
  const log = createLog(state, timeline);
  const overview = createOverview(state, people);
  const covers = createCovers(db, comics, retries);
  const refresh = createRefresh(state, { fetch: (key) => comics.getSeries(key, true), metron: Boolean(source), pace, retries });
  const backup = createBackup(state);
  const recommendations = createRecommendations(state, comics, log.shelf);
  const app = express();
  // A whole log is far bigger than anything else that is sent.
  app.use('/api/restore', express.json({ limit: '32mb' }));
  app.use(express.json({ limit: '1mb' }));
  // Anything you mark as read can bring new names, and opening the library is a good time to look for new issues.
  app.use('/api', (req, res, next) => { if (req.method !== 'GET' || ['/stats', '/series', '/new'].includes(req.path)) res.on('finish', wake); next(); });
  const jobs = [patient(people.step), refresh.step];
  /** One turn of the work done in the background. Answers how long until the next, or null when there is none. */
  const gather = async () => {
    const waits: number[] = [];
    for (const job of jobs) { const wait = await job(); if (wait !== null) waits.push(wait); }
    return waits.length ? Math.min(...waits) : null;
  };

  // ---- finding things
  app.get('/api/search/comics', async (req, res) => void res.json(await comics.search(text(req.query.q, 200).trim(), /^[a-z]{2}$/.test(text(req.query.lang)) ? text(req.query.lang) : '')));
  app.get('/api/search/names', (req, res) => void res.json(people.named(text(req.query.q, 200))));
  /** The first issue of each series a search finds, for its cover. Asked for after the results, so they never wait for it. */
  app.get('/api/search/covers', async (req, res) => {
    const found = await comics.firstCovers(text(req.query.q, 200).trim());
    for (const c of found) covers.remember(c.issue, c.image);
    res.json(Object.fromEntries(found.map((c) => [c.series, c.issue])));
  });
  app.get('/api/new', async (req, res) => {
    const week = text(req.query.week);
    if (!/^\d{4}-W\d\d$/.test(week)) throw new HttpError(400, 'Give a week to look at.');
    const mine = new Set([...state.series().values()].filter((s) => s.mine).map((s) => s.id));
    const issues = await comics.released(week, (series) => mine.has(series));
    const stored = db.prepare('SELECT 1 FROM issues WHERE id = ?');
    for (const i of issues) {
      if (i.image) covers.remember(i.id, i.image);
      if (mine.has(i.seriesId) && !stored.get(i.id)) refresh.ask(i.seriesId);
    }
    res.json(issues.map(({ image, ...i }) => ({ ...i, hasCover: Boolean(image), mine: mine.has(i.seriesId) }))
      .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name)));
  });

  // ---- comics
  app.get('/api/series', (_req, res) => void res.json(log.shelf()));
  app.get('/api/series/:id', async (req, res) => {
    const key = id(req.params.id);
    await refresh.catchUp(key);
    res.json(await comics.getSeries(key));
  });
  app.post('/api/series/:id/refresh', async (req, res) => void res.json(await comics.getSeries(id(req.params.id), true)));
  app.patch('/api/series/:id', (req, res) => {
    const key = id(req.params.id);
    const b = req.body ?? {};
    if ('hold' in b && !HOLD.includes(b.hold)) throw new HttpError(400, 'That status is not valid.');
    log.decide(key, b);
    res.json({ ok: true });
  });
  app.get('/api/issues/:id', async (req, res) => {
    const key = id(req.params.id);
    const details = await comics.issueDetails(key);
    people.record(key, details);
    res.json(details);
  });
  app.patch('/api/issues/:id', (req, res) => {
    const key = id(req.params.id);
    if (typeof req.body?.skipped !== 'boolean') throw new HttpError(400, 'Say whether to skip it.');
    log.skip(key, req.body.skipped);
    res.json({ ok: true });
  });

  // ---- reading
  app.post('/api/reads', (req, res) => void res.json(log.add(items(req.body))));
  app.post('/api/reads/remove', (req, res) => void res.json(log.remove(items(req.body))));
  app.post('/api/reads/undo', (req, res) => {
    const u = (req.body ?? {}) as Partial<Undo>;
    const add = array(u.add).length ? items({ items: u.add }) : [];
    const series = standings(u.series);
    log.undo({ drop: array(u.drop).map(id), add, series, skipped: array(u.skipped).map(id) });
    res.json({ ok: true });
  });

  // ---- the timeline
  const publisher = (value: unknown) => {
    if (!isPublisher(value)) throw new HttpError(404, 'There is no timeline for that.');
    return value;
  };
  const story = (req: Request) => text(req.params.id, 40);
  const part = (value: unknown) => {
    if (!Number.isSafeInteger(value) || (value as number) < 0) throw new HttpError(400, 'Say which series.');
    return value as number;
  };
  const wanted = (b: Record<string, unknown> = {}) => ({
    title: text(b.title, 160).trim(), about: text(b.about, 2000).trim(), how: text(b.how ?? '', 2000).trim(), lane: text(b.lane, 8), main: true, after: text(b.after, 40),
    parts: (Array.isArray(b.parts) ? b.parts : []).map((p) => ({ from: p?.from === undefined || p.from === null ? null : part(p.from), series: p?.series ? id(p.series) : 0, numbers: text(p?.numbers, 2000) })),
  });
  app.get('/api/timeline/story/:id', (req, res) => void res.json(timeline.story(story(req))));
  app.patch('/api/timeline/story/:id', (req, res) => {
    if (typeof req.body?.passed === 'boolean') timeline.pass(story(req), req.body.passed);
    else if (typeof req.body?.removed === 'boolean') timeline.hide(story(req), req.body.removed);
    else if (req.body?.library === true) return void res.json(timeline.collect(story(req)));
    else if (typeof req.body?.reading === 'boolean') return void res.json(timeline.startOrPause(story(req), req.body.reading));
    else if (req.body?.series && ['reading', 'paused', 'dropped'].includes(req.body.hold)) return void res.json(timeline.status(story(req), id(req.body.series), req.body.hold));
    else throw new HttpError(400, 'Nothing to change.');
    res.json({ ok: true });
  });
  /** Looks up the series behind one part of a story. One at a time, so progress shows. */
  app.post('/api/timeline/story/:id/match', async (req, res) => void res.json(await timeline.match(story(req), part(req.body?.part), req.body?.again === true)));
  app.put('/api/timeline/story/:id/series', async (req, res) => {
    await timeline.correct(story(req), part(req.body?.part), req.body?.series === null ? null : id(req.body?.series));
    res.json({ ok: true });
  });
  app.put('/api/timeline/story/:id', async (req, res) => {
    const key = story(req);
    const own = ownNumber(key);
    res.json({ id: await (own ? timeline.save(timeline.publisherOf(key), wanted(req.body), id(own)) : timeline.change(timeline.publisherOf(key), key, wanted(req.body))) });
  });
  app.delete('/api/timeline/story/:id', (req, res) => void res.json(story(req).startsWith('own-') ? timeline.remove(story(req)) : timeline.reset(story(req))));
  app.post('/api/timeline/restore', (req, res) => {
    const { row, followers, status } = req.body ?? {};
    if (status) {
      const series = standings(status.series);
      timeline.putBack({ id: text(status.id, 40), wish: status.wish ?? null, passed: Boolean(status.passed), series });
      return void res.json({ ok: true });
    }
    if (!row) timeline.redo(text(req.body?.id, 40));
    else timeline.restore({ row: { ...row, id: id(row?.id), publisher: publisher(row?.publisher) }, followers: (Array.isArray(followers) ? followers : []).map(id) });
    res.json({ ok: true });
  });
  app.get('/api/timeline/:publisher', (req, res) => void res.json(timeline.page(publisher(req.params.publisher))));
  app.post('/api/timeline/:publisher', async (req, res) => void res.json({ id: await timeline.save(publisher(req.params.publisher), wanted(req.body)) }));

  // ---- recommendations
  app.get('/api/recommendations/series', async (req, res) => void res.json(await recommendations.series(text(req.query.id, 200))));
  app.get('/api/recommendations', (_req, res) => void res.json({ removed: recommendations.removed(), ...recommendations.standing() }));
  app.patch('/api/recommendations', (req, res) => {
    recommendations.remove(req.body?.id, req.body?.removed);
    res.json({ ok: true });
  });

  // ---- looking back
  app.get('/api/stats', (_req, res) => void res.json(overview.stats()));
  app.get('/api/export', (_req, res) => void res.attachment('floppies.json').json(backup.save(timeline.exported())));
  app.post('/api/restore', (req, res) => void res.json(backup.restore(req.body)));

  // ---- covers
  const send = (res: Response, { type, body }: Picture) => void res.set({ 'Content-Type': type, 'Cache-Control': 'private, max-age=2592000, immutable' }).send(Buffer.from(body));
  app.get('/covers/issue/:id', async (req, res) => send(res, await covers.ofIssue(id(req.params.id))));
  app.get('/covers/recommendation', async (req, res) => send(res, await covers.ofRecommendation(text(req.query.id, 200))));
  app.use(['/api', '/covers'], (_req, _res) => {
    throw new HttpError(404, 'Not found');
  });
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = error instanceof HttpError ? error.status : ((error as { status?: number })?.status ?? 500);
    if (status >= 500 && !(error instanceof HttpError)) console.error(error);
    res.status(status).json({ error: error instanceof HttpError ? error.message : 'Something went wrong in Floppies.' });
  });
  return Object.assign(app, { db, gather });
}
