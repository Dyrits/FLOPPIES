import { useEffect, useState } from 'react';
import { Link, Redirect, useParams } from 'wouter';
import type { NewIssue, Synopsis } from '../../server/contract.ts';
import { call, type Details, format, type Issue, named, num, plural, type Series, seriesStatus, type ShelfSeries, STATUS, type Status, useApi, write } from './api.ts';
import { Recommended } from './recommendations.tsx';
import { Cover, Icon, IconButton, issueCover, Modal, Row, StatusButtons, upToRefs, useGuard, useReads, useRowStack, useShared, Wait, wrappable } from './ui.tsx';

const titled = (s: { name: string; year: number | null }) => (s.year ? `${s.name} (${s.year})` : s.name);
const SHELF_ORDER: Status[] = ['reading', 'paused', 'want', 'read', 'dropped'];
const SHELF_SORTS: [string, 'calendar' | 'az' | 'percent', ((a: ShelfSeries, b: ShelfSeries) => number)?][] = [
  ['latest activity', 'calendar'],
  ['title', 'az', (a, b) => a.name.localeCompare(b.name)],
  ['closest to done', 'percent', (a, b) => (a.total - a.done - a.skipped || 1e9) - (b.total - b.done - b.skipped || 1e9)],
];

export function Library() {
  const { data, error } = useApi<ShelfSeries[]>('/api/series');
  const { mark, skip } = useReads();
  const stack = useRowStack<{ sort: number }>('shelves', { ready: Boolean(data?.length) });
  const [sort, setSort] = useState(stack.initial?.sort ?? 0);
  if (!data) return <Wait error={error} />;
  if (!data.length) return (
    <section className="empty"><h1>Comics, issue by issue</h1>
      <p className="lede">Find a series and tick the issues you have read. Which edition you read them in never matters.</p>
      <Link className="button dark" href="/search">Find a comic</Link></section>
  );
  const [by, icon, compare] = SHELF_SORTS[sort]!;
  const nextSort = (sort + 1) % SHELF_SORTS.length;
  const hint = `Sorted by ${by}. Sort by ${SHELF_SORTS[nextSort]![0]}`;
  const list = compare ? [...data].sort(compare) : data;
  return (
    <>
      <NewIssues />
      <div className="bar library">
        <div>
          <h1 className="heard">Library</h1>
          <h2>Shelves</h2>
          <p className="lede">{plural(data.reduce((n, s) => n + s.done, 0), 'issue')} read across {data.length} series.</p>
        </div>
        <button className="button act" aria-label={hint} title={hint} onClick={() => setSort(nextSort)}><Icon name={icon} /></button>
      </div>
      {SHELF_ORDER.map((status) => {
        const row = list.filter((i) => seriesStatus(i) === status);
        if (!row.length) return null;
        return (
          <Row key={status} spot={status} title={STATUS[status]} label={STATUS[status]} {...stack.rowProps(status)}>
            {row.map((s) => {
              // In the Reading row, the cover is the issue to read next.
              const next = seriesStatus(s) === 'reading' && s.nextId ? s.nextId : null;
              return (
                <div key={s.id} className="cell" onClickCapture={(e) => { if ((e.target as Element).closest('a')) stack.capture(status, e.currentTarget.closest('section')!, { sort }); }}>
                  <div className="tile"><Link href={`/series/${s.id}`}><Cover src={issueCover(next ?? s.coverId)} label={s.name} />
                    <span className="progress"><i style={{ width: `${(s.done / (s.total || 1)) * 100}%` }} /></span><b>{wrappable(titled(s))}</b></Link>
                    <span className="dim">{s.done} of {s.total}</span>
                    {next && <span className="dim">Next: {num(s.nextNumber!) || 'one issue'}</span>}
                    {next && <span className="row status"><IconButton icon="check" label={`Mark ${named(s.name, s.nextNumber!)} read`} onClick={() => mark([next], `${named(s.name, s.nextNumber!)} marked read`)} />
                      <IconButton icon="skip" label={`Skip ${named(s.name, s.nextNumber!)}`} onClick={() => skip(next, true, `${named(s.name, s.nextNumber!)} skipped`)} /></span>}</div>
                </div>
              );
            })}
          </Row>
        );
      })}
    </>
  );
}

/** An issue with the name of its series, for lists that mix several. */
export type Shown = Pick<Issue, 'id' | 'number' | 'title' | 'coverDate' | 'skipped' | 'hasCover' | 'reads'> & { series: string };
export function IssueTile({ issue, name, onOpen, onToggle }: { issue: Omit<Shown, 'series'>; name?: string; onOpen: () => void; onToggle: () => void }) {
  const label = [name, num(issue.number)].filter(Boolean).join(' ') || issue.title || 'Issue';
  return (
    <div className={`issue${issue.reads ? ' read' : issue.skipped ? ' skipped' : ''}`}>
      <button className="open" onClick={onOpen} aria-label={`Open ${label}`}><Cover src={issue.hasCover ? issueCover(issue.id) : null} label={label} /></button>
      <button className="tick" aria-pressed={Boolean(issue.reads)} aria-label={`${label} read${issue.skipped && !issue.reads ? ' (skipped)' : ''}`} onClick={onToggle}>{issue.skipped && !issue.reads ? <Icon name="skip" /> : <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10.5l3.6 3.6 7.4-8" /></svg>}</button>
      <b>{wrappable(label)}</b><span className="dim">{issue.coverDate && format(issue.coverDate, { month: 'short', year: 'numeric' })}</span>
    </div>
  );
}

export function SeriesPage() {
  const { id } = useParams<{ id: string }>();
  const { data: series, error } = useApi<Series>(`/api/series/${id}`);
  const { mark, unmark } = useReads();
  const guard = useGuard();
  const { say } = useShared();
  const [open, setOpen] = useState<number | null>(null);
  const [hideRead, setHideRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data: opening } = useApi<Synopsis>(series && !series.description ? `/api/series/${series.id}/synopsis` : null);
  /** The series whose synopsis is unfolded: another one starts folded again. */
  const [told, setTold] = useState<number | null>(null);
  if (!series) return <Wait error={error}>Getting every issue. A long run can take a few seconds.</Wait>;
  // The series moved to Metron's copy of it.
  if (series.id !== Number(id)) return <Redirect to={`/series/${series.id}${location.search}`} replace />;
  const { issues } = series;
  const done = issues.filter((i) => i.reads).length;
  const skipped = issues.filter((i) => i.skipped && !i.reads).length;
  const patch = (body: object) => guard(() => write('PATCH', `/api/series/${id}`, body));
  const upTo = (index: number) => mark(upToRefs(issues, index), `Read up to ${num(issues[index]!.number) || 'here'}`);
  const status = seriesStatus({ hold: series.hold, done, total: issues.length, skipped });
  const synopsis = series.description || opening?.text;
  const unfolded = Boolean(synopsis) && told === series.id;
  const remove = () => guard(async () => {
    await write('PATCH', `/api/series/${id}`, { inLibrary: false });
    say(done ? `${series.name} removed. What you read still counts in your stats.` : `${series.name} removed`, () => patch({ inLibrary: true }));
  });
  const waiting = issues.filter((i) => !i.reads && !i.skipped).map((i) => i.id);
  const all = () => waiting.length || !done ? mark(waiting, `${series.name}: every issue marked read`)
    : unmark(issues.filter((i) => i.reads).map((i) => i.id), `${series.name}: every issue marked unread`);
  return (
    <>
      <header className="hero">
        {issues[0]?.hasCover ? <img className="glow" src={issueCover(issues[0].id)!} alt="" /> : null}
        <Cover src={issueCover(issues[0]?.id)} label={series.name} />
        <div><h1>{series.name}</h1>
          <p>{[series.publisher, series.year && (series.yearEnd && series.yearEnd !== series.year ? `${series.year} to ${series.yearEnd}` : series.year), series.type].filter(Boolean).join(' · ')}</p>
          <span className="progress"><i style={{ width: `${(done / (issues.length || 1)) * 100}%` }} /></span>
          <p>{series.inLibrary ? `${STATUS[status]} · ` : ''}<b>{done} of {plural(issues.length, 'issue')}</b> read{skipped ? `, ${skipped} skipped` : ''}</p>
          <div className="row">
            {series.inLibrary ? <StatusButtons status={status} label={STATUS[status]} set={(hold) => patch({ hold })} remove={remove}
              check={status === 'read' ? ['Take back Wrapped', () => patch({ hold: 'reading' })] : ['Wrap up', () => patch({ hold: 'wrapped' })]} />
              : <IconButton icon="plus" label="Add to library" onClick={() => patch({ inLibrary: true })} />}
            {synopsis && <button className="button act tell" aria-expanded={unfolded} aria-label="Synopsis" title="Synopsis" onClick={() => setTold(unfolded ? null : series.id)}><Icon name="info" /></button>}
          </div></div>
        {unfolded && <section className="synopsis"><p>{synopsis}</p>{!series.description && <small>Synopsis of {num(opening!.number) || 'the first issue'}</small>}</section>}
      </header>
      <Recommended />
      <div className="bar"><div className="row">
        <button className="button" aria-pressed={hideRead} onClick={() => setHideRead(!hideRead)}>{hideRead ? 'Show all' : 'Hide read'}</button>
        {(waiting.length > 0 || done > 0) && <button className="button" onClick={(e) => { if (e.detail < 2) all(); }}>{waiting.length ? 'Mark all read' : 'Mark all unread'}</button>}</div></div>
      <div className="grid issues">{issues.map((issue, index) => hideRead && issue.reads ? null : (
        <IssueTile key={issue.id} issue={issue} onOpen={() => setOpen(index)} onToggle={() => issue.reads ? unmark([issue.id], `${num(issue.number) || series.name} marked unread`) : mark([issue.id], `${num(issue.number) || series.name} marked read`)} />))}</div>
      <div className="row foot"><button className="button" disabled={busy} onClick={() => { setBusy(true); guard(() => write('POST', `/api/series/${id}/refresh`)).finally(() => setBusy(false)); }}>{busy ? 'Checking…' : 'Check for new issues'}</button></div>
      {open !== null && issues[open] && <IssueViewer issues={issues.map((i) => ({ ...i, series: series.name }))} index={open} go={setOpen} upTo={upTo} />}
    </>
  );
}

export function IssueViewer({ issues, index, go, upTo }: { issues: Shown[]; index: number; go: (i: number | null) => void; upTo: (i: number) => void }) {
  const issue = issues[index]!;
  const series = { name: issue.series };
  const [details, setDetails] = useState<{ id: number; data?: Details; error?: string }>();
  const { mark, unmark, skip } = useReads();
  const last = issues.length - 1;
  // Wait a moment, so flipping quickly through a run doesn't spend a request on every issue passed.
  useEffect(() => {
    let stopped = false;
    const timer = setTimeout(() => call<Details>('GET', `/api/issues/${issue.id}`).then((data) => stopped || setDetails({ id: issue.id, data }), (e: Error) => stopped || setDetails({ id: issue.id, error: e.message })), 350);
    return () => { stopped = true; clearTimeout(timer); };
  }, [issue.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches('select, input, textarea')) return;
      if (e.key === 'ArrowLeft' && index > 0) go(index - 1);
      if (e.key === 'ArrowRight' && index < last) go(index + 1);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [index, last, go]);
  const d = details?.id === issue.id ? details : undefined;
  const short = num(issue.number) || series.name;
  const readLabel = issue.reads ? 'Mark unread' : 'Mark read';
  const skipLabel = issue.skipped ? "Don't skip" : 'Skip';
  return (
    <Modal label={named(series.name, issue.number)} onClose={() => go(null)}>
      <div className="viewer"><Cover src={issue.hasCover ? issueCover(issue.id) : null} label={named(series.name, issue.number)} />
        <div className="stack"><div><h2>{named(series.name, issue.number)}</h2><p className="dim">{[d?.data?.stories.join(' / '), issue.coverDate && format(issue.coverDate, { month: 'long', year: 'numeric' }), d?.data?.pages && plural(d.data.pages, 'page')].filter(Boolean).join(' · ')}</p></div>
          <div className="row status">
            {/* Filled in once read, and pressing it again takes that back. A double click must not do both. */}
            <button className="button act pick-check" aria-pressed={issue.reads > 0} aria-label={readLabel} title={readLabel}
              onClick={(e) => { if (e.detail < 2) void (issue.reads ? unmark([issue.id], `${short} marked unread`) : mark([issue.id], `${short} marked read`)); }}><Icon name="check" /></button>
            <IconButton icon="upto" label="Read up to here" onClick={() => upTo(index)} />
            {!issue.reads && <button className="button act pick-skip" aria-pressed={Boolean(issue.skipped)} aria-label={skipLabel} title={skipLabel}
              onClick={(e) => { if (e.detail < 2) void skip(issue.id, !issue.skipped, `${named(series.name, issue.number)} ${issue.skipped ? 'is no longer skipped' : 'skipped'}`); }}><Icon name="skip" /></button>}</div>
          {issue.reads > 1 && <span className="dim">Read {issue.reads} times</span>}
          {!d ? <p className="dim">Getting the credits…</p> : d.error ? <p className="dim">{d.error}</p> : <>
            {(d.data!.synopsis || d.data!.characters) && <details><summary>Story and characters (may contain spoilers)</summary>{d.data!.synopsis && <p>{d.data!.synopsis}</p>}{d.data!.characters && <p className="dim">{d.data!.characters}</p>}</details>}
            <dl>{d.data!.credits.map((c) => <div key={c.name}><dt>{c.name}</dt><dd>{c.roles.join(', ')}</dd></div>)}</dl>{!d.data!.credits.length && <p className="dim">No credits recorded yet.</p>}</>}
          {d?.data && <a className="dim" href={d.data.link} target="_blank" rel="noreferrer">See it on {d.data.from}</a>}
          {/* Not IconButton: quick clicks must each turn a page. */}
          <div className="row status"><button className="button act" aria-label="Previous" title="Previous" disabled={!index} onClick={() => go(index - 1)}><Icon name="prev" /></button>
            <button className="button act" aria-label="Next" title="Next" disabled={index === last} onClick={() => go(index + 1)}><Icon name="next" /></button></div>
        </div></div>
    </Modal>
  );
}

/** Monday, Sunday and ISO week name, some weeks from now. */
const week = (offset: number) => {
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + offset * 7);
  const day = (n: number) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + n);
  // An ISO week belongs to the year of its Thursday.
  const thursday = day(3);
  const number = 1 + Math.floor(Math.round((thursday.getTime() - new Date(thursday.getFullYear(), 0, 1).getTime()) / 86_400_000) / 7);
  return { from: monday, to: day(6), name: `${thursday.getFullYear()}-W${String(number).padStart(2, '0')}` };
};
/** What comes out in a week, as a row of the library. */
function NewIssues() {
  const [offset, setOffset] = useState(0);
  const { from, to, name } = week(offset);
  const { data, error } = useApi<NewIssue[]>(`/api/new?week=${name}`);
  const show = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return (
    <section className={`new${data || error ? '' : ' loading'}`}>
      <div className="bar"><h2>{offset === 0 ? 'New this week' : 'New issues'} <span className="dim">{show(from)} to {show(to)}</span></h2>
        <div className="row">{([['Earlier', 'earlier', -1], ['Later', 'later', 1]] as const).map(([label, icon, step]) =>
          <button key={icon} className="button act" aria-label={label} title={label} onClick={() => setOffset(offset + step)}><Icon name={icon} /></button>)}</div></div>
      {!data ? <Wait error={error} /> : !data.length ? <Wait>No issues recorded for this week yet. Volunteers add them, often a few days after release.</Wait> : <div className="rail" key={name}>{data.map((i) => (
        <Link key={i.id} className="tile" href={`/series/${i.seriesId}`}><Cover src={i.hasCover ? issueCover(i.id) : null} label={named(i.name, i.number)} /><b>{wrappable(named(i.name, i.number))}</b>{i.mine && <span className="mine">In your library</span>}</Link>))}</div>}
    </section>
  );
}
