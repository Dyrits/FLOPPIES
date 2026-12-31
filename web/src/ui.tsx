import { createPortal } from 'react-dom';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { STATUS, type Status, write } from './api.ts';

// ---- covers
export function Cover({ src, label, className = '' }: { src: string | null; label: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed
    ? <img className={`cover ${className}`} src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
    : <span className={`cover blank ${className}`}>{label}</span>;
}
export const issueCover = (id: number | null | undefined) => (id ? `/covers/issue/${id}` : null);


// ---- messages
interface Shared { say: (message: string, undo?: () => unknown, also?: Also) => void }
/** Something else to do from a message. */
interface Also { label: string; run: () => unknown }
const Context = createContext<Shared>(null!);
export const useShared = () => useContext(Context);

const WINDOWS = 'floppies:windows';
export function Provider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; undo?: () => unknown; also?: Also } | null>(null);
  const [host, setHost] = useState<Element>(document.body);
  const box = useRef<HTMLDivElement>(null);
  // An open window makes the rest of the page unclickable, so the message moves into the topmost one.
  useEffect(() => {
    const seat = () => setHost([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body);
    seat();
    addEventListener(WINDOWS, seat);
    return () => removeEventListener(WINDOWS, seat);
  }, [toast]);
  useEffect(() => { if (box.current?.isConnected) box.current.showPopover?.(); }, [toast, host]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.also ? 14000 : toast.undo ? 9000 : 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <Context value={{ say: (message, undo, also) => setToast({ message, undo, also }) }}>
      {children}
      {toast && createPortal(<div key={toast.message} ref={box} popover="manual" className="toast" role="status">{toast.message}
        {toast.also && <button onClick={() => { setToast(null); toast.also!.run(); }}>{toast.also.label}</button>}
        {toast.undo && <button onClick={() => { toast.undo!(); setToast(null); }}>Undo</button>}</div>, host)}
    </Context>
  );
}

/** The last change and when it can be repeated: the second half of a double click must not record a second reading. */
let last = { key: '', until: 0 };
/** Marking and unmarking. Undo puts back exactly what was there before, status and skips included. */
export function useReads() {
  const { say } = useShared();
  const [, go] = useLocation();
  const guard = (work: () => Promise<unknown>) => work().catch((e: Error) => say(e.message));
  const change = (path: string, body: object, label: string) => guard(async () => {
    const key = label + path + JSON.stringify(body);
    if (key === last.key && Date.now() < last.until) return;
    last = { key, until: Infinity };
    try {
      const { undo, offer } = await write<{ undo: unknown; offer?: { id: string; title: string; by: string } | null }>('POST', path, body);
      say(offer ? `That’s all of ${offer.title}${offer.by && ` by ${offer.by}`}.` : label, () => { last.until = 0; return guard(() => write('POST', '/api/reads/undo', undo)); }, offer ? { label: 'Rank it', run: () => go(`/ranking/${offer.id}`) } : undefined);
    } finally {
      last = { key, until: Date.now() + 700 };
    }
  });
  return {
    mark: async (refs: number[], label: string) =>
      refs.length ? change('/api/reads', { items: refs.map((ref) => ({ ref })) }, label) : say('Nothing left to mark as read.'),
    unmark: async (refs: number[], label: string) => change('/api/reads/remove', { items: refs.map((ref) => ({ ref })) }, label),
    /** Moves past an issue without reading it, or takes that back. */
    skip: (id: number, skipped: boolean, label: string) => guard(async () => {
      await write('PATCH', `/api/issues/${id}`, { skipped });
      say(label, () => guard(() => write('PATCH', `/api/issues/${id}`, { skipped: !skipped })));
    }),
    guard,
  };
}

// ---- small pieces
const ORDER: Status[] = ['reading', 'paused', 'want', 'read', 'dropped'];
/** A library in one of two views: a row for each status, or a grid to filter. The view is remembered for each shelf. */
export function Shelf<T extends { id: string | number }>({ name, items, status, tile, sorts }: {
  name: string; items: T[]; status: (item: T) => Status; tile: (item: T, row: boolean) => ReactNode; sorts: [string, (a: T, b: T) => number][];
}) {
  const [view, setView] = useState<'rows' | 'grid'>(() => (localStorage.getItem(`view:${name}`) === 'grid' ? 'grid' : 'rows'));
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [sort, setSort] = useState(-1);
  const show = (v: 'rows' | 'grid', f: Status | 'all' = 'all') => { setView(v); setFilter(f); localStorage.setItem(`view:${name}`, v); };
  const list = sort < 0 ? items : [...items].sort(sorts[sort]![1]);
  const of = (s: Status) => list.filter((i) => status(i) === s);
  const grid = filter === 'all' ? list : of(filter);
  return (
    <>
      <div className="bar"><Pills label="View" value={view} onChange={(v) => show(v)} options={[['rows', 'By status'], ['grid', 'Grid']]} />
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(Number(e.target.value))}><option value={-1}>Latest activity</option>{sorts.map(([label], n) => <option key={label} value={n}>{label}</option>)}</select></div>
      {view === 'rows' ? ORDER.map((s) => { const row = of(s); return row.length > 0 && <section key={s} className="shelf">
        <div className="bar"><h2>{STATUS[s]} <span className="dim">{row.length}</span></h2><button className="link" aria-label={`See all: ${STATUS[s]}`} onClick={() => { show('grid', s); document.getElementById(name)?.scrollIntoView(); }}>See all</button></div>
        <div className="rail">{row.map((i) => <div key={i.id} className="cell">{tile(i, true)}</div>)}</div></section>; })
        : <><div className="pills small" role="group" aria-label="Status">{(['all', ...ORDER] as const).map((s) => <button key={s} className="pill" aria-pressed={s === filter} onClick={() => setFilter(s)}>{s === 'all' ? 'All' : STATUS[s]}</button>)}</div>
          <div className="grid">{grid.map((i) => <div key={i.id} className="cell">{tile(i, false)}</div>)}</div>{!grid.length && <Wait>Nothing here.</Wait>}</>}
    </>
  );
}

const ICONS = {
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  pause: <path d="M9 5.5v13M15 5.5v13" />,
  check: <path d="M5 12.5l4.7 4.7L19.5 7" />,
  drop: <><circle cx="12" cy="12" r="7.5" /><path d="M6.8 6.8l10.4 10.4" /></>,
  skip: <><path className="solid" d="M5.5 6v12l9-6z" /><path d="M18 6v12" /></>,
  duel: <><path d="M8.500 5L5 8.500 8.500 12M5 8.500h13" /><path d="M15.500 12l3.500 3.500-3.500 3.500M19 15.500H6" /></>,
  edit: <path d="M5 19l1-4.5L16.500 4l3.500 3.500L9.500 18z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  bin: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.9 12.5h9.2L17.5 7M10.2 10.5v5.5M13.8 10.5v5.5" />,
};
export const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg className={name} viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>;
export const IconButton = ({ icon, label, onClick }: { icon: keyof typeof ICONS; label: string; onClick: () => unknown }) =>
  <button className="button act" aria-label={label} title={label}
    // The second half of a double click would hit whatever took its place.
    onClick={(e) => { if (e.detail < 2) onClick(); }}><Icon name={icon} /></button>;
/**
 * Four buttons that never move. The first works like the one on a music player: pause while reading, play otherwise.
 * The checkmark and the drop button are filled in while they apply, and pressing them again takes them back.
 */
export function StatusButtons({ status, label, set, check, remove }: { status: Status; label: string; set: (to: 'reading' | 'paused' | 'dropped') => unknown; check: [string, () => unknown]; remove: () => unknown }) {
  const button = (icon: keyof typeof ICONS, name: string, onClick: () => unknown, on?: boolean) =>
    <button className={`button act pick-${icon}`} aria-pressed={on} aria-label={name} title={name}
      // A double click on the checkmark would do it, then take it back.
      onClick={(e) => { if (icon !== 'check' || e.detail < 2) onClick(); }}><Icon name={icon} /></button>;
  return (
    <div className="row status" role="group" aria-label={`Status: ${label}`}>
      {status === 'reading' ? button('pause', 'Pause', () => set('paused')) : button('play', status === 'want' ? 'Start reading' : 'Resume reading', () => set('reading'))}
      {button('check', check[0], check[1], status === 'read')}
      {button('drop', status === 'dropped' ? 'Take back the drop' : 'Drop', () => set(status === 'dropped' ? 'reading' : 'dropped'), status === 'dropped')}
      {button('bin', 'Remove from library', remove)}
    </div>
  );
}
export function Pills<T extends string>({ options, value, onChange, label }: { options: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  return <div className="pills" role="group" aria-label={label}>{options.map(([v, text]) => <button key={v} className="pill" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}</div>;
}
export function Wait({ error, children }: { error?: string; children?: ReactNode }) {
  return <p className={error ? 'note' : 'note dim'} role="status">{error ?? children ?? 'Loading…'}</p>;
}
export function Modal({ onClose, label, children }: { onClose: () => void; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const changed = () => dispatchEvent(new Event(WINDOWS));
    ref.current?.showModal();
    changed();
    return () => { setTimeout(changed); };
  }, []);
  return (
    <dialog ref={ref} aria-label={label} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="modal"><button className="close" aria-label="Close" onClick={() => ref.current?.close()}>×</button>{children}</div>
    </dialog>
  );
}
