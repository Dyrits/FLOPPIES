import type { Publisher } from './contract.ts';
import { TIMELINE as ARTIFACT } from './timeline-data.ts';
import { VALIANT } from './timeline-valiant.ts';
import type { TimelineData } from './timeline/types.ts';

/** The reading order of each publisher. Marvel and DC come from the artifact, Valiant from scripts/valiant.cjs. */
export const TIMELINE: Record<Publisher, TimelineData> = { ...ARTIFACT, valiant: VALIANT };
export const isPublisher = (value: unknown): value is Publisher => typeof value === 'string' && Object.hasOwn(TIMELINE, value);
