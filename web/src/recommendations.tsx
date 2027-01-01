import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import type { Pick } from '../../server/recommendations-data.ts';
import { plural, useApi, write } from './api.ts';
import { Cover, Icon, IconButton, Modal, Row, useGuard, useShared, Wait, wrappable } from './ui.tsx';

type Data = typeof import('../../server/recommendations-data.ts');

const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Name, initials and color of the publishers that get a row. */
const BADGES: Record<string, [string, string, string]> = {
  'image-comics': ['Image', 'I', '#20242c'], 'dark-horse-comics': ['Dark Horse', 'DH', '#8a1c1c'], 'idw-publishing': ['IDW', 'IDW', '#0f6b5c'], 'boom-studios': ['BOOM! Studios', 'B!', '#1b5fae'],
  dynamite: ['Dynamite', 'DY', '#a8560b'], vertigo: ['Vertigo', 'V', '#4b2a75'], 'aftershock-comics': ['AfterShock', 'AS', '#a31545'], 'titan-books': ['Titan', 'T', '#2b4a8b'],
  'vault-comics': ['Vault', 'VT', '#3d5a1e'], 'oni-press': ['Oni Press', 'ONI', '#7a3e00'], 'black-mask-studios': ['Black Mask', 'BM', '#333333'], 'archie-comics': ['Archie', 'A', '#b02a1a'],
  zenescope: ['Zenescope', 'Z', '#5b1f52'], 'action-lab-comics': ['Action Lab', 'AL', '#17607a'], 'mad-cave-studios': ['Mad Cave', 'MC', '#6b2d2d'], 'comixology-originals': ['ComiXology Originals', 'CX', '#8a5a00'],
  'ahoy-comics': ['AHOY', 'AH', '#005f73'], 'scout-comics': ['Scout', 'SC', '#44546a'], 'marvel-icon': ['Marvel Icon', 'IC', '#9b1c1c'],
};
const OTHER = 'other';
const named = (slug: string) => BADGES[slug]?.[0] ?? slug.split('-').filter((w) => !['comics', 'studio', 'press', 'publishing'].includes(w)).map((w) => (w.length < 4 && slug === w ? w.toUpperCase() : w[0]!.toUpperCase() + w.slice(1))).join(' ');
const classic = (id: string) => id.startsWith('goodreads/');
const cover = (id: string, path: string | null) => (path ? `/covers/recommendation?id=${encodeURIComponent(id)}` : null);
/** A publisher with fewer series than this doesn't get a row to itself. */
const ROW = 5;
/** How many a row holds until "See all". */
const FIRST = 20;

interface Found { pick: Pick; publisher: string }

/** Series worth reading from outside Marvel, DC and Valiant, a row for each publisher. A cover opens what is known about the series. */
export function Recommendations() {
  const { data, error } = useApi<{ removed: string[] }>('/api/recommendations');
  // A long list, so it only arrives with this page.
  const [all, setAll] = useState<Data>();
  const [lost, setLost] = useState(false);
  useEffect(() => { import('../../server/recommendations-data.ts').then(setAll, () => setLost(true)); }, []);
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Found>();
  const { say } = useShared();
  const guard = useGuard();
  if (lost) return <Wait error="The list didn’t arrive. Reload the page to try again." />;
  if (!all || !data) return <Wait error={error} />;

  const removed = new Set(data.removed);
  const words = plain(text).split(/\s+/).filter(Boolean);
  const every = all.RECOMMENDATIONS.flatMap((g) => g.series.map((pick) => ({ pick, publisher: g.publisher })));
  const small = new Set(all.RECOMMENDATIONS.filter((g) => g.series.length < ROW).map((g) => g.publisher));
  const shown = every.filter(({ pick: [id, title, year], publisher }) => !removed.has(id) && words.every((w) => plain(`${title} ${named(publisher)} ${year}`).includes(w)));
  // The data comes biggest publisher first, which is the order of the rows.
  const rows = [...Map.groupBy(shown, (f) => (small.has(f.publisher) ? OTHER : f.publisher))].sort((a, b) => Number(a[0] === OTHER) - Number(b[0] === OTHER));
  const gone = every.filter((f) => removed.has(f.pick[0]));
  const put = (id: string, away: boolean) => guard(() => write('PATCH', '/api/recommendations', { id, removed: away }));

  const badge = (slug: string) => {
    const [, letters, color] = BADGES[slug] ?? ['', '+', ''];
    return <span className="badge" style={color ? { background: color } : undefined} aria-hidden="true">{letters}</span>;
  };
  const name = (slug: string) => (slug === OTHER ? 'Other publishers' : named(slug));
  const card = (f: Found, other: boolean) => {
    const [id, title, year, , score, , , path] = f.pick;
    return (
      <button key={id} className="tile pick" onClick={() => setPicked(f)}>
        <span className="art"><Cover src={cover(id, path)} fallback={path ? all.COVERS + path : null} label={title} />
          <span className="score">{classic(id) ? `★ ${score.toFixed(1)}` : score.toFixed(1)}</span></span>
        <b>{wrappable(title)}</b>
        <span className="dim">{other ? `${named(f.publisher)} · ${year}` : year}</span>
      </button>
    );
  };

  return (
    <>
      <h1>Recommendations</h1>
      <p className="lede">Top rated series from outside Marvel, DC and Valiant, since 2000.</p>
      <div className="find"><input type="text" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setText(''); }} aria-label="Find a recommendation" placeholder="Find a title, publisher or year" autoComplete="off" enterKeyHint="search" />
        {text ? <button aria-label="Clear" onClick={() => setText('')}>×</button> : <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>}
        <p className="dim" role="status">{shown.length ? `${shown.length.toLocaleString('en-GB')} series` : 'Nothing found.'}</p></div>
      {rows.length > 1 && <div className="badges">{rows.map(([slug]) => <button key={slug} aria-label={name(slug)} title={name(slug)}
        onClick={() => document.getElementById(`publisher-${slug}`)?.scrollIntoView({ behavior: 'smooth' })}>{badge(slug)}</button>)}</div>}
      {rows.map(([slug, list]) => (
        <div key={slug} id={`publisher-${slug}`} className="picks">
          {/* What a search finds is all laid out. */}
          <Row title={name(slug)} lead={badge(slug)} count={list.length} all={words.length > 0}>
            {(open) => (open ? list : list.slice(0, FIRST)).map((f) => card(f, slug === OTHER))}
          </Row>
        </div>
      ))}
      {picked && <Details found={picked} covers={all.COVERS} onClose={() => setPicked(undefined)}
        onRemove={() => { const [id, title] = picked.pick; setPicked(undefined); put(id, true).then(() => say(`Removed ${title}`, () => put(id, false))); }} />}
      {gone.length > 0 && <details className="foot dim removed"><summary>Series you removed ({gone.length})</summary><ul>{gone.map(({ pick: [id, title, year] }) => <li key={id}><span>{title} ({year})</span>
        <button className="button" aria-label={`Put ${title} back`} onClick={() => put(id, false)}>Put back</button></li>)}</ul></details>}
    </>
  );
}

function Details({ found: { pick: [id, title, year, issues, score, reviews, readers, path], publisher }, covers, onClose, onRemove }: { found: Found; covers: string; onClose: () => void; onRemove: () => void }) {
  return (
    <Modal label={title} onClose={onClose}>
      <div className="about">
        <Cover src={cover(id, path)} fallback={path ? covers + path : null} label={title} />
        <div>
          <h2>{wrappable(title)}</h2>
          <p className="dim">{named(publisher)} · {year}{issues !== null && ` · ${plural(issues, 'issue')}`}</p>
          {classic(id)
            ? <p>★ {score.toFixed(2)} of 5 from {reviews.toLocaleString('en-GB')} on Goodreads</p>
            : <p><a href={`https://comicbookroundup.com/comic-books/reviews/${id}`} target="_blank" rel="noreferrer">{score.toFixed(1)} from {reviews} critics</a>{readers !== null && ` · ${readers.toFixed(1)} from readers`}</p>}
          <div className="row">
            <Link className="button act" href={`/search?q=${encodeURIComponent(title)}`} aria-label={`Search for ${title}`} title={`Search for ${title}`}><Icon name="magnifier" /></Link>
            <IconButton icon="bin" label={`Remove ${title}`} onClick={onRemove} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
