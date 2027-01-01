import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { crc32, deflateSync } from 'node:zlib';
import express from 'express';
import { type Db, SCHEMA, type Statement } from '../server/db.ts';
import { startNode } from '../server/node.ts';

// Invented series, in the exact shapes the Grand Comics Database (API v2) and Open Library answer with.
const SERIES = [
  { id: 1, name: 'Harbour Lights', year: 2009, format: 'was ongoing series', kind: 'magazine', language: 'en', count: 250 },
  { id: 2, name: 'Night Ferry', year: 2012, format: 'limited series', kind: 'magazine', language: 'en', count: 6 },
  { id: 3, name: 'Harbour Lights Omnibus', year: 2020, format: 'collected edition', kind: 'book', language: 'en', count: 1 },
  { id: 4, name: 'Les Feux du port', year: 2021, format: 'album', kind: null, language: 'fr', count: 2 },
  { id: 5, name: 'Copper Saints', year: 2018, format: 'ongoing series', kind: 'magazine', language: 'en', count: 36 },
  { id: 6, name: 'Midnight Relay', year: 2021, format: 'limited series', kind: 'magazine', language: 'en', count: 12 },
  { id: 7, name: 'The Glass Orchard', year: 2015, format: 'limited series', kind: 'magazine', language: 'en', count: 8 },
  { id: 8, name: 'Paper Moons', year: 2024, format: 'ongoing series', kind: 'magazine', language: 'en', count: 20 },
  { id: 9, name: 'X-Men 2001', year: 2001, format: 'one-shot', kind: 'magazine', language: 'en', count: 1 },
];
const COLORS = ['#e4572e', '#17bebb', '#ffc914', '#2e282a', '#76b041', '#7a4ea8'];

export async function startFake() {
  const app = express();
  const log: string[] = [];
  const state = { signature: 'a', limited: false, burst: 20, /** Issues that came out since, by series. */ more: {} as Record<number, number>, /** A series that has had a point issue, such as #2.1, since it was last asked. */ point: 0, /** A Metron series whose page fails. */ broken: 0 };
  let base = '';
  const row = (s: (typeof SERIES)[number]) => ({
    id: s.id, name: s.name, sort_name: s.name, year_began: s.year, year_ended: null, country: 'us', language: s.language, publisher: { id: 1, name: 'Quay Press' },
    publication_type: s.kind, publishing_format: s.format, binding: '', notes: '', issue_count: s.count,
  });
  const issue = (s: (typeof SERIES)[number], n: number) => {
    const id = s.id * 1000 + n;
    const single = s.count === 1;
    return {
      id, series: { id: s.id, name: s.name }, number: single ? '[nn]' : String(n), descriptor: single ? '' : String(n), title: '', variant_of: null as number | null,
      key_date: `${s.year + Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}-00`, on_sale_date: '', price: '3.99 USD', isbn: '', notes: s.id === 3 ? 'Collects Harbour Lights #1-6 and Night Ferry #2-3.' : '',
      cover_url: `${base}/img/${id}.png?verify=${state.signature}`,
    };
  };
  const story = (id: number, type: string, title = '') => ({ id, type: { id: 1, name: type }, title, script: [] as string[], pencils: [] as string[], inks: [] as string[], colors: [] as string[], letters: [] as string[], characters: '', synopsis: '' });
  const page = (req: express.Request, all: unknown[]) => {
    const size = Number(req.query.page_size ?? 50);
    const n = Number(req.query.page ?? 1);
    const next = new URL(base + req.originalUrl);
    next.searchParams.set('page', String(n + 1));
    return { count: all.length, next: n * size < all.length ? next.href : null, previous: null, results: all.slice((n - 1) * size, n * size) };
  };
  app.use('/api', (req, res, next) => {
    log.push(req.originalUrl);
    if (state.limited) return void res.set('Retry-After', '1800').status(429).json({ detail: 'Request was throttled.' });
    next();
  });
  app.get('/api/v2/series/', (req, res) => {
    const q = String(req.query.search).toLowerCase();
    // Enough series of one name to fill more than a page. After the first of "sampler" the hour's limit is used up.
    if (q === 'sampler') {
      if (Number(req.query.page ?? 1) > 1) return void res.set('Retry-After', '1800').status(429).json({ detail: 'Request was throttled.' });
      return void res.json(page(req, Array.from({ length: 150 }, (_, i) => ({ ...row(SERIES[0]!), id: 700 + i, name: `Sampler ${i}` }))));
    }
    if (q === 'anthology') return void res.json(page(req, Array.from({ length: 150 }, (_, i) => ({ ...row(SERIES[0]!), id: 500 + i, name: `Anthology ${i}` }))));
    res.json(page(req, SERIES.filter((s) => s.name.toLowerCase().includes(q) && (!req.query.language || s.language === req.query.language)).map(row)));
  });
  app.get('/api/v2/series/:id/', (req, res) => void res.json(row(SERIES.find((s) => s.id === Number(req.params.id))!)));
  app.get('/api/v2/issues/', (req, res) => {
    if (req.query.on_sale_iso_week) return void res.json(page(req, [issue(SERIES[1]!, 6), { ...issue(SERIES[3]!, 1), price: '12,00 EUR' }, issue(SERIES[0]!, 250), { ...issue(SERIES[2]!, 1), isbn: '9781302900000' }]));
    const s = SERIES.find((x) => x.id === Number(req.query.series))!;
    res.json(page(req, Array.from({ length: s.count + (state.more[s.id] ?? 0) }, (_, i) => issue(s, i + 1))));
  });
  app.get('/api/v2/issues/:id/', (req, res) => {
    const key = Number(req.params.id);
    const s = SERIES.find((x) => x.id === Math.floor(key / 1000))!;
    res.json({
      ...issue(s, key % 1000),
      page_count: '52.000',
      stories: s.id === 3 ? [story(900, 'cover'), story(901, 'comic story')] : [
        { ...story(1, 'cover'), pencils: ['Lena Brandt'] },
        { ...story(2, 'comic story', 'The Tide Table'), script: ['Ines Calder'], pencils: ['Tom Arrieta'], inks: ['Tom Arrieta', '?'], letters: ['typeset'], characters: 'The Keeper', synopsis: 'The lamp goes out, and nobody in the harbour will say why.' },
      ],
    });
  });
  // ---- Metron, in the shapes of its own serializers (github.com/Metron-Project/metron, api/v1_0/serializers)
  const PER_PAGE = 100;
  const METRON_SERIES = [
    ...SERIES.filter((s) => ![4, 9].includes(s.id)).map((s) => ({ id: 100 + s.id, gcd: s.id as number | null, name: s.name.replace(' Omnibus', ''), year: s.year, count: s.id === 7 ? 5 : s.count, type: s.id === 3 ? 'Omnibus' : /limited/.test(s.format) ? 'Limited Series' : 'Single Issue' })),
    { id: 120, gcd: null, name: 'Harbour Lights Annual', year: 2010, count: 2, type: 'Annual Series' }, { id: 121, gcd: null, name: 'Harbour Lights', year: 2024, count: 1, type: 'Single Issue' },
    { id: 122, gcd: null, name: 'Harbour Lights: Dawn', year: 2011, count: 1, type: 'One-Shot' }, { id: 123, gcd: null, name: 'Harbour Lights', year: 2011, count: 9, type: 'Trade Paperback' },
    // From the timeline. Amazing Spider-Man went back to its old numbers after #58 of 1999.
    { id: 140, gcd: null, name: 'Rann/Thanagar War', year: 2005, count: 6, type: 'Limited Series' },
    { id: 142, gcd: null, name: 'Nightwing Annual', year: 2021, count: 1, type: 'Annual Series' },
    // Both began in 2015, the second in October.
    { id: 152, gcd: null, name: 'Black Panther', year: 2018, count: 12, type: 'Single Issue' }, { id: 150, gcd: null, name: 'Silk', year: 2015, count: 7, type: 'Single Issue' }, { id: 151, gcd: null, name: 'Silk', year: 2015, count: 19, type: 'Single Issue', later: 10 },
    { id: 130, gcd: null, name: 'Siege', year: 2010, count: 4, type: 'Limited Series' }, { id: 131, gcd: null, name: 'Siege', year: 2015, count: 4, type: 'Limited Series' },
    { id: 132, gcd: null, name: 'The Amazing Spider-Man', year: 1999, count: 58, type: 'Single Issue' }, { id: 133, gcd: null, name: 'The Amazing Spider-Man', year: 1963, count: 700, type: 'Single Issue' },
  ];
  type MetronEntry = (typeof METRON_SERIES)[number];
  const titled = (s: MetronEntry) => `${s.name}${s.type === 'Trade Paperback' ? ' TPB' : ''} (${s.year})`;
  const kind = (s: MetronEntry) => ({ id: 13, name: s.type });
  const metronIssue = (s: MetronEntry, n: number, m = n + ('later' in s ? Number(s.later) : 0)) => ({
    id: s.id * 1000 + n, series: { id: s.id, name: s.name, volume: 1, year_began: s.year }, number: String(n), issue: `${titled(s)} #${n}`,
    cover_date: `${s.year + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`, store_date: null, image: `${base}/img/${s.id * 1000 + n}.png?verify=a`, cover_hash: '', modified: '2026-01-01T00:00:00Z',
  });
  const metronPage = (req: express.Request, all: unknown[]) => {
    const n = Number(req.query.page ?? 1);
    const next = new URL(base + req.originalUrl);
    next.searchParams.set('page', String(n + 1));
    return { count: all.length, next: n * PER_PAGE < all.length ? next.href : null, previous: null, results: all.slice((n - 1) * PER_PAGE, n * PER_PAGE) };
  };
  app.use('/metron', (req, res, next) => {
    log.push(req.originalUrl);
    if (req.headers.authorization !== `Basic ${Buffer.from('reader:secret').toString('base64')}`) return void res.status(401).json({ detail: 'Invalid username/password.' });
    if (state.burst === 0) {
      state.burst = 20;
      return void res.set('Retry-After', '1').status(429).json({ detail: 'Request was throttled. Expected available in 1 second.' });
    }
    state.burst--;
    res.set({ 'X-RateLimit-Burst-Remaining': String(Math.max(state.burst, 1)), 'X-RateLimit-Burst-Reset': String(Math.ceil(Date.now() / 1000) + 60) });
    next();
  });
  app.get('/metron/api/series/', (req, res) => {
    const words = String(req.query.q ?? '').toLowerCase().split(/\s+/);
    res.json(metronPage(req, METRON_SERIES.filter((s) => (req.query.gcd_id ? s.gcd === Number(req.query.gcd_id) : words.every((w) => s.name.toLowerCase().includes(w)) && (!req.query.year_began || s.year === Number(req.query.year_began)))).sort((a, b) => a.name.localeCompare(b.name) || a.year - b.year)
      .map((s) => ({ id: s.id, series: titled(s), year_began: s.year, year_end: null, volume: 1, issue_count: s.count, publisher: { id: 1, name: 'Quay Press' }, series_type: kind(s), cv_id: null, gcd_id: s.gcd, modified: '' }))));
  });
  app.get('/metron/api/series/:id/', (req, res) => {
    const s = METRON_SERIES.find((x) => x.id === Number(req.params.id));
    if (s && state.broken === s.id) return void res.status(500).json({ detail: 'Server error.' });
    if (!s) return void res.status(404).json({ detail: 'Not found.' });
    res.json({ id: s.id, name: s.name, sort_name: s.name, alt_names: [], language: 'en', volume: 1, series_type: kind(s), status: 'Completed', publisher: { id: 1, name: 'Quay Press' }, imprint: null, year_began: s.year, year_end: null, desc: 'A lighthouse keeps its own hours.', issue_count: s.count, genres: [], associated: [], cv_id: null, gcd_id: s.gcd });
  });
  app.get('/metron/api/series/:id/issue_list/', (req, res) => {
    const s = METRON_SERIES.find((x) => x.id === Number(req.params.id))!;
    const all = Array.from({ length: s.count + (state.more[s.id] ?? 0) }, (_, i) => metronIssue(s, i + 1));
    if (state.point === s.id) all.splice(2, 0, { ...metronIssue(s, 2), id: s.id * 1000 + 900, number: '2.1' });
    res.json(metronPage(req, all));
  });
  app.get('/metron/api/issue/', (req, res) => void res.json(req.query.number ? metronPage(req, METRON_SERIES.filter((s) => s.name.toLowerCase().includes(String(req.query.series_q))).map((s) => metronIssue(s, 1))) : { count: 3, next: null, previous: null, results: [metronIssue(METRON_SERIES.find((s) => s.id === 123)!, 9), metronIssue(METRON_SERIES.find((s) => s.id === 121)!, 1), metronIssue(METRON_SERIES.find((s) => s.id === 101)!, 250)] }));
  app.get('/metron/api/issue/:id/', (req, res) => void res.json({
    id: Number(req.params.id), page: 32, title: '', name: ['The Tide Table'], desc: 'The lamp goes out.', characters: [{ id: 1, name: 'The Keeper' }, { id: 2, name: 'Mr Gull' }],
    credits: [{ id: 1, creator: 'Ines Calder', role: [{ id: 1, name: 'Writer' }] }, { id: 2, creator: 'Tom Arrieta', role: [{ id: 2, name: 'Artist' }, { id: 3, name: 'Cover' }] }, { id: 3, creator: 'Pat Moss', role: [{ id: 4, name: 'Editor In Chief' }] }],
    attribution: [{ source: 'Wikipedia', url: '' }],
  }));
  /** A small PNG with a sun, a sea and a masthead, so covers can be told apart. */
  const picture = (n: number) => {
    const [w, h] = [100, 152];
    const rgb = (i: number) => [1, 3, 5].map((p) => Number.parseInt(COLORS[i % 6]!.slice(p, p + 2), 16));
    const [sky, sun, sea] = [rgb(n), rgb(n + 2), rgb(n * 5 + 1)];
    const rows = Buffer.alloc(h * (w * 3 + 1));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const masthead = y > 10 && y < 26 && x > 8 && x < 60 + (n % 4) * 9;
      const c = masthead ? [255, 255, 255] : y > 105 + 6 * Math.sin(x / 9 + n) ? sea : Math.hypot(x - 25 - ((n * 17) % 50), y - 78) < 24 + (n % 4) * 6 ? sun : sky;
      rows.set(c, y * (w * 3 + 1) + 1 + x * 3);
    }
    const chunk = (kind: string, body: Buffer) => {
      const data = Buffer.concat([Buffer.from(kind), body]);
      const out = Buffer.alloc(data.length + 8);
      out.writeUInt32BE(body.length);
      data.copy(out, 4);
      out.writeUInt32BE(crc32(data), data.length + 4);
      return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w);
    head.writeUInt32BE(h, 4);
    head.set([8, 2], 8);
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
  };
  app.get('/img/:file', (req, res) => {
    if (req.query.verify !== state.signature) return void res.sendStatus(403);
    res.type('png').send(picture(Number.parseInt(req.params.file, 10)));
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, log, state, close: () => server.close() };
}

/** Floppies in Cloudflare's own runtime, on this computer, signed in. */
async function onCloudflare(fake: string, port: number, metron: boolean, pace: number) {
  const state = mkdtempSync(join(tmpdir(), 'longbox-cloudflare-'));
  const vars = { LONGBOX_PASSWORD: PASSWORD, GCD_URL: `${fake}/api/v2`, PACE: String(pace), ...(metron && { METRON_USERNAME: 'reader', METRON_PASSWORD: 'secret', METRON_URL: `${fake}/metron/api` }) };
  const wrangler = spawn('node_modules/.bin/wrangler', ['dev', '--port', String(port), '--inspector-port', '0', '--persist-to', state, '--show-interactive-dev-session=false', ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  let output = '';
  const url = await new Promise<string>((ready, fail) => {
    const read = (part: Buffer) => { output += part; const at = /Ready on (http:\S+)/.exec(output); if (at) ready(at[1]!); };
    wrangler.stdout.on('data', read);
    wrangler.stderr.on('data', read);
    wrangler.once('exit', () => fail(new Error(output)));
  });
  const login = await fetch(`${url}/login`, { method: 'POST', body: new URLSearchParams({ password: PASSWORD }), redirect: 'manual' });
  return { url, cookie: login.headers.get('set-cookie')!.split(';')[0]!, output: () => output, stop: () => void process.kill(-wrangler.pid!) };
}
export const PASSWORD = 'a password for tests';
export const CLOUDFLARE = process.env.LONGBOX_ON === 'cloudflare';

/** An in-memory SQLite database with the full Floppies schema and real transactions, for direct module tests. */
export function memoryDb(): Db {
  const raw = new DatabaseSync(':memory:');
  raw.exec(SCHEMA);
  return {
    prepare: (sql) => raw.prepare(sql) as unknown as Statement,
    transaction(work) {
      raw.exec('BEGIN');
      try { work(); raw.exec('COMMIT'); } catch (error) { raw.exec('ROLLBACK'); throw error; }
    },
  };
}

export async function startApp(port = 0, metron = false, data = mkdtempSync(join(tmpdir(), 'longbox-')), pace = 0) {
  const fake = await startFake();
  if (CLOUDFLARE) {
    const { url, cookie, output, stop } = await onCloudflare(fake.base, port, metron, pace);
    return { url, cookie, output, call: caller(url, cookie), fake, db: null, close: () => { stop(); fake.close(); } };
  }
  const app = startNode({ data, pace, ...(metron && { metron: { username: 'reader', password: 'secret', base: `${fake.base}/metron/api` } }), gcd: { base: `${fake.base}/api/v2` } });
  const server = app.listen(port, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, cookie: '', output: () => '', call: caller(url), fake, db: app.db, close: () => { server.close(); server.closeAllConnections(); fake.close(); } };
}

const caller = (url: string, cookie = '') => async (method: string, path: string, body?: unknown) => {
  const res = await fetch(url + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  return { status: res.status, body: (await res.json()) as any };
};
