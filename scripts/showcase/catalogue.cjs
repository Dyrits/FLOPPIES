// A made-up comics database for the README captures, in the shapes Metron answers with. Nothing leaves this computer.
// The library's series are invented. The timeline's are the ones it names, so its stories find their issues.
const express = require('express');

const HOUSES = { marvel: 'Marvel', dc: 'DC Comics', valiant: 'Valiant' };

// [name, first year, issues, publisher, what is read, status]
const LIBRARY = [
  ['Paper Comet', 2019, 24, 'Quay Press', 14, 'reading'],
  ['The Glass Orchard', 2021, 12, 'Lantern House', 5, 'reading'],
  ['Night Ferry', 2022, 18, 'Quay Press', 9, 'reading'],
  ['Copper Saints', 2016, 30, 'Lantern House', 11, 'paused'],
  ['Harbour Lights', 2018, 10, 'Quay Press', 10, 'read'],
  ['Midnight Relay', 2020, 8, 'Tin Roof', 8, 'read'],
  ['Salt and Static', 2017, 6, 'Tin Roof', 6, 'read'],
  ['Low Orbit', 2023, 12, 'Tin Roof', 0, 'want'],
  ['The Quiet Kingdom', 2015, 20, 'Lantern House', 0, 'want'],
  ['Foxglove County', 2024, 9, 'Quay Press', 0, 'want'],
  ['Iron Almanac', 2014, 16, 'Tin Roof', 0, 'want'],
  ['Wolves of Marrow', 2022, 7, 'Lantern House', 0, 'want'],
  ['Sixteen Suns', 2021, 11, 'Quay Press', 0, 'want'],
  ['The Last Cartographer', 2019, 5, 'Tin Roof', 0, 'want'],
  ['Verdigris', 2025, 8, 'Lantern House', 0, 'want'],
  ['Ghost Tide', 2020, 6, 'Quay Press', 0, 'want'],
  ['Neon Pilgrim', 2018, 14, 'Tin Roof', 0, 'want'],
  ['Winterhouse', 2023, 4, 'Lantern House', 0, 'want'],
  ['Atlas of Small Gods', 2024, 10, 'Quay Press', 0, 'want'],
  // Not in the library yet: the first clip finds it and adds it.
  ['The Orbital Choir', 2023, 12, 'Quay Press', 0, null],
];
const SYNOPSES = {
  'Paper Comet': 'A mail pilot finds that every letter she delivers arrives a day before it was written.',
  'The Glass Orchard': 'Two sisters keep an orchard where the fruit remembers who planted it.',
};

/** Fills the catalogue with the series the shipped timeline names, with as many issues as it asks for. */
function catalogue(timeline, plain) {
  const series = [];
  const add = (entry) => { entry.id = series.length + 1; series.push(entry); return entry; };
  for (const [name, year, count, publisher] of LIBRARY) add({ name, year, count, publisher, dates: new Map() });
  const known = new Map();
  for (const [house, { entries }] of Object.entries(timeline)) for (const entry of entries) for (const [part, numbers] of entry.runs) {
    const [name, year, began] = entry.parts[part];
    const start = year ?? began ?? entry.years[0];
    const used = String(numbers).split(/\s+/).map(Number).filter((n) => Number.isInteger(n) && n >= 0);
    const key = `${plain(name)}|${start}`;
    const s = known.get(key) ?? known.set(key, add({ name, year: start, count: 1, publisher: HOUSES[house], story: true, dates: new Map() })).get(key);
    s.count = Math.max(s.count, ...used);
    const [from, to = from] = entry.years;
    used.forEach((n, i) => {
      const month = Math.floor(((to - from) * 12 + 11) * (i / used.length));
      if (!s.dates.has(n)) s.dates.set(n, `${from + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-01`);
    });
  }
  return series;
}

const ISSUE = 10_000; // Issue numbers of one series fit under this.
const WRITERS = ['Ines Calder', 'Rui Okafor', 'Petra Lind', 'Sam Achterberg', 'Noor Haddad', 'Jon Mercier'];
const ARTISTS = ['Tom Arrieta', 'Lena Brandt', 'Kei Moriyama', 'Dara Quinn', 'Ola Wren'];
const CHARACTERS = ['Mara Vell', 'The Ferryman', 'Juniper Ash', 'Captain Orlo', 'The Archivist', 'Nico Sable', 'Wren', 'The Lamplighter'];

async function startCatalogue(series, plain) {
  const app = express();
  const byId = (id) => series.find((s) => s.id === Number(id));
  const page = (req, all) => {
    const n = Number(req.query.page ?? 1), next = new URL(base + req.originalUrl);
    next.searchParams.set('page', String(n + 1));
    return { count: all.length, next: n * 100 < all.length ? next.href : null, results: all.slice((n - 1) * 100, n * 100) };
  };
  // A story's numbers are dated by the story, the ones between by the number before, and the rest a month apart.
  const date = (s, n) => {
    if (s.story) {
      let known = n;
      while (known > 0 && !s.dates.has(known)) known--;
      return s.dates.get(known) ?? `${s.year}-01-01`;
    }
    return `${s.year + Math.floor((n - 1) / 12)}-${String(((n - 1) % 12) + 1).padStart(2, '0')}-01`;
  };
  const issue = (s, n) => ({ id: s.id * ISSUE + n, series: { id: s.id, name: s.name }, number: String(n), issue: `${s.name} (${s.year}) #${n}`, cover_date: date(s, n), store_date: null, image: `${base}/cover/${s.id * ISSUE + n}` });
  const found = (s) => ({ id: s.id, series: `${s.name} (${s.year})`, year_began: s.year, year_end: null, volume: 1, issue_count: s.count, publisher: { id: 1, name: s.publisher }, series_type: { id: 13, name: 'Single Issue' }, gcd_id: null });

  app.get('/metron/series/', (req, res) => {
    const q = plain(String(req.query.q ?? ''));
    const year = Number(req.query.year_began) || null;
    res.json(page(req, series.filter((s) => (plain(s.name) === q || (!s.story && plain(s.name).includes(q))) && (!year || s.year === year)).map(found)));
  });
  app.get('/metron/series/:id/', (req, res) => {
    const s = byId(req.params.id);
    res.json({ ...found(s), name: s.name, language: 'en', desc: SYNOPSES[s.name] ?? '' });
  });
  app.get('/metron/series/:id/issue_list/', (req, res) => {
    const s = byId(req.params.id);
    res.json(page(req, Array.from({ length: s.count }, (_, i) => issue(s, i + 1))));
  });
  // The first issue of each series a search finds, and what came out this week.
  app.get('/metron/issue/', (req, res) => {
    if (req.query.number) {
      const q = plain(String(req.query.series_q ?? ''));
      return res.json(page(req, series.filter((s) => !s.story && plain(s.name).includes(q)).map((s) => issue(s, 1))));
    }
    res.json(page(req, [['Paper Comet', 15], ['Night Ferry', 10], ['Atlas of Small Gods', 10], ['Verdigris', 8], ['Foxglove County', 9]].map(([name, n]) => issue(series.find((s) => s.name === name), n))));
  });
  app.get('/metron/issue/:id/', (req, res) => {
    const s = byId(Math.floor(Number(req.params.id) / ISSUE));
    const of = (list, step = 0) => list[(s.id * 7 + step) % list.length];
    res.json({
      id: Number(req.params.id), page: 28, title: '', name: ['The Long Way Round'], desc: SYNOPSES[s.name] ?? 'A new chapter begins.',
      characters: [0, 3].map((step) => ({ id: step + 1, name: of(CHARACTERS, step) })),
      credits: [{ id: 1, creator: of(WRITERS), role: [{ id: 1, name: 'Writer' }] }, { id: 2, creator: of(ARTISTS), role: [{ id: 2, name: 'Artist' }] }, { id: 3, creator: of(ARTISTS, 2), role: [{ id: 3, name: 'Cover' }] }],
      attribution: [],
    });
  });
  // The Grand Comics Database knows none of it.
  app.use('/gcd', (_req, res) => void res.json({ count: 0, next: null, previous: null, results: [] }));

  const server = app.listen(0, '127.0.0.1');
  await new Promise((ready) => server.once('listening', ready));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => server.close() };
}

module.exports = { LIBRARY, ISSUE, catalogue, startCatalogue };
