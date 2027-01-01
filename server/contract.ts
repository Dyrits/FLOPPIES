// What the server answers, as the screen reads it. Types only: nothing here ends up in either build.

export type Publisher = 'marvel' | 'dc' | 'valiant';
/** What you decided about a series. */
export type Hold = 'reading' | 'paused' | 'wrapped' | 'dropped' | null;
/** How a series appears on the shelf, from your decision and the issues read. */
export type Status = 'want' | 'reading' | 'read' | 'paused' | 'dropped';

// ---- comics
export interface Issue { id: number; seriesId: number; number: string; title: string; coverDate: string | null; storeDate: string | null; skipped: number; hasCover: number; reads: number }
export interface SeriesInfo { id: number; name: string; year: number | null; yearEnd: number | null; publisher: string | null; type: string | null; language: string; description: string; inLibrary: number; hold: Hold; syncedAt: number }
export interface Series extends SeriesInfo { issues: Issue[] }
/** A series in your library. */
export interface ShelfSeries { id: number; name: string; year: number | null; publisher: string | null; hold: Hold; total: number; done: number; skipped: number; coverId: number | null; nextId: number | null; nextNumber: string | null }
/** What a series without a description is about, from the synopsis of its first issue. */
export type Synopsis = { number: string; text: string } | null;
/** A series a search found. */
export interface FoundSeries { id: number; name: string; year: number; yearEnd: number | null; publisher: string | null; language: string; count: number; inLibrary: boolean }
export interface ComicSearch { best: FoundSeries[]; more: FoundSeries[] }
export type SearchCovers = Record<number, number>;
/** An issue released in a given week. */
export interface NewIssue { id: number; seriesId: number; name: string; number: string; hasCover: boolean; mine: boolean }

/** What the database says about one issue. */
export type { Details } from './source.ts';

// ---- looking back
/** Someone or a character in what you read. */
export interface Known { name: string; role: 'writers' | 'artists' | 'characters'; series: { id: number; name: string; year: number | null; issue: number; n: number }[] }
export interface Bar { label: string; n: number; id?: number }
export interface Stats { issues: number; series: Bar[]; publishers: Bar[]; characters: Bar[]; writers: Bar[]; artists: Bar[]; known: number; all: number; /** What is still to be fetched all comes from Metron, so it goes quickly. */ quick: boolean }

/** What a restore added. */
export interface Restored { series: number; reads: number; skips: number; stories: number }

// ---- recommendations
export interface RecommendationsStanding { removed: string[]; read: string[]; dropped: string[] }
export interface ResolvedRecommendation { series: number | null; title: string }

// ---- the timeline
export interface Lane { key: string; name: string; color: string; x: number }
export interface MapData {
  h: number; end: number; Y: Record<string, number>; uni: [string, [number, number][], [string, number, 'start' | 'end', number][]][]; cross: [string, string, number][];
  box?: { lane: string; a: number; b: number; y: number; h: number; label: string }; years: number[]; from?: number;
}
/** A story in the list. */
export interface TimelineStory { id: string; section: number; lane: string; also: string[]; title: string; by: string; about: string; how: string; year: number | null; issues: string[]; total: number; read: number; finished: boolean; passed: boolean; out: boolean; sale: string | null }
/** An issue to read, and the story it is in. */
export interface NextIssue { entry: string; title: string; name: string; part: number; number: string; issue: number | null; hasCover: boolean; tried: boolean }
export interface ReadingCard extends NextIssue { read: number; total: number }
export interface TimelinePage {
  name: string; lanes: Lane[]; map: MapData; sections: { title: string; lead: string; lanes: string[] }[]; sources: [string, string][];
  /** Those you removed. */ gone: { id: string; title: string }[]; reading: ReadingCard[]; direct: ReadingCard | null; then: NextIssue[]; entries: TimelineStory[];
}
/** How far you are with a series of a story. */
export interface SeriesProgress { id: number; name: string; year: number | null; hold: Hold; inLibrary: number; total: number; done: number; skipped: number }
export interface StoryPart { name: string; year: number | null; numbers: string; written: string; /** You chose its series yourself. */ fixed: boolean; series: SeriesProgress | null; missing: number; tried: boolean; corrected: boolean }
export interface StoryItem { part: number; number: string; issue: number | null; read: number; skipped: boolean; hasCover: boolean; date: string | null; out: boolean }
/** A story opened. */
export interface StoryDetails {
  id: string; publisher: Publisher; title: string; when: string; by: string; about: string; how: string; main: boolean; lane: string; passed: boolean; out: string | null; coming: [string, string] | null;
  own: { id: number; after: string } | null; edited: boolean; parts: StoryPart[]; items: StoryItem[]; /** The stories it follows, and those that follow it. */ before: string[]; after: string[];
}
