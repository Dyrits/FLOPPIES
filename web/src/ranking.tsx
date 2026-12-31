import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { Link, Redirect, useLocation, useParams } from 'wouter';
import { plural, useApi, write } from './api.ts';
import { Cover, IconButton, issueCover, Pills, useReads, useShared, Wait } from './ui.tsx';

interface Item { id: string; title: string; by: string; publisher: string; cover: number | null; stories: number; done: number; read: number; total: number; finished: boolean }
interface Data { ranked: Item[]; waiting: Item[] }
/** Where it was: after another, first (null), or nowhere. */
interface Moved { before?: string | null }

const written = (i: Item) => [i.by && `by ${i.by}`, i.publisher].filter(Boolean).join(' · ');
const soFar = (i: Item) => (i.finished ? '' : i.stories > 1 && i.done ? `${i.done} of ${i.stories} stories read` : `${i.read} of ${plural(i.total, 'issue')} read`);

function useMoves() {
  const { say } = useShared();
  const { guard } = useReads();
  const send = (id: string, after?: string | null) => (after === undefined ? write<Moved>('DELETE', `/api/ranking/${id}`) : write<Moved>('POST', '/api/ranking', { id, after }));
  /** Puts it after another, first with null, or takes it out. */
  return (item: Item, after: string | null | undefined, label: string) => guard(async () => {
    const { before } = await send(item.id, after);
    say(label, () => guard(() => send(item.id, before)));
  });
}

export function Ranking() {
  const { id } = useParams<{ id?: string }>();
  const { data, error } = useApi<Data>('/api/ranking');
  if (!data) return <><h1>Ranking</h1><Wait error={error} /></>;
  const item = id && [...data.ranked, ...data.waiting].find((i) => i.id === id);
  if (id && !item) return <Redirect to="/ranking" replace />;
  return item ? <Duel key={item.id} item={item} others={data.ranked.filter((i) => i !== item)} /> : <List data={data} />;
}

/** Finds the place of one by comparing it with the middle of what is left, so ten answers would do for a thousand. */
function Duel({ item, others: now }: { item: Item; others: Item[] }) {
  const [, go] = useLocation();
  const move = useMoves();
  // The list stays as it was at the start, whatever is refreshed meanwhile.
  const [others] = useState(now);
  const [steps, setSteps] = useState<[number, number][]>([[0, others.length]]);
  const [from, to] = steps.at(-1)!;
  const middle = (from + to) >> 1;
  const saved = useRef(false);
  const since = useRef(0);
  useEffect(() => { since.current = Date.now(); }, [steps]);
  const settle = (at: number) => {
    if (saved.current) return;
    saved.current = true;
    void move(item, others[at - 1]?.id ?? null, `${item.title} is #${at + 1} of ${others.length + 1}`).then(() => { go('/ranking', { replace: true }); setTimeout(() => document.getElementById(`rank-${item.id}`)?.scrollIntoView({ block: 'center' }), 80); });
  };
  // Nothing to compare it with: it is the first one.
  useEffect(() => { if (!others.length) settle(0); });
  const rival = others[middle];
  if (!rival) return <Wait>Saving…</Wait>;
  const answer = (a: number, b: number) => {
    // The second half of a double click would answer the next question.
    if (Date.now() - since.current < 250) return;
    if (a >= b) settle(a); else setSteps([...steps, [a, b]]);
  };
  const left = Math.ceil(Math.log2(to - from + 1));
  const side = (i: Item, pick: () => void) => (
    <button key={i.id} className="fighter" onClick={pick}><Cover src={issueCover(i.cover)} label={i.title} /><b>{i.title}</b><span className="dim">{written(i)}</span></button>);
  return (
    <section className="duel">
      <h1>Which did you prefer?</h1>
      <p className="dim" role="status">{left === 1 ? 'Last question' : `Question ${steps.length}, about ${left - 1} more after this`}</p>
      <div className="fighters">{side(item, () => answer(from, middle))}{side(rival, () => answer(middle + 1, to))}</div>
      <div className="row"><button className="button" onClick={() => answer(middle + 1, middle + 1)}>Too close to call</button>
        {steps.length > 1 && <button className="button" onClick={() => setSteps(steps.slice(0, -1))}>Back</button>}
        <button className="button" onClick={() => go('/ranking')}>Stop</button></div>
    </section>
  );
}

function List({ data }: { data: Data }) {
  const { waiting } = data;
  // A row stays where it was let go while that is being saved.
  const [early, setEarly] = useState<Item[] | null>(null);
  useEffect(() => setEarly(null), [data]);
  const ranked = early ?? data.ranked;
  const [, go] = useLocation();
  const move = useMoves();
  const [of, setOf] = useState<'all' | 'Marvel' | 'DC'>('all');
  const shown = ranked.filter((i) => of === 'all' || i.publisher === of);
  const both = ['Marvel', 'DC'].every((p) => ranked.some((i) => i.publisher === p));
  /** Where a drag has taken a row, before it is let go. */
  const [drag, setDrag] = useState<{ from: number; to: number; y: number } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const start = useRef({ y: 0, mids: [] as number[], height: 0 });
  /** Moves a row to another place among those shown. */
  const put = (index: number, to: number) => {
    const rest = shown.filter((_, n) => n !== index), item = shown[index]!;
    if (to === index || to < 0 || to > rest.length) return;
    // Going down it lands right behind the one it passed, going up right before the next one, wherever those are in the whole list.
    const whole = ranked.filter((i) => i !== item);
    const after = to > index ? rest[to - 1]!.id : whole[whole.indexOf(rest[to]!) - 1]?.id ?? null;
    const at = after === null ? 0 : whole.findIndex((i) => i.id === after) + 1;
    setEarly([...whole.slice(0, at), item, ...whole.slice(at)]);
    void move(item, after, `${item.title} is now #${to + 1}`).then(() => setTimeout(() => setEarly(null), 2000));
  };
  const down = (e: PointerEvent, index: number) => {
    if (e.button) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const boxes = [...list.current!.children].map((x) => x.getBoundingClientRect());
    start.current = { y: e.clientY + scrollY, mids: boxes.map((b) => b.top + b.height / 2 + scrollY), height: boxes[index]!.height };
    setDrag({ from: index, to: index, y: 0 });
  };
  const over = (e: PointerEvent) => {
    if (!drag) return;
    if (e.clientY < 140) scrollBy(0, -14); else if (e.clientY > innerHeight - 70) scrollBy(0, 14);
    const y = e.clientY + scrollY - start.current.y, center = start.current.mids[drag.from]! + y;
    setDrag({ ...drag, y, to: start.current.mids.filter((m, n) => n !== drag.from && m < center).length });
  };
  const drop = () => { if (drag) put(drag.from, drag.to); setDrag(null); };
  const shift = (n: number) => (!drag || n === drag.from ? 0 : n > drag.from && n <= drag.to ? -start.current.height : n < drag.from && n >= drag.to ? start.current.height : 0);
  return (
    <>
      <h1>Ranking</h1>
      <p className="lede">{ranked.length ? `${ranked.length} ranked, from the one you like best.` : 'Say which of two you preferred, and the list makes itself.'}</p>
      {waiting.length > 0 && <section className="new unranked"><div className="bar"><h2>Not ranked yet <span className="dim">{waiting.length}</span></h2></div>
        <div className="rail">{waiting.map((i) => <Link key={i.id} className="tile" href={`/ranking/${i.id}`}><Cover src={issueCover(i.cover)} label={i.title} /><b>{i.title}</b><span className="dim">{written(i)}</span>{soFar(i) && <span className="dim">{soFar(i)}</span>}<span className="mine">Rank it</span></Link>)}</div></section>}
      {!ranked.length && !waiting.length && <Wait>Read something first. Everything you have started can be ranked here.</Wait>}
      {both && <Pills label="Publisher" value={of} onChange={setOf} options={[['all', 'All'], ['Marvel', 'Marvel'], ['DC', 'DC']]} />}
      <ol className={`ranks${drag ? ' dragging' : ''}`} ref={list}>{shown.map((i, n) => (
        <li key={i.id} id={`rank-${i.id}`} className={drag?.from === n ? 'held' : undefined} style={drag ? { transform: `translateY(${drag.from === n ? drag.y : shift(n)}px)` } : undefined}>
          <span className="place">{n + 1}</span><Cover src={issueCover(i.cover)} label="" />
          <div><b>{i.title}</b><span className="dim">{written(i)}</span>{soFar(i) && <span className="dim">{soFar(i)}</span>}</div>
          <div className="row status">{ranked.length > 1 && <IconButton icon="duel" label={`Compare ${i.title} again`} onClick={() => go(`/ranking/${i.id}`)} />}
            <IconButton icon="bin" label={`Take ${i.title} out of the ranking`} onClick={() => move(i, undefined, `${i.title} is no longer ranked`)} />
            {shown.length > 1 && <button className="grip" aria-label={`Move ${i.title}. Use the up and down arrow keys, or drag.`} title="Drag to move" onPointerDown={(e) => down(e, n)} onPointerMove={over} onPointerUp={drop} onPointerCancel={() => setDrag(null)}
              onKeyDown={(e: KeyboardEvent) => { const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (by) { e.preventDefault(); put(n, n + by); } }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.500h12M6 14.500h12" /></svg></button>}</div></li>))}</ol>
    </>
  );
}
