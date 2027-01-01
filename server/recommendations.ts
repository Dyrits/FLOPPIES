import { HttpError } from './errors.ts';
import type { State } from './state.ts';
import { createNotes } from './timeline/notes.ts';

/** The series recommended to you are part of the screen. All that is stored is which of them you took off the list. */
export function createRecommendations(state: State) {
  const { setNote, noted } = createNotes(state);
  return {
    removed: () => [...noted('unrecommended').keys()],
    remove(id: unknown, removed: unknown) {
      if (typeof id !== 'string' || id.length > 200 || !/^[a-z0-9-]+\/\S+$/.test(id) || typeof removed !== 'boolean') throw new HttpError(400, 'Say which series.');
      setNote(`unrecommended:${id}`, removed ? 1 : null);
    },
  };
}
