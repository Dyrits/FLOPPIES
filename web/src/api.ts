import { useCallback, useEffect, useState } from 'react';

export interface Issue { id: number; seriesId: number; number: string; title: string; coverDate: string | null; storeDate: string | null; skipped: number; hasCover: number; reads: number }
export interface SeriesInfo { id: number; name: string; year: number | null; yearEnd: number | null; publisher: string | null; type: string | null; language: string; description: string; inLibrary: number; hold: Hold; syncedAt: number }
export interface Series extends SeriesInfo { issues: Issue[] }
export type Hold = 'reading' | 'paused' | 'wrapped' | 'dropped' | null;
export interface ShelfSeries { id: number; name: string; year: number | null; publisher: string | null; hold: Hold; total: number; done: number; skipped: number; coverId: number | null; nextId: number | null; nextNumber: string | null }
export type Status = 'want' | 'reading' | 'read' | 'paused' | 'dropped';


export async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) }).catch(() => {
    throw new Error("Floppies isn't answering. Check that it's still running.");
  });
  const data = await response.json().catch(() => ({ error: "Floppies isn't answering. Check that it's still running." }));
  if (!response.ok) throw new Error(data.error);
  return data as T;
}

export const CHANGED = 'floppies:changed';
/** Runs a write, then has every view on screen read its data again. */
export async function write<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const result = await call<T>(method, path, body);
  dispatchEvent(new Event(CHANGED));
  return result;
}

/** Reads `path` and keeps it current. Pass null to read nothing. */
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path });
  const load = useCallback((signal: { stopped: boolean }) => {
    if (!path) return;
    call<T>('GET', path).then(
      (data) => signal.stopped || setState({ path, data }),
      (error: Error) => signal.stopped || setState({ path, error: error.message }),
    );
  }, [path]);
  useEffect(() => {
    let signal = { stopped: false };
    const again = () => { signal.stopped = true; signal = { stopped: false }; load(signal); };
    load(signal);
    addEventListener(CHANGED, again);
    return () => { signal.stopped = true; removeEventListener(CHANGED, again); };
  }, [load]);
  return state.path === path ? state : { path };
}

const localDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
};
export const format = (s: string, options: Intl.DateTimeFormatOptions) => localDate(s).toLocaleDateString('en-GB', options);
/** Issues without a number are stored as "[nn]". */
export const num = (n: string) => (n === '[nn]' ? '' : `#${n}`);
export const named = (name: string, n: string) => `${name} ${num(n)}`.trim();
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** Your decision, or without one, what the issues say. A series with nothing left to read is wrapped. */
export const seriesStatus = (s: { hold: Hold; done: number; total: number; skipped: number }): Status =>
  s.hold === 'wrapped' ? 'read' : (s.hold ?? (!s.done ? 'want' : s.done + s.skipped >= s.total ? 'read' : 'reading'));
export const STATUS: Record<Status, string> = { reading: 'Reading', want: 'To read', read: 'Wrapped', paused: 'Paused', dropped: 'Dropped' };
