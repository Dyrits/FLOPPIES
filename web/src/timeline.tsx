import { useEffect, useMemo, useState } from 'react';
import { Redirect, useLocation, useParams } from 'wouter';
import type { NextIssue as Next, Publisher, ReadingCard as Card, StoryDetails as Story, TimelinePage as Page, TimelineStory as Entry } from '../../server/contract.ts';
import { useApi, write } from './api.ts';
import { finder } from './find.ts';
import { Cover, Icon, IconButton, issueCover, useGuard, useReads, Wait, wrappable } from './ui.tsx';
import { Editor } from './timeline/editor.tsx';
import { PUBLISHERS, PublisherSwitch } from './timeline/publishers.tsx';
import { called, useLookup } from './timeline/shared.ts';
import { StoryView } from './timeline/story.tsx';
import { Rails, Row } from './timeline/universes.tsx';

export type { Entry, Page };
const remember = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private window */ } };
const recall = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };

const known = (id: string | null | undefined) => PUBLISHERS.find(([p]) => p === id)?.[0];

let wanted = '';
/** The story the timeline opens with, when you come from another page. */
export const startWith = (story: string) => { wanted = story; };

export function Timeline() {
  const { publisher } = useParams<{ publisher?: string }>();
  const last = known(recall('timeline')) ?? 'marvel';
  // A search goes along from one publisher to the other. A universe belongs to one of them.
  const [find, setFind] = useState<Find>({ text: '', lane: null });
  const kept = recall('timeline-only');
  const [only, setOnly] = useState<Only>(kept === 'left' || kept === 'read' ? kept : 'all');
  const [, go] = useLocation();
  const chosen = known(publisher);
  if (!chosen) return <Redirect to={`/timeline/${last}`} replace />;
  return (
    <>
      <div className="bar first"><h1>Timeline</h1></div>
      <PublisherSwitch publisher={chosen} onChange={(p) => go(`/timeline/${p}`)} />
      <Universe key={chosen} publisher={chosen} find={find.lane && find.of !== chosen ? { text: '', lane: null } : find} setFind={(f) => setFind({ ...f, of: chosen })} only={only} setOnly={(o) => { setOnly(o); remember('timeline-only', o); }} />
    </>
  );
}

const bring = (selector: string, block: 'start' | 'nearest' = 'start') => setTimeout(() => document.querySelector(selector)?.scrollIntoView({ block, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 60);

/** Every story, those left to read, or those you have read. A story you skip is in neither. */
type Only = 'all' | 'left' | 'read';
/** What the list is narrowed down to: some words, or one universe, whose name is then the text. */
interface Find { text: string; lane: string | null; of?: Publisher }
/** The story being added or edited. */
type Adding = { edit?: Story } | null;
function useFound(page: Page | undefined, text: string) {
  const search = useMemo(() => (page ? finder(page.entries, page) : null), [page]);
  return useMemo(() => (search && text.trim() ? search(text) : null), [search, text]);
}

/** How many stories of another publisher match what you typed. */
function useElsewhere(publisher: Publisher, typed: string) {
  const { data } = useApi<Page>(typed.trim() ? `/api/timeline/${publisher}` : null);
  return { publisher, name: data?.name, count: useFound(data, typed)?.filter((n) => n === 2).length ?? 0 };
}

function Universe({ publisher, find, setFind, only, setOnly }: { publisher: Publisher; find: Find; setFind: (f: Find) => void; only: Only; setOnly: (o: Only) => void }) {
  const [, go] = useLocation();
  const { data: page, error } = useApi<Page>(`/api/timeline/${publisher}`);
  useEffect(() => remember('timeline', publisher), [publisher]);
  const [open, setOpen] = useState<Set<number> | null>(null);
  const [story, setStory] = useState<string | null>(null);
  const [adding, setAdding] = useState<Adding>(null);
  const [first, second] = PUBLISHERS.map(([p]) => p).filter((p) => p !== publisher);
  const typed = find.lane ? '' : find.text;
  const on = Boolean(find.lane || typed.trim());
  const fits = useFound(page, typed);
  const there = [useElsewhere(first!, typed), useElsewhere(second!, typed)].filter((o) => o.count > 0);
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
          <p role="status">{shown.length ? `${shown.length} ${shown.length === 1 ? 'story' : 'stories'}` : !found.length ? 'No story matches' : only === 'read' ? 'None read yet' : 'Nothing left to read here'}</p>
          <IconButton icon="plus" label="Add a story" onClick={() => setAdding({})} /></div>
        {((sure > 0 && maybe > 0) || there.length > 0) && <p className="dim">
          {sure > 0 && maybe > 0 && <button className="link" onClick={() => setWide(!wide)}>{wide ? 'Hide those that only mention it' : `Show ${maybe} more that mention${maybe === 1 ? 's' : ''} it`}</button>}
          {there.map((o) => <button key={o.publisher} className="link" onClick={() => go(`/timeline/${o.publisher}`)}>{o.count} in {o.name}</button>)}</p>}</div>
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
                {story === e.id && <StoryView key={e.id} id={e.id} entries={page.entries} show={show} here={active.has(e.id)} close={() => setStory(null)} edit={(x) => setAdding({ edit: x })} />}</Row>)}</ol></>}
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
  const guard = useGuard();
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
      <div><p className="kicker">{kicker}</p><h2>{wrappable(label)}</h2>
        <p><button className="link" onClick={() => show(now.entry)}>{now.title}</button></p>
        {now.read > 0 && <span className="progress" title={`${now.read} of ${now.total} read`}><i style={{ width: `${(now.read / now.total) * 100}%` }} /></span>}
        {now.issue ? <div className="row status"><IconButton icon="check" label={`Mark ${label} read`} onClick={() => mark([now.issue!], `${label} marked read`)} /><IconButton icon="skip" label={`Skip ${label}`} onClick={() => skip(now.issue!, true, `${label} skipped`)} /></div>
          : now.tried ? <div className="row"><button className="button" onClick={() => show(now.entry)}>Choose the series</button></div> : !failed && <p>Looking up the issue…</p>}</div>
      {then.length > 0 && <div className="then"><p className="kicker">Then</p><div className="rail">{then.map((n) => <button key={`${n.entry}/${n.part}/${n.number}`} className="pick" onClick={() => show(n.entry)}><Cover src={n.hasCover ? issueCover(n.issue) : null} label={called(n.name, n.number)} /><b>{wrappable(called(n.name, n.number))}</b></button>)}</div></div>}
    </div>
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
