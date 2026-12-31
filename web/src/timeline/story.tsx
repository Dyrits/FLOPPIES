import { useState } from 'react';
import { Link } from 'wouter';
import type { SeriesProgress, StoryDetails as Story, TimelineStory as Entry } from '../../../server/contract.ts';
import { plural, seriesStatus, STATUS, useApi, write } from '../api.ts';
import { IssueTile, IssueViewer, type Shown } from '../comics.tsx';
import { Cover, Icon, IconButton, issueCover, Modal, useGuard, useReads, useShared, Wait, wrappable } from '../ui.tsx';
import { SeriesPicker } from './editor.tsx';
import { day, called, useLookup } from './shared.ts';

export function StoryView({ id, entries, show, here, close, edit }: { id: string; entries: Entry[]; show: (id: string) => void; here: boolean; close: () => void; edit: (s: Story) => void }) {
  const { data: s, error } = useApi<Story>(`/api/timeline/story/${id}`);
  const { mark, unmark } = useReads();
  const guard = useGuard();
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
  const out = series.filter((x) => !x.inLibrary);
  const collect = () => change({ library: true }, `${out.length === 1 ? out[0]!.name : `${out.length} series`} added to your library`);
  const suggest = (reading: boolean) => change({ reading }, reading ? `${s.title} is on top` : `${s.title} paused`);
  const line = (x: SeriesProgress) => {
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
  const pass = (passed: boolean) => guard(async () => {
    await write('PATCH', `/api/timeline/story/${id}`, { passed });
    say(passed ? `${s.title} skipped` : `${s.title} is back`, () => patch({ passed: !passed }));
  });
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
        {out.length > 0 && <IconButton icon="plus" label="Add to library" onClick={collect} />}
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
          : <div key={n} className="issue waiting"><Cover src={issue && i.hasCover ? issueCover(i.issue) : null} label={label} /><b>{wrappable(several || label === name ? label : `#${i.number}`)}</b><span className="dim">{!i.out && s.coming?.[0] === i.number ? day(s.coming[1]) : ''}</span></div>;
      })}</div>
      {open !== null && known[open] && <IssueViewer issues={known} index={open} go={setOpen} upTo={upTo} />}
      {fixing !== null && <Modal label="Choose the series" onClose={() => setFixing(null)}><div className="stack"><h2>Which series is {s.parts[fixing]!.name}?</h2>
        <SeriesPicker start={s.parts[fixing]!.name} pick={(found) => { const part = fixing; setFixing(null); void guard(async () => { await write('PUT', `/api/timeline/story/${id}/series`, { part, series: found.id }); say(`${s.parts[part]!.name} is ${found.name} (${found.year})`); }); }} />
        {s.parts[fixing]!.corrected && <button className="button" onClick={() => { const part = fixing; setFixing(null); void guard(() => write('PUT', `/api/timeline/story/${id}/series`, { part, series: null })); }}>Go back to the automatic choice</button>}</div></Modal>}
    </div>
  );
}
