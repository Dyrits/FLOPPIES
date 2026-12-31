import type { Publisher, StoryItem } from '../contract.ts';
import type { SeriesRow } from '../state.ts';
import type { Step } from '../ranges.ts';
import type { Standing } from '../status.ts';

/** `parts` are [series, first year if it's needed to tell it apart, first year to show until the series is known, writers]. `runs` are [part, issue numbers], in reading order. `of` is the longer story this one was cut from. */
export interface TimelineEntry {
  id: string; section: number; lane: string; also?: string[]; title: string; when: string; years: number[]; by: string; about: string; how?: string; main?: number;
  parts: (string | number | null)[][]; runs: (string | number)[][]; open?: number; out?: string; next?: string[]; of?: string;
  /** [on sale from, on sale before], where another series of the same name began the same year. */
  sold?: (string | null)[];
}
export interface TimelineData {
  name: string; lanes: { key: string; name: string; color: string; x: number }[]; map: unknown; sections: { title: string; lead: string; lanes: string[] }[]; entries: TimelineEntry[]; sources: string[][];
}
export type { Publisher };
/** One of your own entries, as stored. A part is [series name, year, series id, issue numbers, 1 when new issues join it, writers]. */
export type OwnPart = [name: string, year: number | null, series: number, numbers: string, open: 0 | 1, writers?: string];
export interface OwnRow { id: number; publisher: Publisher; after: string; lane: string; title: string; main: number; about: string; parts: string }

/** An `open` part keeps up with the new issues of its series. */
export interface Part { name: string; year: number | null; began?: number; writers?: string; series: number | null; numbers?: string; open?: boolean }
export interface Entry extends Omit<TimelineEntry, 'parts' | 'runs' | 'open'> { parts: Part[]; list: Step[]; own?: { id: number; after: string }; edited?: boolean; /** What it was put after, if that was your choice. */ after?: string }
/** What you changed in a story that came with the app. The rest still follows the app. */
export interface Edit { title?: string; about?: string; how?: string; lane?: string; after?: string; issues?: { parts: Part[]; list: Step[]; /** Whether the last part grows, which is all that was kept before each part said so itself. */ open: boolean } }
/** `series` is null while nothing is found. `lost` means looked for in vain, though the rest of the story was found. */
export interface Placed extends StoryItem { /** When it went on sale, or else its cover date. */ sold: string | null; series: SeriesRow | null; lost: boolean }
export interface Link { series: number | null; tried: number }
/** A story started or put aside by hand, until something in it is read. Everything else follows from the status of its series. */
export interface Wish { on: boolean; after: number }
/** A story, and where its series stood, before it was started or paused. */
export interface Before { id: string; wish: Wish | null; passed: boolean; series: Standing[] }
/** A story as the editor sends it. `from` says which part of the story it was. */
export interface Wanted { title: string; about: string; how: string; lane: string; main: boolean; after: string; parts: { from: number | null; series: number; numbers: string }[] }
