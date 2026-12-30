import express, { type NextFunction, type Request, type Response } from 'express';
import { DAY } from './client.ts';
import { createComics, ISSUE_COLUMNS } from './comics.ts';
import { createCovers, type Picture } from './covers.ts';
import type { Db, Read } from './db.ts';
import { HttpError } from './errors.ts';
import { createGcd, type GcdOptions } from './gcd.ts';
import { createMetron, type MetronOptions } from './metron.ts';
import { createPeople } from './people.ts';
import { createTimeline } from './timeline.ts';

export interface AppOptions { db: Db; metron?: MetronOptions; gcd?: GcdOptions;
  /** Milliseconds between two requests made in the background. 0 makes none. */ pace?: number;
  /** Called when `gather` may have something to do. */ wake?: () => void }

// What you decided about a series. Without a decision (null), its status follows from the issues read.
const HOLD = [null, 'reading', 'paused', 'wrapped', 'dropped'];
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

/** Half of what Metron allows in a minute. */
export const PACE = 6000;

export function createApp({ db, metron = {}, gcd = {}, pace = PACE, wake = () => {} }: AppOptions) {
  // Lists of issues are copied into the database, and nothing here is used after 30 days.
  db.prepare("DELETE FROM cache WHERE at < ? OR (at < ? AND (url LIKE '/issues/?%' OR url LIKE 'metron:%/issue_list/%' OR url LIKE 'metron:/issue/?store%'))").run(Date.now() - 30 * DAY, Date.now() - DAY);
  const source = metron.token || (metron.username && metron.password) ? createMetron(db, metron) : null;
  const comics = createComics(db, createGcd(db, gcd), source);
  const people = createPeople(db, { details: comics.issueDetails, metron: Boolean(source), pace });
  const timeline = createTimeline(db, comics);
  const cover = createCovers(db);
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  // Anything you mark as read can bring new names.
  app.use('/api', (req, res, next) => { if (req.method !== 'GET' || req.path === '/stats') res.on('finish', wake); next(); });
  app.locals.gather = people.step;

  // ---- finding things
  app.get('/api/search/comics', async (req, res) => void res.json(await comics.search(text(req.query.q, 200).trim(), /^[a-z]{2}$/.test(text(req.query.lang)) ? text(req.query.lang) : '')));
  /** The first issue of each series a search finds, for its cover. Asked for after the results, so they never wait for it. */
  app.get('/api/search/covers', async (req, res) => {
    const found = await comics.firstCovers(text(req.query.q, 200).trim());
    for (const c of found) weekly.set(c.issue, c.image);
    res.json(Object.fromEntries(found.map((c) => [c.series, c.issue])));
  });
  app.get('/api/new', async (req, res) => {
    const week = text(req.query.week);
    if (!/^\d{4}-W\d\d$/.test(week)) throw new HttpError(400, 'Give a week to look at.');
    const mine = new Set((db.prepare('SELECT id FROM series WHERE in_library = 1').all() as { id: number }[]).map((r) => r.id));
    const issues = await comics.released(week, (series) => mine.has(series));
    for (const i of issues) if (i.image) weekly.set(i.id, i.image);
    res.json(issues.map(({ image, ...i }) => ({ ...i, hasCover: Boolean(image), mine: mine.has(i.seriesId) }))
      .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name)));
  });

  // ---- comics
  app.get('/api/series', (_req, res) => {
    const series = db.prepare('SELECT id, name, year, year_end AS yearEnd, publisher, hold, updated_at AS updatedAt FROM series WHERE in_library = 1 ORDER BY updated_at DESC').all();
    interface Line { series: number; id: number; number: string; skipped: number; cover: number; read: number }
    const issues = db.prepare(`SELECT i.series_id AS series, i.id, i.number, i.skipped, i.image IS NOT NULL AS cover, EXISTS (SELECT 1 FROM reads r WHERE r.kind = 'issue' AND r.ref = CAST(i.id AS TEXT)) AS read
      FROM series s JOIN issues i ON i.series_id = s.id WHERE s.in_library = 1 ORDER BY i.series_id, i.sort`).all() as unknown as Line[];
    const inside = Map.groupBy(issues, (i) => i.series);
    res.json(series.map((s) => {
      const list = inside.get(Number(s.id)) ?? [];
      const waiting = (i: Line) => !i.read && !i.skipped;
      // Next is the first one waiting after the last one read, or else a gap left behind.
      const next = list.slice(list.findLastIndex((i) => i.read) + 1).find(waiting) ?? list.find(waiting);
      return {
        ...s, total: list.length, done: list.filter((i) => i.read).length, skipped: list.filter((i) => i.skipped && !i.read).length,
        coverId: (list.find((i) => i.cover) ?? list[0])?.id ?? null, nextId: next?.id ?? null, nextNumber: next?.number ?? null,
      };
    }));
  });
  app.get('/api/series/:id', async (req, res) => void res.json(await comics.getSeries(id(req.params.id))));
  app.post('/api/series/:id/refresh', async (req, res) => void res.json(await comics.getSeries(id(req.params.id), true)));
  app.patch('/api/series/:id', (req, res) => {
    const key = id(req.params.id);
    const b = req.body ?? {};
    if ('hold' in b && !HOLD.includes(b.hold)) throw new HttpError(400, 'That status is not valid.');
    const set = (column: string, value: string | number | null) => db.prepare(`UPDATE series SET ${column} = ?, updated_at = ? WHERE id = ?`).run(value, Date.now(), key);
    if ('inLibrary' in b) set('in_library', b.inLibrary ? 1 : 0);
    // Pausing what was never begun leaves it to read.
    const begun = () => db.prepare("SELECT 1 FROM reads r JOIN issues i ON r.kind = 'issue' AND r.ref = CAST(i.id AS TEXT) WHERE i.series_id = ? LIMIT 1").get(key);
    if ('hold' in b) set('hold', b.hold === 'paused' && !begun() ? null : b.hold);
    if (b.hold === 'reading') timeline.changed(key, true);
    else if ('hold' in b ? b.hold === 'paused' || b.hold === null : b.inLibrary === false) timeline.changed(key, false);
    res.json({ ok: true });
  });
  app.get('/api/issues/:id', async (req, res) => {
    const key = id(req.params.id);
    const details = await comics.issueDetails(key);
    people.note(key, details);
    res.json(details);
  });
  /** A skipped issue is neither read nor waiting: the series moves on without it. */
  app.patch('/api/issues/:id', (req, res) => {
    const key = id(req.params.id);
    if (typeof req.body?.skipped !== 'boolean') throw new HttpError(400, 'Say whether to skip it.');
    db.prepare('UPDATE issues SET skipped = ? WHERE id = ?').run(Number(req.body.skipped), key);
    db.prepare('UPDATE series SET updated_at = ? WHERE id = (SELECT series_id FROM issues WHERE id = ?)').run(Date.now(), key);
    res.json({ ok: true });
  });

  // ---- reading
  const items = (body: unknown): Read[] => {
    const list = (body as { items?: unknown })?.items;
    if (!Array.isArray(list) || !list.length || list.length > 5000) throw new HttpError(400, 'Nothing to record.');
    return list.map((r) => ({ ref: String(id(r?.ref)), date: date(r?.date) }));
  };
  /** What puts things back exactly as they were before a change: readings, and the status they had an effect on. */
  interface Undo { drop: number[]; add: Read[]; series: { id: number; hold: string | null; inLibrary: number }[]; skipped: number[] }
  const before = (list: Read[]): Undo => {
    const issues = [...new Set(list.map((r) => Number(r.ref)))];
    const owner = db.prepare('SELECT s.id, s.hold, s.in_library AS inLibrary, i.skipped FROM issues i JOIN series s ON s.id = i.series_id WHERE i.id = ?');
    const rows = issues.map((i) => ({ issue: i, ...(owner.get(i) as { id: number; hold: string | null; inLibrary: number; skipped: number }) }));
    return {
      drop: [], add: [], skipped: rows.filter((r) => r.skipped).map((r) => r.issue),
      series: [...new Map(rows.map((r) => [r.id, { id: r.id, hold: r.hold, inLibrary: r.inLibrary }])).values()],
    };
  };
  const exists = (list: Read[]) => {
    const known = db.prepare('SELECT 1 FROM issues WHERE id = ?');
    for (const r of list) if (!known.get(Number(r.ref))) throw new HttpError(404, 'That is not in Floppies yet. Open it first.');
  };
  /** Adds one reading per item. */
  app.post('/api/reads', (req, res) => {
    const list = items(req.body);
    exists(list);
    const undo = before(list);
    db.transaction(() => {
      const insert = db.prepare("INSERT INTO reads (kind, ref) VALUES ('issue', ?)");
      const touchSeries = db.prepare("UPDATE series SET in_library = 1, hold = CASE hold WHEN 'wrapped' THEN hold END, updated_at = ? WHERE id = (SELECT series_id FROM issues WHERE id = ?)");
      const unskip = db.prepare('UPDATE issues SET skipped = 0 WHERE id = ? AND skipped');
      for (const r of list) {
        undo.drop.push(Number(insert.run(r.ref).lastInsertRowid));
        touchSeries.run(Date.now(), Number(r.ref));
        unskip.run(Number(r.ref));
      }
      undo.series.push(...timeline.advance(Number(list.at(-1)!.ref)));
    });
    res.json({ added: undo.drop.length, undo });
  });
  /** Unmarks: removes every reading of the issues. */
  app.post('/api/reads/remove', (req, res) => {
    const list = items(req.body);
    exists(list);
    const undo = before(list);
    db.transaction(() => {
      const every = db.prepare("DELETE FROM reads WHERE kind = 'issue' AND ref = ? RETURNING ref, date");
      for (const r of list) undo.add.push(...(every.all(r.ref) as unknown as Read[]));
      // A series with nothing read any more starts over.
      for (const s of undo.series) db.prepare("UPDATE series SET hold = NULL WHERE id = ? AND NOT EXISTS (SELECT 1 FROM reads r JOIN issues i ON r.kind = 'issue' AND r.ref = CAST(i.id AS TEXT) WHERE i.series_id = series.id)").run(s.id);
    });
    res.json({ removed: undo.add, undo });
  });
  app.post('/api/reads/undo', (req, res) => {
    const u = (req.body ?? {}) as Partial<Undo>;
    const list = <T,>(value: T[] | undefined) => (Array.isArray(value) ? value : []);
    const add = list(u.add).length ? items({ items: u.add }) : [];
    const series = list(u.series).map((x) => ({ id: id(x?.id), hold: x.hold ?? null, inLibrary: x.inLibrary ? 1 : 0 }));
    if (series.some((x) => !HOLD.includes(x.hold))) throw new HttpError(400, 'That status is not valid.');
    db.transaction(() => {
      for (const n of list(u.drop)) db.prepare('DELETE FROM reads WHERE id = ?').run(id(n));
      for (const r of add) db.prepare("INSERT INTO reads (kind, ref, date) VALUES ('issue', ?, ?)").run(r.ref, r.date);
      for (const x of series) db.prepare('UPDATE series SET hold = ?, in_library = ? WHERE id = ?').run(x.hold, x.inLibrary, x.id);
      for (const n of list(u.skipped)) db.prepare('UPDATE issues SET skipped = 1 WHERE id = ?').run(id(n));
    });
    res.json({ ok: true });
  });
  // ---- the timeline
  const publisher = (value: unknown) => {
    if (value !== 'marvel' && value !== 'dc') throw new HttpError(404, 'There is no timeline for that.');
    return value;
  };
  const story = (req: Request) => text(req.params.id, 40);
  const part = (value: unknown) => {
    if (!Number.isSafeInteger(value) || (value as number) < 0) throw new HttpError(400, 'Say which series.');
    return value as number;
  };
  const wanted = (b: Record<string, unknown> = {}) => ({
    title: text(b.title, 160).trim(), about: text(b.about, 2000).trim(), how: text(b.how ?? '', 2000).trim(), lane: text(b.lane, 1), main: true, after: text(b.after, 40),
    parts: (Array.isArray(b.parts) ? b.parts : []).map((p) => ({ from: p?.from === undefined || p.from === null ? null : part(p.from), series: p?.series ? id(p.series) : 0, numbers: text(p?.numbers, 2000) })),
  });
  app.get('/api/timeline/story/:id', (req, res) => void res.json(timeline.story(story(req))));
  app.patch('/api/timeline/story/:id', (req, res) => {
    if (typeof req.body?.passed === 'boolean') timeline.pass(story(req), req.body.passed);
    else if (typeof req.body?.reading === 'boolean') return void res.json(timeline.read(story(req), req.body.reading));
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
    const own = /^own-(\d+)$/.exec(key);
    res.json({ id: await (own ? timeline.save(timeline.publisherOf(key), wanted(req.body), id(own[1])) : timeline.change(timeline.publisherOf(key), key, wanted(req.body))) });
  });
  app.delete('/api/timeline/story/:id', (req, res) => void res.json(story(req).startsWith('own-') ? timeline.remove(story(req)) : timeline.reset(story(req))));
  app.post('/api/timeline/restore', (req, res) => {
    const { row, followers, status } = req.body ?? {};
    if (status) {
      const series = (Array.isArray(status.series) ? status.series : []).map((x: Record<string, unknown>) => ({ id: id(x?.id), hold: (x.hold ?? null) as string | null, inLibrary: x.inLibrary ? 1 : 0 }));
      if (series.some((x: { hold: string | null }) => !HOLD.includes(x.hold))) throw new HttpError(400, 'That status is not valid.');
      timeline.putBack({ id: text(status.id, 40), wish: status.wish ?? null, passed: Boolean(status.passed), series });
      return void res.json({ ok: true });
    }
    if (!row) timeline.redo(text(req.body?.id, 40));
    else timeline.restore({ row: { ...row, id: id(row?.id), publisher: publisher(row?.publisher) }, followers: (Array.isArray(followers) ? followers : []).map(id) });
    res.json({ ok: true });
  });
  app.get('/api/timeline/:publisher', (req, res) => void res.json(timeline.page(publisher(req.params.publisher))));
  app.post('/api/timeline/:publisher', async (req, res) => void res.json({ id: await timeline.save(publisher(req.params.publisher), wanted(req.body)) }));

  // ---- looking back
  app.get('/api/stats', (_req, res) => {
    const FROM = "FROM reads r JOIN issues i ON r.ref = CAST(i.id AS TEXT) JOIN series s ON s.id = i.series_id WHERE r.kind = 'issue'";
    const top = (label: string) => db.prepare(`SELECT ${label} AS label, COUNT(*) AS n ${FROM} AND ${label} IS NOT NULL AND ${label} != '' GROUP BY ${label} ORDER BY n DESC LIMIT 8`).all();
    res.json({ issues: (db.prepare(`SELECT COUNT(*) AS n ${FROM}`).get() as { n: number }).n, series: top("s.name || ' (' || s.year || ')'"), publishers: top('s.publisher'), ...people.ranked() });
  });
  app.get('/api/export', (_req, res) => {
    res.attachment('floppies.json').json({
      series: db.prepare('SELECT id, name, year, publisher, hold FROM series WHERE in_library = 1').all(),
      issues: db.prepare(`SELECT ${ISSUE_COLUMNS}, s.name AS series, s.year FROM issues i JOIN series s ON s.id = i.series_id WHERE s.in_library = 1 ORDER BY s.name, i.sort`).all(),
      reads: db.prepare('SELECT kind, ref, date FROM reads').all(),
      timeline: timeline.exported(),
    });
  });

  // ---- covers
  const weekly = new Map<number, string>(); // Cover links for new and searched issues, whose series may not be stored.
  const send = (res: Response, { type, body }: Picture) => void res.set({ 'Content-Type': type, 'Cache-Control': 'private, max-age=2592000, immutable' }).send(Buffer.from(body));
  app.get('/covers/issue/:id', async (req, res) => {
    const key = id(req.params.id);
    const file = `issue-${key}`;
    const link = () => db.prepare('SELECT image, series_id AS series FROM issues WHERE id = ?').get(key) as { image: string | null; series: number } | undefined;
    const known = link();
    // Floppies may have restarted since the week was shown.
    if (!known && !weekly.has(key)) for (const [issue, url] of comics.coversLately()) weekly.set(issue, url);
    const url = known?.image ?? weekly.get(key);
    if (!url) throw new HttpError(404, 'No cover');
    try {
      return send(res, await cover(file, url));
    } catch (error) {
      if (!known) throw error;
      await comics.renewCovers(known.series);
      const renewed = link()?.image;
      if (!renewed || renewed === url) throw error;
      send(res, await cover(file, renewed));
    }
  });
  app.use(['/api', '/covers'], (_req, _res) => {
    throw new HttpError(404, 'Not found');
  });
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = error instanceof HttpError ? error.status : ((error as { status?: number })?.status ?? 500);
    if (status >= 500 && !(error instanceof HttpError)) console.error(error);
    res.status(status).json({ error: error instanceof HttpError ? error.message : 'Something went wrong in Floppies.' });
  });
  return Object.assign(app, { db });
}
