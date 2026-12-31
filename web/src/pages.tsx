import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { CHANGED, plural, type ShelfSeries, useApi } from './api.ts';
import { lookFor } from './timeline.tsx';
import { Cover, issueCover, Pills, Wait } from './ui.tsx';

interface Found { id: number; name: string; year: number; yearEnd: number | null; publisher: string | null; language: string; count: number; inLibrary: boolean }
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
      {q && <><MySeries q={q} /><ComicResults q={q} /></>}
    </>
  );
}

const matches = (q: string, ...fields: (string | null)[]) => {
  const simple = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const text = simple(fields.filter(Boolean).join(' '));
  return simple(q).split(/\s+/).every((w) => text.includes(w));
};
function MySeries({ q }: { q: string }) {
  const { data } = useApi<ShelfSeries[]>('/api/series');
  const mine = (data ?? []).filter((s) => matches(q, s.name, s.publisher, String(s.year)));
  return mine.length ? <section><h2>In your library</h2><div className="rail">{mine.map((s) => <Link key={s.id} className="tile" href={`/series/${s.id}`}><Cover src={issueCover(s.coverId)} label={s.name} /><b>{s.name}</b><span className="dim">{s.done} of {s.total} read</span></Link>)}</div></section> : null;
}
type Language = 'en' | 'fr' | 'all';
function ComicResults({ q }: { q: string }) {
  const [language, setLanguage] = useState<Language>(() => (localStorage.getItem('language') as Language) || 'en');
  const { data, error } = useApi<{ best: Found[]; more: Found[] }>(`/api/search/comics?q=${encodeURIComponent(q)}&lang=${language === 'all' ? '' : language}`);
  const years = (s: Found) => s.yearEnd === s.year ? s.year : s.yearEnd ? `${s.year} to ${s.yearEnd}` : `since ${s.year}`;
  const { data: covers } = useApi<Record<number, number>>(`/api/search/covers?q=${encodeURIComponent(q)}`);
  const rows = (list: Found[]) => <div className="grid results">{list.map((s) => <Link key={s.id} className="tile" href={`/series/${s.id}`}><Cover src={issueCover(covers?.[s.id])} label={s.name} /><b>{s.name}</b>
    <span className="dim">{years(s)}</span><span className="dim">{[plural(s.count, 'issue'), s.publisher, language === 'all' && s.language].filter(Boolean).join(' · ')}</span>{s.inLibrary && <span className="mine">In your library</span>}</Link>)}</div>;
  return <>
    <div className="bar"><Pills label="Language" value={language} onChange={(l) => { setLanguage(l); localStorage.setItem('language', l); }} options={[['en', 'English'], ['fr', 'French'], ['all', 'Any language']]} /></div>
    {!data ? <Wait error={error}>Searching…</Wait> : !data.best.length && !data.more.length ? <Wait>No series under that name. Try fewer words, or another language. Omnibuses and trades are left out: search for the series they collect.</Wait>
      : !data.best.length ? <section><h2>Series</h2>{rows(data.more)}</section>
        : <section><h2>Series</h2>{rows(data.best)}{data.more.length > 0 && <details key={q + language} className="more"><summary className="button">{data.more.length} more with a similar title</summary>{rows(data.more)}</details>}</section>}</>;
}

type Bar = { label: string; n: number };
export function Stats() {
  const { data, error } = useApi<{ issues: number; series: Bar[]; publishers: Bar[]; characters: Bar[]; writers: Bar[]; artists: Bar[]; known: number; all: number }>('/api/stats');
  const [, go] = useLocation();
  // Names come in on their own.
  const waiting = data ? data.all - data.known : 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => dispatchEvent(new Event(CHANGED)), 15_000);
    return () => clearInterval(timer);
  }, [waiting]);
  if (!data) return <Wait error={error} />;
  const bars = (title: string, list: Bar[], open?: (name: string) => void) => <section key={title}><h2>{title}</h2>{list.length ? <ul className="bars">{list.map((b) => <li key={b.label}>{open ? <button className="link" title={`${b.label} in the timeline`} onClick={() => open(b.label)}>{b.label}</button> : <span>{b.label}</span>}<span><i style={{ width: `${(b.n / list[0]!.n) * 85}%` }} />{b.n}</span></li>)}</ul> : <p className="dim">Nothing yet.</p>}</section>;
  return (
    <>
      <h1>Statistics</h1>
      <div className="figures"><p><b>{data.issues}</b>{data.issues === 1 ? 'issue' : 'issues'}</p></div>
      <div className="columns">{bars('Most-read series', data.series)}{bars('Most-read publishers', data.publishers)}
        {bars('Most-seen characters', data.characters)}{bars('Most-read writers', data.writers, (name) => { lookFor(name); go('/timeline'); })}{bars('Most-read artists', data.artists)}</div>
      {waiting > 0 && <p className="dim" role="status">Characters, writers and artists are based on {data.known} of {data.all} issues. The rest is being fetched, about ten a minute, even with this page closed.</p>}
      <p className="foot"><a className="button" href="/api/export" download>Export everything</a></p>
    </>
  );
}
