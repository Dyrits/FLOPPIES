import { useEffect, useRef, useState } from 'react';
import { format, named, write } from '../api.ts';

export const day = (d: string) => format(d, { day: 'numeric', month: 'long', year: 'numeric' });
/** One-shots read better without their number. */
export const called = (name: string, n: string, only = false) => (only && n === '1' ? name : named(name, n));
/** Looks up one series after another until nothing is left to find, so that issues can be ticked. */
export function useLookup(todo: { entry: string; part: number } | undefined) {
  const [error, setError] = useState('');
  const key = todo && !error ? `${todo.entry}/${todo.part}` : '';
  /** Pressed by you: the server then looks even where it just failed. */
  const again = useRef(false);
  useEffect(() => {
    if (!key) return;
    let stopped = false;
    const [entry, part] = key.split('/');
    // Leaving straight away should cost nothing.
    const timer = setTimeout(() => {
      const body = { part: Number(part), ...(again.current && { again: true }) };
      again.current = false;
      write('POST', `/api/timeline/story/${entry}/match`, body).catch((e: Error) => stopped || setError(e.message));
    }, 250);
    return () => { stopped = true; clearTimeout(timer); };
  }, [key]);
  return { error, retry: () => { again.current = true; setError(''); } };
}
