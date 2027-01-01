import express, { type NextFunction, type Request, type Response } from 'express';
import { createBackup } from './backup.ts';
import { createComics } from './comics.ts';
import { MINUTE } from './client.ts';
import type { SearchCovers, Synopsis } from './contract.ts';
import { createCovers, type Picture } from './covers.ts';
import { type Db, type Read, sweep } from './db.ts';
import { HttpError, positiveId as id, shortText as text } from './errors.ts';
import { createGcd, type GcdOptions } from './gcd.ts';
import { createLog, type Undo } from './log.ts';
import { createMetron, type MetronOptions } from './metron.ts';
import { createOverview } from './overview.ts';
import { createPeople } from './people.ts';
import { createRecommendations } from './recommendations.ts';
import { createRefresh, patient } from './refresh.ts';
import { createRetries } from './retries.ts';
import { createState } from './state.ts';
import { parseStandings } from './status.ts';
import { createOrder, createTimeline } from './timeline.ts';
import { isPublisher } from './timelines.ts';

export interface AppOptions { db: Db; metron?: MetronOptions; gcd?: GcdOptions;
  /** Milliseconds between two requests made in the background. 0 makes none. */ pace?: number;
  /** Called when `gather` may have something to do. */ wake?: () => void }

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

/** Half of what Metron allows in a minute. */
export const PACE = 6000;

export function createApp({ db: given, metron = {}, gcd = {}, pace = PACE, wake = () => {} }: AppOptions) {
  const state = createState(given);
  const { db } = state;
  sweep(db, state.note<number>('swept'));
  const source = metron.token || (metron.username && metron.password) ? createMetron(db, metron) : null;
  const order = createOrder(state);
  const comics = createComics(state, createGcd(db, gcd), source, order.namedByStories);
  const retries = createRetries(state);
  const people = createPeople(state, { details: comics.issueDetails, metron: Boolean(source), pace, retries });
  const timeline = createTimeline(state, comics, retries, order);
  const log = createLog(state, timeline);
  const overview = createOverview(state, people);
  const covers = createCovers(db, comics, retries);
  const refresh = createRefresh(state, { fetch: (key) => comics.getSeries(key, true), metron: Boolean(source), pace, retries });
  const backup = createBackup(state, timeline);
  const recommendations = createRecommendations(state, comics);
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
    const body: SearchCovers = Object.fromEntries(found.map((c) => [c.series, c.issue]));
    res.json(body);
  });
  app.get('/api/new', async (req, res) => void res.json(await comics.newThisWeek(text(req.query.week), { onCover: covers.remember, onMissing: refresh.ask })));

  // ---- comics
  app.get('/api/series', (_req, res) => void res.json(log.shelf()));
  app.get('/api/series/:id', async (req, res) => {
    const key = id(req.params.id);
    await refresh.catchUp(key);
    res.json(await comics.getSeries(key));
  });
  /** Many series come without a description. Asked for after the page, so it never waits for it. */
  app.get('/api/series/:id/synopsis', async (req, res) => {
    const key = id(req.params.id);
    const first = state.list(key)[0];
    const held = `synopsis:${key}`;
    let body: Synopsis = null;
    if (first && retries.at(held) <= Date.now()) {
      try {
        const { synopsis } = await comics.issueDetails(first.id);
        if (synopsis) body = { number: first.number, text: synopsis };
      } catch (error) {
        if (!(error instanceof HttpError)) console.error(error);
        retries.hold(held, 60 * MINUTE);
      }
    }
    res.json(body);
  });
  app.post('/api/series/:id/refresh', async (req, res) => void res.json(await comics.getSeries(id(req.params.id), true)));
  app.patch('/api/series/:id', (req, res) => {
    log.decide(id(req.params.id), req.body ?? {});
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
    const series = parseStandings(u.series);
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
  app.patch('/api/timeline/story/:id', (req, res) => void res.json(timeline.patch(story(req), req.body ?? {})));
  /** Looks up the series behind one part of a story. One at a time, so progress shows. */
  app.post('/api/timeline/story/:id/match', async (req, res) => void res.json(await timeline.match(story(req), part(req.body?.part), req.body?.again === true)));
  app.put('/api/timeline/story/:id/series', async (req, res) => {
    await timeline.correct(story(req), part(req.body?.part), req.body?.series === null ? null : id(req.body?.series));
    res.json({ ok: true });
  });
  app.put('/api/timeline/story/:id', async (req, res) => void res.json({ id: await timeline.update(story(req), wanted(req.body)) }));
  app.delete('/api/timeline/story/:id', (req, res) => void res.json(timeline.remove(story(req))));
  app.post('/api/timeline/restore', (req, res) => {
    timeline.undo(req.body ?? {});
    res.json({ ok: true });
  });
  app.get('/api/timeline/:publisher', (req, res) => void res.json(timeline.page(publisher(req.params.publisher))));
  app.post('/api/timeline/:publisher', async (req, res) => void res.json({ id: await timeline.create(publisher(req.params.publisher), wanted(req.body)) }));

  // ---- recommendations
  app.get('/api/recommendations/series', async (req, res) => void res.json(await recommendations.series(text(req.query.id, 200))));
  app.get('/api/recommendations', (_req, res) => void res.json(recommendations.overview()));
  app.patch('/api/recommendations', (req, res) => {
    recommendations.remove(req.body?.id, req.body?.removed);
    res.json({ ok: true });
  });

  // ---- looking back
  app.get('/api/stats', (_req, res) => void res.json(overview.stats()));
  app.get('/api/export', (_req, res) => void res.attachment('floppies.json').json(backup.save()));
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
