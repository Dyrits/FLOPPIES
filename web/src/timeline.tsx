import { type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Redirect, useLocation, useParams } from 'wouter';
import { call, type Hold, named, plural, type Series, seriesStatus, STATUS, useApi, write } from './api.ts';
import { finder, type Findable } from './find.ts';
import dcLogo from './logos/dc.png';
import marvelLogo from './logos/marvel.png';
import { IssueTile, IssueViewer, type Shown } from './comics.tsx';
import { Cover, Icon, IconButton, issueCover, Modal, useReads, useShared, Wait } from './ui.tsx';

type Publisher = 'marvel' | 'dc';
interface Lane { key: string; name: string; color: string; x: number }
/** Not one universe but many: each story has a world of its own, so no line runs from one to the next. */
const apart = (l: Lane) => l.name === 'Other Earths';
interface MapData {
  h: number; end: number; Y: Record<string, number>; uni: [string, [number, number][], [string, number, 'start' | 'end', number][]][]; cross: [string, string, number][];
  box?: { lane: string; a: number; b: number; y: number; h: number; label: string }; years: number[]; from?: number;
}
export interface Entry extends Findable { id: string; total: number; read: number; finished: boolean; passed: boolean; out: boolean; sale: string | null }
interface Next { entry: string; title: string; name: string; part: number; number: string; issue: number | null; hasCover: boolean; tried: boolean }
interface Card extends Next { read: number; total: number }
export interface Page { name: string; lanes: Lane[]; map: MapData; sections: { title: string; lead: string; lanes: string[] }[]; sources: [string, string][]; /** Those you removed. */ gone: { id: string; title: string }[]; reading: Card[]; direct: Card | null; then: Next[]; entries: Entry[] }
interface Status { id: number; name: string; year: number | null; hold: Hold; inLibrary: number; total: number; done: number; skipped: number }
interface Part { name: string; year: number | null; numbers: string; written: string; /** You chose its series yourself. */ fixed: boolean; series: Status | null; missing: number; tried: boolean; corrected: boolean }
interface Item { part: number; number: string; issue: number | null; read: number; skipped: boolean; hasCover: boolean; date: string | null; out: boolean }
interface Story { id: string; title: string; when: string; by: string; about: string; how: string; lane: string; passed: boolean; out: string | null; coming: [string, string] | null; own: { id: number; after: string } | null; edited: boolean; parts: Part[]; items: Item[]; /** The stories it follows, and those that follow it. */ before: string[]; after: string[] }

const remember = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private window */ } };
const recall = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const day = (d: string) => new Date(`${d}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
/** One-shots read better without their number. */
const called = (name: string, n: string, only = false) => (only && n === '1' ? name : named(name, n));

/** Looks up one series after another until nothing is left to find, so that issues can be ticked. */
function useLookup(todo: { entry: string; part: number } | undefined) {
  const [error, setError] = useState('');
  const key = todo && !error ? `${todo.entry}/${todo.part}` : '';
  useEffect(() => {
    if (!key) return;
    let stopped = false;
    const [entry, part] = key.split('/');
    // Leaving straight away should cost nothing.
    const timer = setTimeout(() => write('POST', `/api/timeline/story/${entry}/match`, { part: Number(part) }).catch((e: Error) => stopped || setError(e.message)), 250);
    return () => { stopped = true; clearTimeout(timer); };
  }, [key]);
  return { error, retry: () => setError('') };
}

let wanted = '';
/** The story the timeline opens with, when you come from another page. */
export const startWith = (story: string) => { wanted = story; };

export function Timeline() {
  const { publisher } = useParams<{ publisher?: string }>();
  const last = recall('timeline') === 'dc' ? 'dc' : 'marvel';
  // A search goes along from one publisher to the other. A universe belongs to one of them.
  const [find, setFind] = useState<Find>({ text: '', lane: null });
  const kept = recall('timeline-only');
  const [only, setOnly] = useState<Only>(kept === 'left' || kept === 'read' ? kept : 'all');
  // Held here, as its button stays on screen with the logos while the other publisher loads.
  const [adding, setAdding] = useState<Adding>(null);
  const [, go] = useLocation();
  useEffect(() => setAdding(null), [publisher]);
  if (publisher !== 'marvel' && publisher !== 'dc') return <Redirect to={`/timeline/${last}`} replace />;
  return (
    <>
      <div className="bar first"><h1>Timeline</h1><button className="button dark" onClick={() => setAdding({})}>Add a story</button></div>
      <PublisherSwitch publisher={publisher} onChange={(p) => go(`/timeline/${p}`)} />
      <Universe key={publisher} publisher={publisher} find={find.lane && find.of !== publisher ? { text: '', lane: null } : find} setFind={(f) => setFind({ ...f, of: publisher })} only={only} setOnly={(o) => { setOnly(o); remember('timeline-only', o); }} adding={adding} setAdding={setAdding} />
    </>
  );
}

const bring = (selector: string, block: 'start' | 'nearest' = 'start') => setTimeout(() => document.querySelector(selector)?.scrollIntoView({ block, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 60);

/** Every story, those left to read, or those you have read. A story you skip is in neither. */
type Only = 'all' | 'left' | 'read';
/** What the list is narrowed down to: some words, or one universe, whose name is then the text. */
interface Find { text: string; lane: string | null; of?: Publisher }
/** The story being added or edited. */
type Adding = { after?: string; edit?: Story } | null;
function useFound(page: Page | undefined, text: string) {
  const search = useMemo(() => (page ? finder(page.entries, page) : null), [page]);
  return useMemo(() => (search && text.trim() ? search(text) : null), [search, text]);
}

function Universe({ publisher, find, setFind, only, setOnly, adding, setAdding }: { publisher: Publisher; find: Find; setFind: (f: Find) => void; only: Only; setOnly: (o: Only) => void; adding: Adding; setAdding: (a: Adding) => void }) {
  const [, go] = useLocation();
  const { data: page, error } = useApi<Page>(`/api/timeline/${publisher}`);
  useEffect(() => remember('timeline', publisher), [publisher]);
  const [open, setOpen] = useState<Set<number> | null>(null);
  const [story, setStory] = useState<string | null>(null);
  const other = publisher === 'marvel' ? 'dc' : 'marvel';
  const typed = find.lane ? '' : find.text;
  const on = Boolean(find.lane || typed.trim());
  const fits = useFound(page, typed);
  const { data: elsewhere } = useApi<Page>(typed.trim() ? `/api/timeline/${other}` : null);
  const there = useFound(elsewhere, typed)?.filter((n) => n === 2).length ?? 0;
  const [wide, setWide] = useState(false);
  const [shut, setShut] = useState<Set<number>>(new Set());
  const narrow = (text: string, lane: string | null = null) => { setFind({ text, lane }); setWide(false); setShut(new Set()); };
  const sure = fits?.filter((n) => n === 2).length ?? 0, maybe = fits?.filter((n) => n === 1).length ?? 0;
  const chosen = (e: Entry, i: number) => (find.lane ? [e.lane, ...e.also].includes(find.lane) : !fits || fits[i]! >= (wide || !sure ? 1 : 2));
  const found = page?.entries.filter(chosen) ?? [];
  const listed = (e: Entry) => only === 'all' || (only === 'read' ? e.finished : !e.finished && !e.passed);
  // The story that is open stays, even when you have just read its last issue.
  const shown = found.filter((e) => listed(e) || e.id === story);
  // Few enough to see them all at once.
  const flat = on || only === 'read';
  const active = new Set(page?.reading.map((n) => n.entry));
  const suggested = page?.entries.filter((e) => active.has(e.id) || e.id === page.direct?.entry) ?? [];
  const sections = open ?? new Set(suggested.length ? suggested.map((e) => e.section) : [0]);
  const toggle = (n: number) => { const s = new Set(sections); if (!s.delete(n)) s.add(n); setOpen(s); };
  const show = (id: string) => {
    const e = page?.entries.find((x) => x.id === id);
    if (!e) return;
    if (on && !found.includes(e)) narrow('');
    if (!listed(e)) setOnly('all');
    setShut((s) => new Set([...s].filter((n) => n !== e.section)));
    setOpen(new Set(sections).add(e.section));
    setStory(id);
    bring(`#story-${id}`);
  };
  // A story just saved, or asked for from another page, shows itself once the list has it.
  const [saved, setSaved] = useState<string | null>(() => wanted || null);
  useEffect(() => { wanted = ''; }, []);
  useEffect(() => { if (saved && page?.entries.some((e) => e.id === saved)) { show(saved); setSaved(null); } });
  if (!page) return error ? <Wait error={error} /> : <Growing publisher={publisher} />;

  return (
    <>
      <UpNext page={page} show={show} />
      <Rails page={page} at={page.entries.filter((e) => active.has(e.id))} lane={find.lane} choose={(key) => { if (key === find.lane) return narrow(''); narrow(page.lanes.find((l) => l.key === key)!.name, key); bring('.find', 'nearest'); }} />
      <div className="find"><input type="text" value={find.text} onChange={(e) => narrow(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') narrow(''); }} aria-label="Find in the timeline" placeholder="Find a title, writer, year or #issue" autoComplete="off" enterKeyHint="search" />
        {!find.text && <Icon name="magnifier" />}
        {find.text && <button aria-label="Show everything again" title="Show everything again" onClick={(e) => { narrow(''); e.currentTarget.parentElement!.querySelector('input')!.focus({ preventScroll: true }); }}>×</button>}
        <div className="tally">
          <div className="row status" role="group" aria-label="Stories to show">{([['all', 'All', 'everything'], ['left', 'To read', 'book'], ['read', 'Read', 'check']] as const).map(([o, label, icon]) =>
            <button key={o} className={`button act pick-${icon}`} aria-pressed={o === only} aria-label={label} title={label} onClick={() => { setOnly(o); setShut(new Set()); setStory(null); }}><Icon name={icon} /></button>)}</div>
          <p role="status">{shown.length ? `${shown.length} ${shown.length === 1 ? 'story' : 'stories'}` : !found.length ? 'No story matches' : only === 'read' ? 'None read yet' : 'Nothing left to read here'}</p></div>
        {((sure > 0 && maybe > 0) || there > 0) && <p className="dim">
          {sure > 0 && maybe > 0 && <button className="link" onClick={() => setWide(!wide)}>{wide ? 'Hide those that only mention it' : `Show ${maybe} more that mention${maybe === 1 ? 's' : ''} it`}</button>}
          {there > 0 && <button className="link" onClick={() => go(`/timeline/${other}`)}>{there} in {elsewhere!.name}</button>}</p>}</div>
      <div className={on || only !== 'all' ? 'found' : undefined}>
      {page.sections.map((s, n) => {
        const list = shown.filter((e) => e.section === n);
        if (!list.length) return null;
        const all = found.filter((e) => e.section === n);
        // With one universe chosen, only its line goes all the way down.
        const through = find.lane ? [find.lane] : s.lanes;
        const isOpen = flat ? !shut.has(n) : sections.has(n);
        return (
          <section key={n} className="chapter">
            <h2><button aria-expanded={isOpen} onClick={() => (flat ? setShut((s) => { const next = new Set(s); if (!next.delete(n)) next.add(n); return next; }) : toggle(n))}><span>{s.title}</span><span className="dim">{all.filter((e) => e.finished).length} of {all.length} read</span></button></h2>
            {isOpen && <>{!flat && <p className="dim lead">{s.lead}</p>}
              <ol>{list.map((e) => <Row key={e.id} entry={e} lanes={page.lanes} through={through} columns={through.length + Number(list.some((x) => [x.lane, ...x.also].some((k) => !through.includes(k))))} here={active.has(e.id)} open={story === e.id} onToggle={() => setStory(story === e.id ? null : e.id)}>
                {story === e.id && <StoryView key={e.id} id={e.id} entries={page.entries} show={show} here={active.has(e.id)} close={() => setStory(null)} add={() => setAdding({ after: e.id })} edit={(x) => setAdding({ edit: x })} />}</Row>)}</ol></>}
          </section>
        );
      })}
      </div>
      {page.gone.length > 0 && <Removed list={page.gone} show={setSaved} />}
      <details className="foot dim"><summary>Where this order comes from</summary><p>{page.sources.map(([name, link], i) => <span key={link}>{i > 0 && ', '}<a href={link} target="_blank" rel="noreferrer">{name}</a></span>)}</p></details>
      {adding && <Editor publisher={publisher} page={page} {...adding} onClose={() => setAdding(null)} done={(id) => { setAdding(null); setSaved(id); }} />}
    </>
  );
}

/** What you took out of the timeline, to put it back. */
function Removed({ list, show }: { list: Page['gone']; show: (id: string) => void }) {
  const { guard } = useReads();
  return (
    <details className="foot dim removed"><summary>Stories you removed ({list.length})</summary><ul>{list.map((e) => <li key={e.id}><span>{e.title}</span>
      <button className="button" aria-label={`Put ${e.title} back`} onClick={() => guard(async () => { await write('PATCH', `/api/timeline/story/${e.id}`, { removed: false }); show(e.id); })}>Put back</button></li>)}</ul></details>
  );
}

/** The next issue of everything you are reading, then the next one in the order. */
function UpNext({ page, show }: { page: Page; show: (id: string) => void }) {
  const { reading, direct, then } = page;
  const { error, retry } = useLookup([...reading, ...(direct ? [direct] : []), ...then].find((n) => !n.issue && !n.tried));
  const count = reading.length + (direct ? 1 : 0);
  if (!count) return <section className="note">You have read everything that is out. The next issues appear here once they are.</section>;
  return (
    <section className="cards" aria-label="Read next">
      {reading.map((n) => <NextCard key={n.entry} next={n} kicker="Reading - Next" show={show} then={count === 1 ? then : []} failed={Boolean(error)} />)}
      {direct && <NextCard next={direct} kicker="Timeline - Next" show={show} then={count === 1 ? then : []} failed={Boolean(error)} />}
      {error && <div className="note row">{error}<button className="button" onClick={retry}>Try again</button></div>}
    </section>
  );
}
function NextCard({ next: now, kicker, then, failed, show }: { next: Card; kicker: string; then: Next[]; failed: boolean; show: (id: string) => void }) {
  const { mark, skip } = useReads();
  const label = called(now.name, now.number);
  return (
    <div className={`hero upnext${then.length ? ' wide' : ''}`}>
      {now.issue && now.hasCover ? <img className="glow" src={issueCover(now.issue)!} alt="" /> : null}
      <Cover src={now.hasCover ? issueCover(now.issue) : null} label={label} />
      <div><p className="kicker">{kicker}</p><h2>{label}</h2>
        <p><button className="link" onClick={() => show(now.entry)}>{now.title}</button></p>
        {now.read > 0 && <span className="progress" title={`${now.read} of ${now.total} read`}><i style={{ width: `${(now.read / now.total) * 100}%` }} /></span>}
        {now.issue ? <div className="row status"><IconButton icon="check" label={`Mark ${label} read`} onClick={() => mark([now.issue!], `${label} marked read`)} /><IconButton icon="skip" label={`Skip ${label}`} onClick={() => skip(now.issue!, true, `${label} skipped`)} /></div>
          : now.tried ? <div className="row"><button className="button" onClick={() => show(now.entry)}>Choose the series</button></div> : !failed && <p>Looking up the issue…</p>}</div>
      {then.length > 0 && <div className="then"><p className="kicker">Then</p><div className="rail">{then.map((n) => <button key={`${n.entry}/${n.part}/${n.number}`} className="pick" onClick={() => show(n.entry)}><Cover src={n.hasCover ? issueCover(n.issue) : null} label={called(n.name, n.number)} /><b>{called(n.name, n.number)}</b></button>)}</div></div>}
    </div>
  );
}

/** Every universe as a line through the years, with the stories you are reading. */
function Rails({ page, at, lane, choose }: { page: Page; at: Entry[]; /** The only universe shown. */ lane: string | null; choose: (lane: string) => void }) {
  const { map, lanes, entries } = page;
  const box = useRef<HTMLDivElement>(null);
  const W = 1180, L = 14, R = 14;
  // What came before 2000 is squeezed into a short stretch at the start.
  const from = map.from ?? 2000, squeeze = from < 2000 ? 2 / (2000 - from) : 1, zero = 2000 - (2000 - from) * squeeze;
  const x = (year: number) => { const at = Math.max(year, from); return L + (((at < 2000 ? 2000 - (2000 - at) * squeeze : at) - zero) / (map.end - zero)) * (W - L - R); };
  // Battleworld is a box, not a line.
  const y = (key: string) => map.Y[key] ?? map.box!.y + map.box!.h / 2;
  const color = (key: string) => lanes.find((l) => l.key === key)!.color;
  // A story says its year. Its place among those of the same year gives the rest.
  const when = (e: Entry) => { const same = entries.filter((o) => o.year === e.year); return (e.year ?? 2000) + (same.indexOf(e) + 0.5) / same.length; };
  const here = at.map((e) => ({ e, x: x(map.box && e.lane === map.box.lane ? (map.box.a + map.box.b) / 2 : Math.min(when(e), map.end)) }));
  const button = (key: string) => ({
    className: 'universe', role: 'button', tabIndex: 0, 'aria-pressed': lane === key, 'aria-label': `Only ${lanes.find((l) => l.key === key)!.name}`, onClick: () => choose(key),
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(key); } },
  });
  const first = here[0]?.x;
  useEffect(() => { if (first && box.current) box.current.scrollLeft = first - box.current.clientWidth / 2; }, [first]);
  return (
    <div ref={box} className="map" tabIndex={0} role="region" aria-label="Map of the universes"><svg viewBox={`0 0 ${W} ${map.h}`} className={lane ? 'one' : undefined} role="group" aria-label={`The universes of ${page.name} through the years${at.length ? `. You are reading ${at.map((e) => e.title).join(' and ')}.` : ''}`}>
      {map.years.map((year, i) => <g key={year}><path d={`M${x(year)} 22V${map.h - 26}`} className="year" /><text x={x(year)} y={map.h - 8} textAnchor={i === 0 ? 'start' : i === map.years.length - 1 ? 'end' : 'middle'} className="tick-label">{year}</text></g>)}
      {map.box && <g {...button(map.box.lane)}><rect x={x(map.box.a)} y={map.box.y} width={x(map.box.b) - x(map.box.a)} height={map.box.h} rx="10" fill={color(map.box.lane)} /><text x={x((map.box.a + map.box.b) / 2)} y={map.box.y - 10} textAnchor="middle">{map.box.label}</text></g>}
      {map.cross.map(([a, b, year]) => <path key={a + b + year} d={`M${x(year)} ${map.Y[a]}V${map.Y[b]}`} className="cross" />)}
      {map.uni.map(([key, spans, labels]) => <g key={key} {...button(key)}>{spans.map(([a, b]) => <g key={a}><path d={`M${x(a)} ${map.Y[key]}H${x(b)}`} className="touch" /><path d={`M${x(a)} ${map.Y[key]}H${x(b)}`} stroke={color(key)} strokeWidth="9" strokeLinecap="round" strokeDasharray={apart(lanes.find((l) => l.key === key)!) ? '0 15' : undefined} /></g>)}
        {labels.map(([text, year, anchor, dy]) => <text key={text} x={x(year)} y={map.Y[key]! + dy} textAnchor={anchor}>{text}</text>)}</g>)}
      {here.map(({ e, x: spot }) => { const cross = `M${spot - 8} ${y(e.lane) - 8}l16 16m0 -16l-16 16`; return <g key={e.id} className="here" opacity={lane && ![e.lane, ...e.also].includes(lane) ? 0.22 : undefined}><path d={cross} /><path d={cross} /></g>; })}
    </svg></div>
  );
}

function Row({ entry: e, lanes, through, columns, here, open, onToggle, children }: { entry: Entry; lanes: Lane[]; through: string[]; columns: number; here: boolean; open: boolean; onToggle: () => void; children: ReactNode }) {
  const lane = (key: string) => lanes.find((l) => l.key === key)!;
  // Each line has a column of its own. Stories of other universes share one more, where each has a short piece of its own.
  const column = (key: string) => (through.includes(key) ? through.indexOf(key) : through.length);
  const left = (n: number) => `calc(var(--step) * ${n + 0.5})`;
  const stops = [e.lane, ...e.also];
  const ends = stops.map(column).sort((a, b) => a - b);
  return (
    <li id={`story-${e.id}`} className={`story${e.finished ? ' done' : ''}${e.passed ? ' passed' : ''}${here ? ' here' : ''}`} style={{ '--columns': columns } as CSSProperties}>
      <span className="gutter" aria-hidden="true">{through.filter((k) => !apart(lane(k))).map((k) => <i key={k} className="line" style={{ left: left(column(k)), background: lane(k).color }} />)}
        {[...stops].reverse().filter((k) => !through.includes(k) || apart(lane(k))).map((k) => <i key={k} className="line own" style={{ left: left(column(k)), background: lane(k).color }} />)}
        {ends.length > 1 && <i className="link-line" style={{ left: left(ends[0]!), width: `calc(var(--step) * ${ends.at(-1)! - ends[0]!})` }} />}
        {[...stops].reverse().map((k) => <i key={k} className="stop" style={{ left: left(column(k)), borderColor: lane(k).color, ...(e.finished && { background: lane(k).color }) }} />)}</span>
      <div className="body">
        <button className="head" aria-expanded={open} onClick={onToggle}>
          <b>{e.title}</b>
          {e.issues.map((line) => <span key={line} className="dim">{line}</span>)}
          <span className="count">{e.read}/{e.total}{(here || e.passed || e.sale) && <span className={here ? 'mine' : 'dim'}>{here ? 'Reading' : e.passed ? 'Skipped' : `On sale ${day(e.sale!)}`}</span>}</span>
          {e.read > 0 && !e.finished && <span className="progress"><i style={{ width: `${(e.read / e.total) * 100}%` }} /></span>}
        </button>
        {children}
      </div>
    </li>
  );
}

function StoryView({ id, entries, show, here, close, add, edit }: { id: string; entries: Entry[]; show: (id: string) => void; here: boolean; close: () => void; add: () => void; edit: (s: Story) => void }) {
  const { data: s, error } = useApi<Story>(`/api/timeline/story/${id}`);
  const { mark, unmark, guard } = useReads();
  const { say } = useShared();
  const [open, setOpen] = useState<number | null>(null);
  const [fixing, setFixing] = useState<number | null>(null);
  const left = s?.parts.map((p, part) => ({ entry: id, part, ...p })).filter((p) => p.missing && !p.tried) ?? [];
  const lookup = useLookup(left[0]);
  if (!s) return <Wait error={error} />;
  const several = s.parts.length > 1;
  const known: Shown[] = s.items.filter((i) => i.issue).map((i) => ({ id: i.issue!, number: i.number, title: '', coverDate: i.date, skipped: Number(i.skipped), hasCover: Number(i.hasCover), reads: Number(i.read > 0), series: s.parts[i.part]!.name }));
  const waiting = s.items.filter((i) => i.issue && !i.read && !i.skipped && i.out).map((i) => i.issue!);
  const read = s.items.filter((i) => i.read).map((i) => i.issue!);
  const lost = s.parts.map((p, part) => ({ ...p, part })).filter((p) => p.missing && p.tried);
  const patch = (body: object) => guard(() => write('PATCH', `/api/timeline/story/${id}`, body));
  // One status for each series, the same as in the library.
  const change = (body: object, label: string) => guard(async () => {
    const { undo } = await write<{ undo: unknown }>('PATCH', `/api/timeline/story/${id}`, body);
    say(label, () => guard(() => write('POST', '/api/timeline/restore', { status: undo })));
  });
  const series = [...new Map(s.parts.flatMap((p) => p.series ?? []).map((x) => [x.id, x])).values()];
  const alone = series.length === 1 && s.parts.every((p) => p.series);
  const suggest = (reading: boolean) => change({ reading }, reading ? `${s.title} is on top` : `${s.title} paused`);
  const line = (x: Status) => {
    const part = s.parts.findIndex((p) => p.series?.id === x.id), p = s.parts[part]!;
    const status = x.inLibrary ? seriesStatus(x) : null;
    const to = (hold: 'reading' | 'paused' | 'dropped', label: string) => change({ series: x.id, hold }, `${x.name}: ${label}`);
    const button = (icon: 'play' | 'pause' | 'drop', label: string, onClick: () => unknown, on?: boolean) => <button className={`button act pick-${icon}`} aria-pressed={on} aria-label={`${label}: ${x.name}`} title={label} onClick={onClick}><Icon name={icon} /></button>;
    return (
      <li key={x.id}><div><Link href={`/series/${x.id}`}>{x.name}{x.year ? ` (${x.year})` : ''}</Link>
        <span className="dim">{status ? STATUS[status] : 'Not in your library'} · {x.done} of {x.total} read{!p.fixed && <> · <button className="link" aria-label={`${p.name}: wrong series`} onClick={() => setFixing(part)}>wrong series?</button></>}</span></div>
        {status !== 'read' && <div className="row status" role="group" aria-label={x.name}>
          {/* Play stays where it is once pressed: a second click must not land on drop. */}
          {status && button('drop', status === 'dropped' ? 'Take back the drop' : 'Drop', () => (status === 'dropped' ? to('reading', 'reading') : to('dropped', 'dropped')), status === 'dropped')}
          {/* With one series, the buttons of the story do this. */}
          {alone ? null : status === 'reading' ? button('pause', 'Pause', () => to('paused', x.done ? 'paused' : 'back in To read')) : button('play', x.done ? 'Resume reading' : 'Start reading', () => to('reading', 'reading'))}</div>}</li>
    );
  };
  const pass = async (passed: boolean) => { await patch({ passed }); say(passed ? `${s.title} skipped` : `${s.title} is back`, () => patch({ passed: !passed })); };
  const remove = () => guard(async () => {
    close();
    const gone = s.own ? await write('DELETE', `/api/timeline/story/${id}`) : await write('PATCH', `/api/timeline/story/${id}`, { removed: true });
    say(`${s.title} removed from the timeline`, () => guard(() => (s.own ? write('POST', '/api/timeline/restore', gone) : write('PATCH', `/api/timeline/story/${id}`, { removed: false }))));
  });
  const near = (side: 'before' | 'after') => s[side].flatMap((x) => entries.find((e) => e.id === x) ?? []);
  const upTo = (index: number) => mark(known.slice(0, index + 1).filter((i, n) => !i.reads && (!i.skipped || n === index)).map((i) => i.id), 'Read up to here');
  return (
    <div className="inside">
      {s.about && <p>{s.about}</p>}
      {s.by && <p className="dim">By {s.by}</p>}
      {s.how && <p className="dim">{s.how}</p>}
      {s.coming && <p className="dim">#{s.coming[0]}: on sale {day(s.coming[1])}.</p>}
      <div className="row status">
        {here ? <IconButton icon="pause" label="Pause this story" onClick={() => suggest(false)} /> : (waiting.length > 0 || left.length > 0) && <IconButton icon="play" label="Read this story now" onClick={() => suggest(true)} />}
        {waiting.length > 0 ? <IconButton icon="check" label={waiting.length === 1 ? 'Mark the last one read' : 'Mark all read'} onClick={() => mark(waiting, `${s.title}: marked read`)} /> : read.length > 0 && <button className="button act pick-check" aria-pressed="true" aria-label="Mark all unread" title="Mark all unread" onClick={(e) => { if (e.detail < 2) void unmark(read, `${s.title}: marked unread`); }}><Icon name="check" /></button>}
        {(s.passed || s.items.some((i) => !i.read)) && <button className="button act pick-skip" aria-pressed={s.passed} aria-label={s.passed ? "Don't skip this story" : 'Skip this story'} title={s.passed ? "Don't skip this story" : 'Skip this story'} onClick={(e) => { if (e.detail < 2) void pass(!s.passed); }}><Icon name="skip" /></button>}
        <IconButton icon="plus" label="Add a story after this" onClick={add} />
        <IconButton icon="edit" label="Edit" onClick={() => edit(s)} />
        <IconButton icon="bin" label="Remove from the timeline" onClick={remove} />
      </div>
      {(near('before').length > 0 || near('after').length > 0) && <div className="parts">{(['before', 'after'] as const).map((side) => <div key={side}>{near(side).map((e) => (
        <button key={e.id} className={side} onClick={() => show(e.id)}><span className="dim">{side === 'before' ? 'Previous part' : 'Next part'}{e.finished ? ' · read' : e.read ? ` · ${e.read} of ${e.total} read` : e.passed ? ' · skipped' : ''}</span><b>{e.title}</b></button>))}</div>)}</div>}
      {series.length > 0 && (series.length > 4 ? <details className="lines"><summary>{series.length} series</summary><ul>{series.map(line)}</ul></details> : <ul className="lines">{series.map(line)}</ul>)}
      {lookup.error ? <div className="note row">{lookup.error}<button className="button" onClick={lookup.retry}>Try again</button></div> : left.length > 0 && <p className="dim" role="status">Looking up {left[0]!.name}{left.length > 1 ? `, then ${left.length - 1} more` : ''}…</p>}
      {lost.map((p) => <div key={p.part} className="note row"><span>{p.missing === p.numbers.split(', ').length || !p.series ? `${p.name} was not found.` : `${plural(p.missing, 'issue')} of ${p.name} not found.`}</span>{!p.fixed && <button className="button" onClick={() => setFixing(p.part)}>Choose the series</button>}</div>)}
      <div className="grid issues">{s.items.map((i, n) => {
        const name = s.parts[i.part]!.name;
        const label = called(name, i.number, s.items.filter((x) => x.part === i.part).length === 1);
        const issue = i.issue && known.find((k) => k.id === i.issue);
        return issue && i.out ? <IssueTile key={n} issue={label === name ? { ...issue, number: '[nn]', title: name } : issue} name={several ? name : undefined} onOpen={() => setOpen(known.indexOf(issue))} onToggle={() => i.read ? unmark([i.issue!], `${label} marked unread`) : mark([i.issue!], `${label} marked read`)} />
          : <div key={n} className="issue waiting"><Cover src={issue && i.hasCover ? issueCover(i.issue) : null} label={label} /><b>{several || label === name ? label : `#${i.number}`}</b><span className="dim">{!i.out && s.coming?.[0] === i.number ? day(s.coming[1]) : ''}</span></div>;
      })}</div>
      {open !== null && known[open] && <IssueViewer issues={known} index={open} go={setOpen} upTo={upTo} />}
      {fixing !== null && <Modal label="Choose the series" onClose={() => setFixing(null)}><div className="stack"><h2>Which series is {s.parts[fixing]!.name}?</h2>
        <SeriesPicker start={s.parts[fixing]!.name} pick={(found) => { const part = fixing; setFixing(null); void guard(async () => { await write('PUT', `/api/timeline/story/${id}/series`, { part, series: found.id }); say(`${s.parts[part]!.name} is ${found.name} (${found.year})`); }); }} />
        {s.parts[fixing]!.corrected && <button className="button" onClick={() => { const part = fixing; setFixing(null); void guard(() => write('PUT', `/api/timeline/story/${id}/series`, { part, series: null })); }}>Go back to the automatic choice</button>}</div></Modal>}
    </div>
  );
}

interface Found { id: number; name: string; year: number; yearEnd: number | null; publisher: string | null; count: number }
function SeriesPicker({ start = '', pick }: { start?: string; pick: (s: Found) => void }) {
  const [q, setQ] = useState(start);
  const input = useRef<HTMLInputElement>(null);
  const { data, error } = useApi<{ best: Found[]; more: Found[] }>(q ? `/api/search/comics?q=${encodeURIComponent(q.replace(/[’‘]/g, "'"))}&lang=en` : null);
  const search = () => setQ(input.current!.value.trim());
  const found = data && [...data.best, ...data.more].slice(0, 30);
  return (
    <div className="picker">
      <div className="search"><input ref={input} type="search" defaultValue={start} aria-label="Search a series" placeholder="Search a series" enterKeyHint="search" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} />
        <button type="button" aria-label="Search series" onClick={search}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg></button></div>
      {q && !found && <Wait error={error}>Searching…</Wait>}
      {found && !found.length && <Wait>No series under that name.</Wait>}
      {found && <ul>{found.map((s) => <li key={s.id}><button type="button" onClick={() => pick(s)}><b>{s.name}</b><span className="dim">{[s.year, plural(s.count, 'issue'), s.publisher].filter(Boolean).join(' · ')}</span></button></li>)}</ul>}
    </div>
  );
}

interface Chosen { /** Which part of the story it was. */ from?: number; series: number; name: string; year: number | null; numbers: string }
/** Adds a story of yours, or changes any story. */
function Editor({ publisher, page, after: follow, edit, onClose, done }: { publisher: Publisher; page: Page; after?: string; edit?: Story; onClose: () => void; done: (id: string) => void }) {
  const { say } = useShared();
  const [title, setTitle] = useState(edit?.title ?? '');
  const [about, setAbout] = useState(edit?.about ?? '');
  const [how, setHow] = useState(edit?.how ?? '');
  const [lane, setLane] = useState(edit?.lane ?? page.entries.find((e) => e.id === (follow ?? page.reading[0]?.entry))?.lane ?? (publisher === 'dc' ? 'p' : 'm'));
  const [after, setAfter] = useState<string | null>(edit ? (page.entries.find((e) => e.id === edit.own?.after)?.id ?? page.entries[page.entries.findIndex((e) => e.id === edit.id) - 1]?.id ?? '') : (follow ?? null));
  const [parts, setParts] = useState<Chosen[]>(edit ? edit.parts.map((p, from) => ({ from, series: p.series?.id ?? 0, name: p.name, year: p.year ?? p.series?.year ?? null, numbers: p.written })) : []);
  const [picking, setPicking] = useState(!edit);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: first } = useApi<Series>(parts[0]?.series ? `/api/series/${parts[0].series}` : null);
  // Without a choice of yours, it goes by when its first issue came out.
  const from = parts[0]?.numbers.trim().match(/^#?([^\s,;–+-]+)/)?.[1];
  const year = Number((first?.issues.find((i) => !from || i.number === from)?.coverDate ?? '').slice(0, 4)) || parts[0]?.year;
  const suggested = year ? (page.entries.findLast((e) => e.year && e.year <= year && !(edit && e.id === edit.id))?.id ?? '') : (page.reading[0]?.entry ?? '');
  const place = after ?? suggested;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!parts.length) return setError('Choose at least one series.');
    setBusy(true);
    const body = { title: title.trim() || parts[0]!.name, about, how, lane, after: place, parts: parts.map(({ from, series, numbers }) => ({ from, series, numbers })) };
    try {
      const { id } = await write<{ id: string }>(edit ? 'PUT' : 'POST', edit ? `/api/timeline/story/${edit.id}` : `/api/timeline/${publisher}`, body);
      say(edit ? `${body.title} saved` : `${body.title} is in the timeline`);
      done(id);
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };
  const original = async () => {
    setBusy(true);
    try {
      const gone = await write('DELETE', `/api/timeline/story/${edit!.id}`);
      say(`${edit!.title}: back to the original`, async () => { await write('POST', '/api/timeline/restore', gone); });
      done(edit!.id);
    } catch (problem) { setError((problem as Error).message); setBusy(false); }
  };
  return (
    <Modal label={edit ? 'Edit story' : 'Add a story'} onClose={onClose}>
      <form className="stack editor" onSubmit={submit}>
        <h2>{edit ? 'Edit story' : 'Add a story'}</h2>
        {parts.map((p, n) => <div key={n} className="chosen"><div><b>{p.name}{p.year ? ` (${p.year})` : ''}</b></div>
          <label>Issues<input value={p.numbers} placeholder="All of them, or 1-6, 8, 12+" onChange={(e) => setParts(parts.map((x, i) => (i === n ? { ...x, numbers: e.target.value } : x)))} /></label>
          <button type="button" className="button act" aria-label={`Take ${p.name} out`} title={`Take ${p.name} out`} onClick={() => { const rest = parts.filter((_, i) => i !== n); setParts(rest); if (!rest.length) setPicking(true); }}><Icon name="bin" /></button></div>)}
        {picking ? <SeriesPicker pick={(s) => { setParts([...parts, { series: s.id, name: s.name, year: s.year, numbers: '' }]); setPicking(false); setError(''); }} /> : <div><button type="button" className="button" onClick={() => setPicking(true)}>Add another series</button></div>}
        {parts.length > 0 && <>
          <label>Title<input value={title} maxLength={160} placeholder={parts[0]!.name} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>After<select value={place} onChange={(e) => setAfter(e.target.value)}><option value="">At the very start</option>{page.sections.map((s, n) => <optgroup key={n} label={s.title}>{page.entries.filter((e) => e.section === n && e.id !== edit?.id).map((e) => <option key={e.id} value={e.id}>{e.title}{e.year ? `, ${e.year}` : ''}</option>)}</optgroup>)}</select></label>
          <label>Universe<select value={lane} onChange={(e) => setLane(e.target.value)}>{page.lanes.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></label>
          <label>Note<input value={about} maxLength={2000} placeholder="Optional" onChange={(e) => setAbout(e.target.value)} /></label>
          {edit && !edit.own && <label>How to read it<input value={how} maxLength={2000} placeholder="Optional" onChange={(e) => setHow(e.target.value)} /></label>}
          {error && <p className="note" role="alert">{error}</p>}
          <div className="row"><button className="button dark" disabled={busy}>{busy ? 'Saving…' : edit ? 'Save' : 'Add to the timeline'}</button>{edit?.edited && <button type="button" className="button" disabled={busy} onClick={original}>Go back to the original</button>}</div></>}
      </form>
    </Modal>
  );
}

/** A line that grows, a universe branching off it, while a timeline is on its way. */
function Growing({ publisher }: { publisher: Publisher }) {
  return (
    <div className={`growing ${publisher}`} role="status">
      <svg viewBox="0 0 160 40" aria-hidden="true">
        <path d="M8 28H152M44 28C60 28 56 12 72 12H128" />
        {([[8, 28], [44, 28], [100, 12], [112, 28], [128, 12], [152, 28]] as const).map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="4" />)}
      </svg>
      <span className="said">Loading the timeline</span>
    </div>
  );
}

const PUBLISHERS: [Publisher, string, string, number][] = [['marvel', 'Marvel', marvelLogo, 70], ['dc', 'DC', dcLogo, 32]];

function PublisherSwitch({ publisher, onChange }: { publisher: Publisher; onChange: (p: Publisher) => void }) {
  return (
    <div className="pills publishers" role="group" aria-label="Publisher">
      {PUBLISHERS.map(([id, name, logo, width]) => (
        <button key={id} className={id} aria-pressed={id === publisher} aria-label={name} title={name} onClick={() => onChange(id)}><img src={logo} alt="" width={width} height={id === 'dc' ? 32 : 28} /></button>
      ))}
    </div>
  );
}
