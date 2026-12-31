import type { State } from '../state.ts';

/** What you decided about the timeline, stored as "kind:what" with a JSON value. */
export function createNotes(state: State) {
  const { db } = state;
  const note = <T,>(key: string) => { const value = state.note(key); return value === null ? null : (JSON.parse(value) as T); };
  const setNote = (key: string, value: unknown) => void (value === null ? db.prepare('DELETE FROM timeline_notes WHERE key = ?').run(key) : db.prepare('INSERT OR REPLACE INTO timeline_notes (key, value) VALUES (?, ?)').run(key, JSON.stringify(value)));
  /** Every note of one kind, by what follows "kind:". */
  const noted = <T,>(kind: string) => new Map([...state.notes()].flatMap(([key, value]) => (key.startsWith(`${kind}:`) ? [[key.slice(kind.length + 1), JSON.parse(value) as T] as const] : [])));
  return { note, setNote, noted };
}
export type Notes = ReturnType<typeof createNotes>;
