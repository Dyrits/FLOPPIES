import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { plural, useApi, write } from './api.ts';
import type { Pick } from './recommendations-data.ts';
import { IconButton, useGuard, useShared, Wait } from './ui.tsx';

type Sections = typeof import('./recommendations-data.ts').RECOMMENDATIONS;

const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Series worth reading from outside Marvel, DC and Valiant. A title looks the series up, and the bin takes it off the list. */
export function Recommendations() {
  const { data, error } = useApi<{ removed: string[] }>('/api/recommendations');
  // A long list, so it only arrives with this page.
  const [all, setAll] = useState<Sections>();
  const [lost, setLost] = useState(false);
  useEffect(() => { import('./recommendations-data.ts').then((m) => setAll(m.RECOMMENDATIONS), () => setLost(true)); }, []);
  const [text, setText] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [shut, setShut] = useState<Set<string>>(new Set());
  const { say } = useShared();
  const guard = useGuard();
  if (lost) return <Wait error="The list didn’t arrive. Reload the page to try again." />;
  if (!all || !data) return <Wait error={error} />;

  const removed = new Set(data.removed);
  const words = plain(text).split(/\s+/).filter(Boolean);
  const found = (p: Pick) => words.every((w) => plain(`${p[1]} ${p[2]}`).includes(w));
  const shown = all.map((s) => ({ ...s, groups: s.groups.map((g) => ({ ...g, series: g.series.filter((p) => !removed.has(p[0]) && found(p)) })).filter((g) => g.series.length) })).filter((s) => s.groups.length);
  const count = shown.reduce((n, s) => n + s.groups.reduce((m, g) => m + g.series.length, 0), 0);
  const gone = all.flatMap((s) => s.groups.flatMap((g) => g.series.filter((p) => removed.has(p[0]))));
  const put = (id: string, away: boolean) => guard(() => write('PATCH', '/api/recommendations', { id, removed: away }));
  const flip = (set: Set<string>, key: string) => { const next = new Set(set); if (!next.delete(key)) next.add(key); return next; };
  const search = (value: string) => { setText(value); setShut(new Set()); };

  return (
    <>
      <h1>Recommendations</h1>
      <p className="lede">Top rated series from outside Marvel, DC and Valiant, since 2000.</p>
      <div className="find"><input type="text" value={text} onChange={(e) => search(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') search(''); }} aria-label="Find a recommendation" placeholder="Find a title or year" autoComplete="off" enterKeyHint="search" />
        {text ? <button aria-label="Clear" onClick={() => search('')}>×</button> : <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>}
        <p className="dim" role="status">{count ? `${count.toLocaleString('en-GB')} series` : 'Nothing found.'}</p></div>
      {shown.map((s) => (
        <section key={s.title}>
          <h2>{s.title}</h2>
          {s.groups.map((g) => {
            const key = `${s.title}/${g.title}`;
            // What a search finds is open, unless you close it.
            // A section with no groups of its own shows its series right away.
            const isOpen = !g.title || (words.length ? !shut.has(key) : open.has(key));
            return (
              <section key={key} className="chapter">
                {g.title && <h3><button aria-expanded={isOpen} onClick={() => (words.length ? setShut(flip(shut, key)) : setOpen(flip(open, key)))}><span>{g.title}</span><span className="dim">{g.series.length}</span></button></h3>}
                {isOpen && <ul className="lines">{g.series.map(([id, title, year, issues, score, reviews, readers]) => (
                  <li key={id}>
                    <div><Link href={`/search?q=${encodeURIComponent(title)}`}>{title}</Link>
                      <span className="dim">{year}{issues !== null && ` · ${plural(issues, 'issue')}`} · {id.startsWith('goodreads/')
                        ? `${score.toFixed(2)} of 5 from ${reviews.toLocaleString('en-GB')} on Goodreads`
                        : <><a href={`https://comicbookroundup.com/comic-books/reviews/${id}`} target="_blank" rel="noreferrer">{score.toFixed(1)} from {reviews} critics</a>{readers !== null && ` · ${readers.toFixed(1)} from readers`}</>}</span></div>
                    <IconButton icon="bin" label={`Remove ${title}`} onClick={() => put(id, true).then(() => say(`Removed ${title}`, () => put(id, false)))} />
                  </li>
                ))}</ul>}
              </section>
            );
          })}
        </section>
      ))}
      {gone.length > 0 && <details className="foot dim removed"><summary>Series you removed ({gone.length})</summary><ul>{gone.map(([id, title, year]) => <li key={id}><span>{title} ({year})</span>
        <button className="button" aria-label={`Put ${title} back`} onClick={() => put(id, false)}>Put back</button></li>)}</ul></details>}
    </>
  );
}
