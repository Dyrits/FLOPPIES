import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Redirect, useSearch } from 'wouter';
import type { Pick } from '../../server/recommendations-data.ts';
import { plural, useApi, write } from './api.ts';
import { plain } from './find.ts';
import actionLab from './logos/publishers/action-lab-comics.png';
import aftershock from './logos/publishers/aftershock-comics.png';
import ahoy from './logos/publishers/ahoy-comics.png';
import archie from './logos/publishers/archie-comics.png';
import awa from './logos/publishers/awa.png';
import blackMask from './logos/publishers/black-mask-studios.png';
import boom from './logos/publishers/boom-studios.png';
import comixology from './logos/publishers/comixology-originals.png';
import darkCircle from './logos/publishers/dark-circle-comics.png';
import darkHorse from './logos/publishers/dark-horse-comics.png';
import dynamite from './logos/publishers/dynamite.png';
import idw from './logos/publishers/idw-publishing.png';
import image from './logos/publishers/image-comics.png';
import madCave from './logos/publishers/mad-cave-studios.png';
import marvelIcon from './logos/publishers/marvel-icon.png';
import monkeybrain from './logos/publishers/monkeybrain-comics.png';
import oni from './logos/publishers/oni-press.png';
import scout from './logos/publishers/scout-comics.png';
import titan from './logos/publishers/titan-books.png';
import vault from './logos/publishers/vault-comics.png';
import vertigo from './logos/publishers/vertigo.png';
import zenescope from './logos/publishers/zenescope.png';
import { Cover, Icon, Row, type Show, ShowFilter, useGuard, useShared, Wait, wrappable } from './ui.tsx';

type Data = typeof import('../../server/recommendations-data.ts');

interface Publisher { name: string; logo?: string; /** Width over height of the logo. */ shape?: number; /** One color, drawn in the color of the text. */ ink?: boolean; /** Has black lettering, which needs a rim on the dark theme. */ rim?: boolean }
const PUBLISHERS: Record<string, Publisher> = {
  'image-comics': { name: 'Image', logo: image, shape: 53 / 120, ink: true },
  'dark-horse-comics': { name: 'Dark Horse', logo: darkHorse, shape: 82 / 120, ink: true },
  'idw-publishing': { name: 'IDW', logo: idw, shape: 128 / 59, ink: true },
  'boom-studios': { name: 'BOOM! Studios', logo: boom, shape: 150 / 67, ink: true },
  dynamite: { name: 'Dynamite', logo: dynamite, shape: 223 / 45 },
  vertigo: { name: 'Vertigo', logo: vertigo, shape: 135 / 60, ink: true },
  'aftershock-comics': { name: 'AfterShock', logo: aftershock, shape: 92 / 120, rim: true },
  'titan-books': { name: 'Titan', logo: titan, shape: 100 / 120, ink: true },
  'vault-comics': { name: 'Vault', logo: vault, shape: 72 / 120, ink: true },
  'oni-press': { name: 'Oni Press', logo: oni, shape: 148 / 80, ink: true },
  'black-mask-studios': { name: 'Black Mask', logo: blackMask, shape: 125 / 81, ink: true },
  'archie-comics': { name: 'Archie', logo: archie, shape: 95 / 96 },
  zenescope: { name: 'Zenescope', logo: zenescope, shape: 150 / 58, ink: true },
  'action-lab-comics': { name: 'Action Lab', logo: actionLab, shape: 116 / 117 },
  'mad-cave-studios': { name: 'Mad Cave', logo: madCave, shape: 65 / 120, ink: true },
  'marvel-icon': { name: 'Marvel Icon', logo: marvelIcon, shape: 79 / 100 },
  'dark-circle-comics': { name: 'Dark Circle', logo: darkCircle, shape: 95 / 120, ink: true },
  'monkeybrain-comics': { name: 'Monkeybrain', logo: monkeybrain, shape: 1 },
  // Comic Book Roundup, where the logos above come from, has none for these.
  'ahoy-comics': { name: 'AHOY', logo: ahoy, shape: 1 },
  'comixology-originals': { name: 'ComiXology Originals', logo: comixology, shape: 1 },
  'scout-comics': { name: 'Scout', logo: scout, shape: 240 / 126 },
  awa: { name: 'AWA', logo: awa, shape: 240 / 99 },
};
const OTHER = 'other';
const named = (slug: string) => PUBLISHERS[slug]?.name ?? slug.split('-').filter((w) => !['comics', 'studio', 'press', 'publishing'].includes(w)).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
const classic = (id: string) => id.startsWith('goodreads/');
const cover = (id: string, path: string | null) => (path ? `/covers/recommendation?id=${encodeURIComponent(id)}` : null);
/** A publisher with fewer series than this doesn't get a row of its own. */
const OWN = 3;

interface Found { pick: Pick; publisher: string }
/** Where you were when you opened a series, kept with that page of the browser's history so that going back returns there. */
interface Spot { pick: string; top: number; /** How far its row was scrolled sideways. */ along: number; open: string[]; text: string; show: Show }
/** A publisher's logo, where there is one. */
function Mark({ slug }: { slug: string }) {
  const p = PUBLISHERS[slug];
  if (!p?.logo) return null;
  const shape = { aspectRatio: p.shape } as CSSProperties;
  return p.ink
    ? <span className="mark ink" style={{ ...shape, maskImage: `url("${p.logo}")`, WebkitMaskImage: `url("${p.logo}")` }} aria-hidden="true" />
    : <img className={`mark${p.rim ? ' rim' : ''}`} style={shape} src={p.logo} alt="" />;
}

/** The list takes a moment to arrive and is long, so it only comes with the pages that need it. */
function useList() {
  const [list, setList] = useState<Data>();
  const [lost, setLost] = useState(false);
  useEffect(() => { import('../../server/recommendations-data.ts').then(setList, () => setLost(true)); }, []);
  return { list, lost };
}
function useRemoved() {
  const { data, error } = useApi<{ removed: string[]; read: string[]; dropped: string[] }>('/api/recommendations');
  const guard = useGuard();
  const { say } = useShared();
  const put = (id: string, away: boolean) => guard(() => write('PATCH', '/api/recommendations', { id, removed: away }));
  return { removed: data && new Set(data.removed), read: new Set(data?.read), dropped: new Set(data?.dropped), error, put, remove: (id: string, title: string) => put(id, true).then(() => say(`Removed ${title}`, () => put(id, false))) };
}

/** Series worth reading from outside Marvel, DC and Valiant, a row for each publisher. */
export function Recommendations() {
  const { list, lost } = useList();
  const { removed, read, dropped, error, put } = useRemoved();
  const [spot] = useState<Spot | undefined>(() => history.state?.spot);
  const [text, setText] = useState(spot?.text ?? '');
  const [show, setShow] = useState<Show>(spot?.show ?? 'all');
  const page = useRef<HTMLDivElement>(null);
  const back = useRef(spot);
  const opened = useRef(new Set(spot?.open));
  const ready = Boolean(list && removed);
  // Back from a series: the cover you pressed is where you left it.
  useLayoutEffect(() => {
    const to = back.current;
    if (!to || !ready) return;
    back.current = undefined;
    // The page goes to its top on arriving, so this waits for that.
    requestAnimationFrame(() => {
      const card = page.current?.querySelector(`[data-pick="${CSS.escape(to.pick)}"]`);
      if (!card) return;
      const rail = card.closest('.rail');
      if (rail) rail.scrollLeft = to.along;
      scrollBy(0, card.getBoundingClientRect().top - to.top);
    });
  }, [ready]);
  if (lost) return <Wait error="The list didn’t arrive. Reload the page to try again." />;
  if (!list || !removed) return <Wait error={error} />;

  const words = plain(text).split(/\s+/).filter(Boolean);
  const every = list.RECOMMENDATIONS.flatMap((g) => g.series.map((pick) => ({ pick, publisher: g.publisher })));
  const small = new Set(list.RECOMMENDATIONS.filter((g) => g.series.length < OWN).map((g) => g.publisher));
  const section = (f: Found) => (small.has(f.publisher) ? OTHER : f.publisher);
  // The data comes biggest publisher first, which is the order of the rows. The grouped ones come last.
  const sections = [...list.RECOMMENDATIONS.filter((g) => !small.has(g.publisher)).map((g) => g.publisher), OTHER];
  const listed = (id: string) => !removed.has(id) && (show === 'all' || (show === 'read' ? read.has(id) : !read.has(id) && !dropped.has(id)));
  const kept = every.filter((f) => listed(f.pick[0]));
  const held = Map.groupBy(kept, section);
  const shown = words.length ? kept.filter((f) => words.every((w) => plain(`${f.pick[1]} ${named(f.publisher)} ${f.pick[2]}`).includes(w))) : kept;
  const gone = every.filter((f) => removed.has(f.pick[0]));
  const name = (slug: string) => (slug === OTHER ? 'Discover more' : named(slug));
  const count = (n: number) => n.toLocaleString('en-GB');

  const keep = (id: string, card: Element) => history.replaceState({ ...history.state, spot: { pick: id, top: card.getBoundingClientRect().top, along: card.closest('.rail')?.scrollLeft ?? 0, open: [...opened.current], text, show } satisfies Spot }, '');
  const card = (f: Found) => {
    const [id, title, year, , score, , , path] = f.pick;
    return (
      <Link key={id} className="tile pick" data-pick={id} href={`/recommendations/open?id=${encodeURIComponent(id)}`} onClick={(e) => keep(id, e.currentTarget as Element)}>
        <span className="art"><Cover src={cover(id, path)} fallback={path ? list.COVERS + path : null} label={title} />
          <span className="score">{classic(id) ? `★ ${score.toFixed(1)}` : score.toFixed(1)}</span></span>
        <b>{wrappable(title)}</b>
        <span className="dim">{small.has(f.publisher) ? `${named(f.publisher)} · ${year}` : year}</span>
      </Link>
    );
  };
  // A logo says the name, which stays for screen readers. Where there is no logo, the name is written.
  const heading = (slug: string) => <><Mark slug={slug} /><span className={PUBLISHERS[slug]?.logo ? 'heard' : undefined}>{name(slug)}</span></>;
  // The small publishers together are not one more publisher, so their row is set apart.
  const apart = (slug: string) => (slug === OTHER ? 'picks more' : 'picks');

  return (
    <div ref={page}>
      <h1 className="heard">Recommendations</h1>
      <p className="lede">Top rated series from outside Marvel, DC and Valiant, since 2000.</p>
      <div className="find"><input type="text" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setText(''); }} aria-label="Find a recommendation" placeholder="Find a title, publisher or year" autoComplete="off" enterKeyHint="search" />
        {text ? <button aria-label="Clear" onClick={() => setText('')}>×</button> : <Icon name="magnifier" />}</div>
      <div className="sorting">
        <ShowFilter label="Series to show" value={show} onChange={setShow} />
        <p role="status">{shown.length ? `${count(shown.length)} series` : show === 'read' && !words.length ? 'None read yet' : 'Nothing found.'}</p>
      </div>
      {/* What a search finds is all laid out. */}
      {words.length ? sections.map((slug) => {
        const found = shown.filter((f) => section(f) === slug);
        return found.length > 0 && <section key={slug} className={apart(slug)}><h2>{heading(slug)} <span className="dim">{found.length}</span></h2><div className="grid">{found.map(card)}</div></section>;
      }) : sections.filter((slug) => held.has(slug)).map((slug) => {
        const row = held.get(slug)!;
        return (
          <div key={slug} className={apart(slug)}>
            <Row title={heading(slug)} label={name(slug)} opened={opened.current.has(slug)} onOpen={(open) => { if (open) opened.current.add(slug); else opened.current.delete(slug); }}>
              {row.map(card)}
            </Row>
          </div>
        );
      })}
      {gone.length > 0 && <details className="foot dim removed"><summary>Series you removed ({gone.length})</summary><ul>{gone.map(({ pick: [id, title, year] }) => <li key={id}><span>{title} ({year})</span>
        <button className="button" aria-label={`Put ${title} back`} onClick={() => put(id, false)}>Put back</button></li>)}</ul></details>}
    </div>
  );
}

/** On the way from a cover to its series: the comics database is asked which one it is. Where it can't tell, the search shows what it has. */
export function OpenRecommendation() {
  const id = new URLSearchParams(useSearch()).get('id') ?? '';
  const { data, error } = useApi<{ series: number | null; title: string }>(`/api/recommendations/series?id=${encodeURIComponent(id)}`);
  if (!data) return <Wait error={error}>Looking for the series…</Wait>;
  const from = `rec=${encodeURIComponent(id)}`;
  return <Redirect to={data.series ? `/series/${data.series}?${from}` : `/search?q=${encodeURIComponent(data.title)}&${from}`} replace />;
}

/** On the page a recommendation led to: why it is recommended, and the star that keeps it on the list. */
export function Recommended() {
  const id = new URLSearchParams(useSearch()).get('rec');
  return id ? <Why id={id} /> : null;
}
function Why({ id }: { id: string }) {
  const { list } = useList();
  const { removed, put, remove } = useRemoved();
  const pick = list?.RECOMMENDATIONS.flatMap((g) => g.series).find((p) => p[0] === id);
  if (!pick || !removed) return null;
  const [, title, , , score, reviews, readers] = pick;
  return (
    <div className="why">
      {classic(id)
        ? <p>★ {score.toFixed(2)} of 5 from {reviews.toLocaleString('en-GB')} on Goodreads</p>
        : <p><a href={`https://comicbookroundup.com/comic-books/reviews/${id}`} target="_blank" rel="noreferrer">{score.toFixed(1)} from {reviews} critics</a>{readers !== null && ` · ${readers.toFixed(1)} from readers`}</p>}
      {/* A star, not a bin: the bin on this page takes the series out of your library. */}
      <button className="button act" aria-pressed={!removed.has(id)} aria-label={`${title} is recommended`} title={removed.has(id) ? 'Put back in Recommendations' : 'Remove from Recommendations'}
        onClick={(e) => { if (e.detail < 2) { if (removed.has(id)) put(id, false); else remove(id, title); } }}><Icon name="star" /></button>
    </div>
  );
}
