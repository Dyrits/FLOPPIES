import { type FormEvent, useRef, useState } from 'react';
import type { FoundSeries as Found, Publisher, StoryDetails as Story, TimelinePage as Page } from '../../../server/contract.ts';
import { plural, useApi, write, type Series } from '../api.ts';
import { Icon, Modal, useShared, Wait } from '../ui.tsx';

export function SeriesPicker({ start = '', pick }: { start?: string; pick: (s: Found) => void }) {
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
export function Editor({ publisher, page, after: follow, edit, onClose, done }: { publisher: Publisher; page: Page; after?: string; edit?: Story; onClose: () => void; done: (id: string) => void }) {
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
