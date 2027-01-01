import { createPortal, flushSync } from 'react-dom';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { STATUS, type Status, write } from './api.ts';

// ---- covers
/** A title that can wrap after a slash, as in Superman/Batman. */
export const wrappable = (title: string) => title.split('/').flatMap((part, i) => (i ? ['/', <wbr key={i} />, part] : [part]));
export function Cover({ src, fallback, label, className = '' }: { src: string | null; /** Tried when `src` gives nothing. */ fallback?: string | null; label: string; className?: string }) {
  const [failed, setFailed] = useState(0);
  useEffect(() => setFailed(0), [src]);
  const from = [src, fallback].filter(Boolean)[failed];
  // Another site is not told where Floppies is.
  return from
    ? <img key={from} className={`cover ${className}`} src={from} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(failed + 1)} />
    : <span className={`cover blank ${className}`}>{wrappable(label)}</span>;
}
export const issueCover = (id: number | null | undefined) => (id ? `/covers/issue/${id}` : null);


// ---- messages
interface Shared { say: (message: string, undo?: () => unknown) => void }
const Context = createContext<Shared>(null!);
export const useShared = () => useContext(Context);

const WINDOWS = 'floppies:windows';
export function Provider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; undo?: () => unknown } | null>(null);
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
    const timer = setTimeout(() => setToast(null), toast.undo ? 9000 : 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <Context value={{ say: (message, undo) => setToast({ message, undo }) }}>
      {children}
      {toast && createPortal(<div key={toast.message} ref={box} popover="manual" className="toast" role="status">{toast.message}
        {toast.undo && <button onClick={() => { toast.undo!(); setToast(null); }}>Undo</button>}</div>, host)}
    </Context>
  );
}

/** The last change and when it can be repeated: the second half of a double click must not record a second reading. */
let last = { key: '', until: 0 };
/** Runs a change, and says what went wrong if it fails. */
export function useGuard() {
  const { say } = useShared();
  return (work: () => Promise<unknown>) => work().catch((e: Error) => say(e.message));
}

/** What "read up to here" marks: everything still to read up to one issue, and that one even if you had skipped it. */
export const upToRefs = (issues: { id: number; reads: number; skipped: number }[], index: number) =>
  issues.slice(0, index + 1).filter((i, n) => !i.reads && (!i.skipped || n === index)).map((i) => i.id);

/** Marking and unmarking. Undo puts back exactly what was there before, status and skips included. */
export function useReads() {
  const { say } = useShared();
  const guard = useGuard();
  const change = (path: string, body: object, label: string) => guard(async () => {
    const key = label + path + JSON.stringify(body);
    if (key === last.key && Date.now() < last.until) return;
    last = { key, until: Infinity };
    try {
      const { undo } = await write<{ undo: unknown }>('POST', path, body);
      say(label, () => { last.until = 0; return guard(() => write('POST', '/api/reads/undo', undo)); });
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
  };
}

// ---- small pieces
const ORDER: Status[] = ['reading', 'paused', 'want', 'read', 'dropped'];
/**
 * A library with a row for each status. The button beside the heading steps through the orders, and shows the one in use:
 * a calendar for latest activity, which is how the items arrive, then a picture for each of `sorts`.
 */
export function Shelf<T extends { id: string | number }>({ items, status, tile, sorts, children }: {
  items: T[]; status: (item: T) => Status; tile: (item: T) => ReactNode; sorts: [string, keyof typeof ICONS, (a: T, b: T) => number][]; children: ReactNode;
}) {
  // How the shelves were when you opened a series, kept with that page of the browser's history so that going back finds them so.
  const [left] = useState<Left | undefined>(() => history.state?.shelves);
  const [sort, setSort] = useState(left?.sort ?? 0);
  const opened = useRef(new Set(left?.open));
  useEffect(() => {
    if (!left) return;
    // The page goes to its top on arriving, so this waits for that. The row you were in goes back where it was, even if the series has since moved on.
    const frame = requestAnimationFrame(() => {
      const row = document.querySelector(`[data-row="${left.row}"]`)?.closest('section');
      if (!row) return;
      const rail = row.querySelector('.rail');
      if (rail) rail.scrollLeft = left.along;
      scrollBy(0, row.getBoundingClientRect().top - left.top);
    });
    return () => cancelAnimationFrame(frame);
  }, [left]);
  const keep = (row: Status, cell: Element, pressed: Element) => {
    if (pressed.closest('a')) history.replaceState({ ...history.state, shelves: { row, top: cell.closest('section')!.getBoundingClientRect().top, along: cell.closest('.rail')?.scrollLeft ?? 0, open: [...opened.current], sort } satisfies Left }, '');
  };
  const orders: [string, keyof typeof ICONS, ((a: T, b: T) => number)?][] = [['latest activity', 'calendar'], ...sorts];
  const [by, icon, compare] = orders[sort]!;
  const next = (sort + 1) % orders.length;
  const hint = `Sorted by ${by}. Sort by ${orders[next]![0]}`;
  const list = compare ? [...items].sort(compare) : items;
  return (
    <>
      <div className="bar library"><div>{children}</div>
        <button className="button act" aria-label={hint} title={hint} onClick={() => setSort(next)}><Icon name={icon} /></button></div>
      {ORDER.map((s) => { const row = list.filter((i) => status(i) === s); return row.length > 0 && <Row key={s} title={STATUS[s]} label={STATUS[s]}
        opened={opened.current.has(s)} onOpen={(open) => { if (open) opened.current.add(s); else opened.current.delete(s); }}>
        {row.map((i) => <div key={i.id} className="cell" data-row={s} onClickCapture={(e) => keep(s, e.currentTarget, e.target as Element)}>{tile(i)}</div>)}</Row>; })}
    </>
  );
}
interface Left { row: Status; top: number; /** How far the row was scrolled sideways. */ along: number; open: Status[]; sort: number }
/** How many covers a folded row holds before the place that shows them all. */
const FOLDED = 10;
/** One row of a library: a line of covers that scrolls sideways. Where there are many, the one after the tenth lays them all out. */
export function Row({ title, label, opened = false, onOpen, children }: {
  title: ReactNode; /** The title in words, for the buttons' names. */ label: string;
  /** Laid out in full from the start, as it was when you left. */ opened?: boolean; onOpen?: (open: boolean) => void; children: ReactNode[];
}) {
  const [chosen, setOpen] = useState(opened);
  const section = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const more = children.length > FOLDED;
  const open = more && chosen;
  const toggle = (next: boolean) => {
    flushSync(() => setOpen(next));
    onOpen?.(next);
    // Far down a long row, folding it would leave you somewhere below it.
    if (!next && section.current!.getBoundingClientRect().top < parseFloat(getComputedStyle(section.current!).scrollMarginTop)) section.current!.scrollIntoView();
    // The button you pressed is gone, so the keyboard moves to what took its place.
    // Folded again, the line is back at its start.
    const to = box.current!.children[next ? FOLDED : 0];
    (to?.matches('a, button') ? to as HTMLElement : to?.querySelector<HTMLElement>('a, button'))?.focus({ preventScroll: true });
    if (!next) box.current!.scrollLeft = 0;
  };
  return (
    <section ref={section} className={`shelf${open ? ' open' : ''}`}>
      <div className="bar"><h2>{title} <span className="dim">{children.length}</span></h2>
        {open && <button className="button act" aria-label={`Show less: ${label}`} title="Show less" onClick={() => toggle(false)}><Icon name="fold" /></button>}</div>
      <div ref={box} className={open ? 'grid' : 'rail'}>{open || !more ? children
        : [...children.slice(0, FOLDED), <button key="rest" className="rest" aria-label={`Show all: ${label}`} title="Show all" onClick={() => toggle(true)}><Icon name="unfold" /></button>]}</div>
    </section>
  );
}

const ICONS = {
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  pause: <path d="M9 5.5v13M15 5.5v13" />,
  check: <path d="M5 12.5l4.7 4.7L19.5 7" />,
  drop: <><circle cx="12" cy="12" r="7.5" /><path d="M6.8 6.8l10.4 10.4" /></>,
  everything: <path d="M9 6.5h11M9 12h11M9 17.5h11M4 6.5h.01M4 12h.01M4 17.5h.01" />,
  book: <path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5v13" />,
  magnifier: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></>,
  upto: <path d="M2 12.5L6.5 17 16 7.5M12 16l1 1 9-9.5" />,
  prev: <path d="M14.5 5.5L8 12l6.5 6.5" />,
  next: <path d="M9.5 5.5L16 12l-6.5 6.5" />,
  unfold: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
  fold: <path d="M12 2.5v7M8 6l4 4 4-4M12 21.5v-7M8 18l4-4 4 4" />,
  earlier: <path d="M11.5 6l-6 6 6 6M18.5 6l-6 6 6 6" />,
  later: <path d="M5.5 6l6 6-6 6M12.5 6l6 6-6 6" />,
  skip: <><path className="solid" d="M5.5 6v12l9-6z" /><path d="M18 6v12" /></>,
  edit: <path d="M5 19l1-4.5L16.500 4l3.500 3.500L9.500 18z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  calendar: <path d="M4.5 6h15v13.5h-15zM4.5 10.5h15M8.5 3.5V8M15.5 3.5V8" />,
  az: <path d="M2.5 17L6.5 7l4 10M4 13.5h5M14 7h7l-7 10h7" />,
  percent: <><path d="M18 6L6 18" /><circle cx="7.5" cy="7.5" r="2.5" /><circle cx="16.5" cy="16.5" r="2.5" /></>,
  branch: <><circle cx="7" cy="7.500" r="2.500" /><circle cx="7" cy="16.500" r="2.500" /><path d="M7 2.500V5M7 10v4M7 19v2.500M13 7.500h7M13 16.500h5" /></>,
  star: <path d="M12 3.800l2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8z" />,
  chart: <path d="M4 20h16M7 20v-7M12 20V5M17 20v-10" />,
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
/** Everything, what is left to read, or what you have read. What you dropped or skipped is in neither of the last two. */
export type Show = 'all' | 'left' | 'read';
export function ShowFilter({ value, label, onChange }: { value: Show; label: string; onChange: (to: Show) => void }) {
  return <div className="row status" role="group" aria-label={label}>{([['all', 'All', 'everything'], ['left', 'To read', 'book'], ['read', 'Read', 'check']] as const).map(([o, name, icon]) =>
    <button key={o} className={`button act pick-${icon}`} aria-pressed={o === value} aria-label={name} title={name} onClick={() => onChange(o)}><Icon name={icon} /></button>)}</div>;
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
