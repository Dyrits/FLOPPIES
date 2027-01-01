import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import type { Bar, FoundSeries as Found, Known, Restored, Stats as Figures } from '../../server/contract.ts';
import { CHANGED, plural, type ShelfSeries, useApi, write } from './api.ts';
import { finder } from './find.ts';
import { Recommended } from './recommendations.tsx';
import { type Entry, type Page, startWith } from './timeline.tsx';
import { Cover, issueCover, Pills, useShared, Wait, wrappable } from './ui.tsx';

/** In the header of every page. */
export function SearchBox() {
  const [path, go] = useLocation();
  const q = new URLSearchParams(useSearch()).get('q') ?? '';
  const searching = path.startsWith('/search');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (searching && !q) input.current?.focus(); }, [searching, q]);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = input.current!.value.trim();
    if (text) go(`/search?q=${encodeURIComponent(text)}`);
  };
  return (
    <form className="search" role="search" onSubmit={submit}>
      <input ref={input} key={searching ? q : ''} type="search" enterKeyHint="search" defaultValue={searching ? q : ''} aria-label="Search comics" placeholder="Search comics" />
      <button aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg></button>
    </form>
  );
}

export function Search() {
  const q = new URLSearchParams(useSearch()).get('q') ?? '';
  return (
    <>
      <h1>{q ? `“${q}”` : 'Find a comic'}</h1>
      {!q && <p className="lede">Search for a series at the top of the page.</p>}
      <Recommended />
      {q && <Results key={q} q={q} />}
    </>
  );
}

const TITLE = { writers: 'Written by', artists: 'Drawn by', characters: 'With' };
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const creditedTo = (names: string, q: string) => names.split(/, | and /).some((n) => plain(n) === q || plain(n).endsWith(` ${q}`));
/** Series by title, and what you read and could read by someone or with a character. */
function Results({ q }: { q: string }) {
  const { data: known } = useApi<Known[]>(`/api/search/names?q=${encodeURIComponent(q)}`);
  const { data: marvel } = useApi<Page>('/api/timeline/marvel');
  const { data: dc } = useApi<Page>('/api/timeline/dc');
  const { data: valiant } = useApi<Page>('/api/timeline/valiant');
  const character = known?.find((k) => k.role === 'characters')?.name;
  const [by, about] = useMemo(() => {
    const pages = [marvel, dc, valiant].filter((p) => p !== undefined);
    const made = pages.flatMap((p) => p.entries.filter((e) => creditedTo(e.by.replace(/^By | and others$/g, ''), plain(q)) || e.issues.some((l) => creditedTo(/ by (.*?) #/.exec(l)?.[1] ?? '', plain(q)))).map((e) => ({ e, p })));
    return [made, character && !made.length ? pages.flatMap((p) => { const fits = finder(p.entries, p)(character); return p.entries.filter((_, i) => fits[i] === 2).map((e) => ({ e, p })); }) : []];
  }, [marvel, dc, valiant, q, character]);
  const read = (wanted: boolean) => known?.filter((k) => (k.role === 'characters') === wanted).map((k) => <section key={k.role + k.name}><h2>{TITLE[k.role]} {k.name}</h2><div className="rail">{k.series.map((s) =>
    <Link key={s.id} className="tile" href={`/series/${s.id}`}><Cover src={issueCover(s.issue)} label={s.name} /><b>{wrappable(s.name)}</b><span className="dim">{s.year}</span><span className="dim">{plural(s.n, 'issue')} read</span></Link>)}</div></section>);
  return <><MySeries q={q} />{read(false)}<Stories list={by} /><ComicResults q={q} known={Boolean(known?.length || by.length)} />{read(true)}<Stories list={about} /></>;
}
function Stories({ list }: { list: { e: Entry; p: Page }[] }) {
  const [, go] = useLocation();
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  return <section><h2>In the timeline</h2><ul className="stories">{(all ? list : list.slice(0, 5)).map(({ e, p }) => <li key={e.id}><button onClick={() => { startWith(e.id); go(`/timeline/${e.id.startsWith('own-') ? p.name.toLowerCase() : e.id.split('-')[0]}`); }}><b>{e.title}</b><span className="dim">{e.issues.slice(0, 2).join(', ')}{e.issues.length > 2 && ` and ${e.issues.length - 2} more`}</span><span className="dim">{e.read}/{e.total} read</span></button></li>)}</ul>
    {!all && list.length > 5 && <button className="button" onClick={() => setAll(true)}>Show all {list.length} stories</button>}</section>;
}

const matches = (q: string, ...fields: (string | null)[]) => {
  const text = plain(fields.filter(Boolean).join(' '));
  return plain(q).split(/\s+/).every((w) => text.includes(w));
};
function MySeries({ q }: { q: string }) {
  const { data } = useApi<ShelfSeries[]>('/api/series');
  const mine = (data ?? []).filter((s) => matches(q, s.name, s.publisher, String(s.year)));
  return mine.length ? <section><h2>In your library</h2><div className="rail">{mine.map((s) => <Link key={s.id} className="tile" href={`/series/${s.id}`}><Cover src={issueCover(s.coverId)} label={s.name} /><b>{wrappable(s.name)}</b><span className="dim">{s.done} of {s.total} read</span></Link>)}</div></section> : null;
}
type Language = 'en' | 'fr' | 'all';
function ComicResults({ q, known }: { q: string; known: boolean }) {
  const [language, setLanguage] = useState<Language>(() => (localStorage.getItem('language') as Language) || 'en');
  const { data, error } = useApi<{ best: Found[]; more: Found[] }>(`/api/search/comics?q=${encodeURIComponent(q)}&lang=${language === 'all' ? '' : language}`);
  const years = (s: Found) => s.yearEnd === s.year ? s.year : s.yearEnd ? `${s.year} to ${s.yearEnd}` : `since ${s.year}`;
  const { data: covers } = useApi<Record<number, number>>(`/api/search/covers?q=${encodeURIComponent(q)}`);
  const rows = (list: Found[]) => <div className="grid results">{list.map((s) => <Link key={s.id} className="tile" href={`/series/${s.id}`}><Cover src={issueCover(covers?.[s.id])} label={s.name} /><b>{wrappable(s.name)}</b>
    <span className="dim">{years(s)}</span><span className="dim">{[plural(s.count, 'issue'), s.publisher, language === 'all' && s.language].filter(Boolean).join(' · ')}</span>{s.inLibrary && <span className="mine">In your library</span>}</Link>)}</div>;
  // The name of someone is rarely a title too.
  if (known && data && !data.best.length && !data.more.length) return null;
  return <>
    <div className="bar"><Pills label="Language" value={language} onChange={(l) => { setLanguage(l); localStorage.setItem('language', l); }} options={[['en', 'English'], ['fr', 'French'], ['all', 'Any language']]} /></div>
    {!data ? <Wait error={error}>Searching…</Wait> : !data.best.length && !data.more.length ? <Wait>No series under that name. Try fewer words, or another language. Omnibuses and trades are left out: search for the series they collect.</Wait>
      : !data.best.length ? <section><h2>Series</h2>{rows(data.more)}</section>
        : <section><h2>Series</h2>{rows(data.best)}{data.more.length > 0 && <details key={q + language} className="more"><summary className="button">{data.more.length} more with a similar title</summary>{rows(data.more)}</details>}</section>}</>;
}

/** Brings back what an export holds. */
function Restore() {
  const { say } = useShared();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const restore = async (file: File) => {
    setBusy(true);
    try {
      // What isn't JSON is no export either: the server says so.
      const data: unknown = await file.text().then(JSON.parse).catch(() => ({}));
      const { series, reads, skips, stories } = await write<Restored>('POST', '/api/restore', data);
      const added = [series && `${series} series`, reads && plural(reads, 'reading'), skips && plural(skips, 'skip'), stories && `${stories} ${stories === 1 ? 'story' : 'stories'}`].filter(Boolean);
      say(added.length ? `Restored ${added.join(', ')}` : 'You already have everything in that file.');
    } catch (error) {
      say((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return <>
    <button className="button" disabled={busy} title="Adds what the file holds. Nothing is removed." onClick={() => input.current!.click()}>{busy ? 'Restoring…' : 'Restore from a file'}</button>
    <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void restore(file); }} />
  </>;
}

export function Stats() {
  const { data, error } = useApi<Figures>('/api/stats');
  // Names come in on their own.
  const waiting = data ? data.all - data.known : 0;
  const known = data?.known;
  useEffect(() => {
    if (!waiting) return;
    // Less and less often while nothing arrives, and not in a tab nobody is looking at.
    let delay = 15_000;
    let timer = setTimeout(function again() {
      if (!document.hidden) {
        dispatchEvent(new Event(CHANGED));
        delay = Math.min(delay * 2, 5 * 60_000);
      }
      timer = setTimeout(again, delay);
    }, delay);
    return () => clearTimeout(timer);
  }, [waiting, known]);
  if (!data) return <Wait error={error} />;
  const bars = (title: string, list: Bar[], href?: (b: Bar) => string) => <section key={title}><h2>{title}</h2>{list.length ? <ul className="bars">{list.map((b) => <li key={b.id ?? b.label}>{href ? <Link href={href(b)}>{b.label}</Link> : <span>{b.label}</span>}<span><i style={{ width: `${(b.n / list[0]!.n) * 85}%` }} />{b.n}</span></li>)}</ul> : <p className="dim">Nothing yet.</p>}</section>;
  const search = (b: Bar) => `/search?q=${encodeURIComponent(b.label)}`;
  return (
    <>
      <h1 className="heard">Statistics</h1>
      <div className="figures"><p><b>{data.issues}</b>{data.issues === 1 ? 'issue' : 'issues'}</p></div>
      <div className="columns">{bars('Most-read series', data.series, (b) => `/series/${b.id}`)}{bars('Most-read publishers', data.publishers)}
        {bars('Most-seen characters', data.characters, search)}{bars('Most-read writers', data.writers, search)}{bars('Most-read artists', data.artists, search)}</div>
      {waiting > 0 && <p className="dim" role="status">Characters, writers and artists are based on {data.known} of {data.all} issues. The rest is being fetched{data.quick ? ', about ten a minute' : ' a few at a time'}, even with this page closed.</p>}
      <div className="row foot"><a className="button" href="/api/export" download>Export everything</a><Restore /></div>
    </>
  );
}
