import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useRef } from 'react';
import type { Lane, TimelinePage as Page, TimelineStory as Entry } from '../../../server/contract.ts';
import { day } from './shared.ts';

/** Not one universe but many: each story has a world of its own, so no line runs from one to the next. */
const apart = (l: Lane) => l.name === 'Other Earths';

/** Every universe as a line through the years, with the stories you are reading. */
export function Rails({ page, at, lane, choose, pick }: { page: Page; at: Entry[]; /** The only universe shown. */ lane: string | null; choose: (lane: string) => void; pick: (section: number) => void }) {
  const { map, lanes, entries, sections } = page;
  const box = useRef<HTMLDivElement>(null);
  const W = 1180, L = 14, R = 14;
  // What came before 2000 is squeezed into a short stretch at the start.
  const from = map.from ?? 2000, squeeze = from < 2000 ? 2 / (2000 - from) : 1, zero = 2000 - (2000 - from) * squeeze;
  const x = (year: number) => { const at = Math.max(year, from); return L + (((at < 2000 ? 2000 - (2000 - at) * squeeze : at) - zero) / (map.end - zero)) * (W - L - R); };
  // Battleworld is a box, not a line.
  const y = (key: string) => map.Y[key] ?? map.box!.y + map.box!.h / 2;
  const color = (key: string) => lanes.find((l) => l.key === key)!.color;
  // A story says its year. Its place among those of the same year gives the rest.
  const when = (e: Entry) => { const same = entries.filter((o) => o.year === e.year); return (e.year ?? 2000) + (same.indexOf(e) + 0.5) / same.length; };
  const starts = sections.map((_, n) => { const first = entries.find((e) => e.section === n && e.year); return first ? when(first) : from; });
  const bounds = starts.map((s, n) => [n ? s : from, Math.max(starts[n + 1] ?? map.end, s)] as const);
  const here = at.map((e) => ({ e, x: x(map.box && e.lane === map.box.lane ? (map.box.a + map.box.b) / 2 : Math.min(when(e), map.end)) }));
  const button = (key: string) => ({
    className: 'universe', role: 'button', tabIndex: 0, 'aria-pressed': lane === key, 'aria-label': `Only ${lanes.find((l) => l.key === key)!.name}`, onClick: () => choose(key),
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(key); } },
  });
  const first = here[0]?.x;
  useEffect(() => { if (first && box.current) box.current.scrollLeft = first - box.current.clientWidth / 2; }, [first]);
  return (
    <div ref={box} className="map" tabIndex={0} role="region" aria-label="Map of the universes"><svg viewBox={`0 0 ${W} ${map.h}`} className={lane ? 'one' : undefined} role="group" aria-label={`The universes of ${page.name} through the years${at.length ? `. You are reading ${at.map((e) => e.title).join(' and ')}.` : ''}`}>
      {map.years.map((year, i) => <g key={year}><path d={`M${x(year)} 22V${map.h - 26}`} className="year" /><text x={x(year)} y={map.h - 8} textAnchor={i === 0 ? 'start' : i === map.years.length - 1 ? 'end' : 'middle'} className="tick-label">{year}</text></g>)}
      {bounds.map(([a, b], n) => b > a && <rect key={n} className="hit" x={x(a)} y="0" width={x(b) - x(a)} height={map.h} onClick={() => pick(n)}><title>{sections[n]!.title}</title></rect>)}
      {map.box && <g {...button(map.box.lane)}><rect x={x(map.box.a)} y={map.box.y} width={x(map.box.b) - x(map.box.a)} height={map.box.h} rx="10" fill={color(map.box.lane)} /><text x={x((map.box.a + map.box.b) / 2)} y={map.box.y - 10} textAnchor="middle">{map.box.label}</text></g>}
      {map.cross.map(([a, b, year]) => <path key={a + b + year} d={`M${x(year)} ${map.Y[a]}V${map.Y[b]}`} className="cross" />)}
      {map.uni.map(([key, spans, labels]) => <g key={key} {...button(key)}>{spans.map(([a, b]) => <g key={a}><path d={`M${x(a)} ${map.Y[key]}H${x(b)}`} className="touch" /><path d={`M${x(a)} ${map.Y[key]}H${x(b)}`} stroke={color(key)} strokeWidth="9" strokeLinecap="round" strokeDasharray={apart(lanes.find((l) => l.key === key)!) ? '0 15' : undefined} /></g>)}
        {labels.map(([text, year, anchor, dy]) => <text key={text} x={x(year)} y={map.Y[key]! + dy} textAnchor={anchor}>{text}</text>)}</g>)}
      {here.map(({ e, x: spot }) => { const cross = `M${spot - 8} ${y(e.lane) - 8}l16 16m0 -16l-16 16`; return <g key={e.id} className="here" opacity={lane && ![e.lane, ...e.also].includes(lane) ? 0.22 : undefined}><path d={cross} /><path d={cross} /></g>; })}
    </svg></div>
  );
}

export function Row({ entry: e, lanes, through, columns, here, open, onToggle, children }: { entry: Entry; lanes: Lane[]; through: string[]; columns: number; here: boolean; open: boolean; onToggle: () => void; children: ReactNode }) {
  const lane = (key: string) => lanes.find((l) => l.key === key)!;
  // Each line has a column of its own. Stories of other universes share one more, where each has a short piece of its own.
  const column = (key: string) => (through.includes(key) ? through.indexOf(key) : through.length);
  const left = (n: number) => `calc(var(--step) * ${n + 0.5})`;
  const stops = [e.lane, ...e.also];
  const ends = stops.map(column).sort((a, b) => a - b);
  return (
    <li id={`story-${e.id}`} className={`story${e.finished ? ' done' : ''}${e.passed ? ' passed' : ''}${here ? ' here' : ''}`} style={{ '--columns': columns } as CSSProperties}>
      <span className="gutter" aria-hidden="true">{through.filter((k) => !apart(lane(k))).map((k) => <i key={k} className="line" style={{ left: left(column(k)), background: lane(k).color }} />)}
        {[...stops].reverse().filter((k) => !through.includes(k) || apart(lane(k))).map((k) => <i key={k} className="line own" style={{ left: left(column(k)), background: lane(k).color }} />)}
        {ends.length > 1 && <i className="link-line" style={{ left: left(ends[0]!), width: `calc(var(--step) * ${ends.at(-1)! - ends[0]!})` }} />}
        {[...stops].reverse().map((k) => <i key={k} className="stop" style={{ left: left(column(k)), borderColor: lane(k).color, ...(e.finished && { background: lane(k).color }) }} />)}</span>
      <div className="body">
        <button className="head" aria-expanded={open} onClick={onToggle}>
          <b>{e.title}</b>
          {e.issues.map((line) => <span key={line} className="dim">{line}</span>)}
          <span className="count">{e.read}/{e.total}{(here || e.passed || e.sale) && <span className={here ? 'mine' : 'dim'}>{here ? 'Reading' : e.passed ? 'Skipped' : `On sale ${day(e.sale!)}`}</span>}</span>
          {e.read > 0 && !e.finished && <span className="progress"><i style={{ width: `${(e.read / e.total) * 100}%` }} /></span>}
        </button>
        {children}
      </div>
    </li>
  );
}
