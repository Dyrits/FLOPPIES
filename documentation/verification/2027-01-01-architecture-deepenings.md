# Proof: Architecture deepenings (8 candidates from 0.36.16 review)

- **Verdict:** not proven (7 proven, 1 awaiting human judgment, 0 failed)
- **Work:** working tree on `231787d` (`refactor/architecture-deepenings`)
- **Agreement:** `documentation/architecture-audit/architecture-audit-2027-01-01-1259.html` and user instructions: implement all 8 deepenings without changing observable behavior, keeping paused series with 0 reads as "To read" (`want`).
- **Environment:** macOS (Darwin), Node `v26.15.1`, TypeScript `7.1.2`, Vite `8.4.6`, local in-memory SQLite (`node:sqlite`) and stand-in GCD/Metron HTTP server (`test/fake.ts`).
- **Date:** 2027-01-01

## Claims

| # | Claim | Source | Verdict |
| --- | --- | --- | --- |
| C1 | `state` owns typed JSON notes, `moved:` resolution, automatic `lists` invalidation on non-skip `issues` writes, and `retries` cache coherence; `order.namedByStories` gathers story-named issues without `notes.ts` or `moved.ts`. | Audit C1 & C7 | proven |
| C2 | `seriesStatus` in `server/status.ts` is shared across server and screen; paused with 0 reads resolves to `'want'` ("To read") in `seriesStatus`, `backup.restore` (SQLite), `timeline/next.ts`, and `recommendations`; `log.decide` is transactional and rejects invalid `hold` (including explicit `undefined`). | Audit C6 & user clarification | proven |
| C3 | `backup.restore` delegates timeline export restoration behind `timeline.restoreExport`, rejects corrupt JSON even on already-present non-timeline notes with HTTP 400 + rollback, and remains backward-compatible with old exports. | Audit C3 & Req 2 | proven |
| C4 | `createTimeline` exposes its collapsed interface (`create`, `update`, `remove`, `patch`, `undo`), `app.ts` has zero raw SQL (`GET /api/new` -> `comics.newThisWeek`), and `covers` accepts an injected `fetch` adapter. | Audit C4 & C7 | proven |
| C5 | `web/src/rows.ts` + `useRowStack`/`Row` unify foldable rows and `<StrictMode>`-safe return-spot restoration, and `web/src/timeline/view.ts` + `find.ts` (`matchesCreator`) own pure timeline view filtering, section folding, and `?story=` parsing. | Audit C2 & C5 | proven |
| C6 | `server/contract.ts` guards all five previously untyped endpoints (`ComicSearch`, `SearchCovers`, `NewIssue`, `RecommendationsStanding`, `ResolvedRecommendation`) at typecheck time and the production Vite bundle builds cleanly. | Audit C8 & Req 2 | proven |
| C7 | All 101 pre-existing HTTP, timeline, backup, state, refresh, requests, Metron, DB upgrade, and find tests pass with zero regressions. | User request ("keep all functional") | proven |
| C8 | Live browser interaction and visual parity for Library shelves return-spot, Recommendations row folding + Back scroll return, and Search → Timeline `?story=` navigation + URL cleanup match pre-refactor behavior. | Audit C2, C5 & Req 2 | awaiting human judgment |

## Evidence

### C1: `state` ownership of notes, `moved:`, `lists` invalidation, `retries`, and `order.namedByStories`

- **Check:** `node --test test/seams.test.ts test/state.test.ts test/requests.test.ts`
- **Shown able to fail:**
  - Before-state (`231787d` in separate worktree): `node --test test/seams.test.ts` failed with `ERR_MODULE_NOT_FOUND` (missing new modules and `state` interface).
  - Mutation (separate worktree): removing `dropList(seriesId);` in `server/state.ts` failed `state owns typed JSON notes, moved-series lookup, list invalidation, and retries coherence`.
- **Result:** Exit code 0; `state owns typed JSON notes...`, `order.namedByStories...`, `test/state.test.ts` (1/1), and `test/requests.test.ts` (10/10) passed.
- **Reproduced:** Fresh-context subagent (`Proof Reproducer`) reran `## Reproduce`; matched (`106` passed, `0` failed, `1` skipped).

### C2: Shared `seriesStatus`, paused-with-0-reads = `'want'`, and transactional `log.decide`

- **Check:** `node --test test/seams.test.ts test/backup.test.ts test/timeline.test.ts`
- **Shown able to fail:**
  - Mutation (separate worktree): changing `s.hold === 'paused' && !s.done ? 'want'` to `'paused'` in `server/status.ts` failed `seriesStatus treats paused with zero reads as To read, and backup restore normalizes it in SQLite`.
- **Result:** Exit code 0; `seriesStatus` asserts `'want'` for `{ hold: 'paused', done: 0 }`, `backup.restore` normalizes 0-read paused series to `null` while keeping read-paused series `'paused'`, and `log.decide(1, { hold: undefined })` throws HTTP 400.
- **Reproduced:** Fresh-context subagent (`Proof Reproducer`) reran `## Reproduce`; matched (`106` passed, `0` failed, `1` skipped).

### C3: Backup restore behind `timeline.restoreExport` with rollback on corrupt JSON

- **Check:** `node --test test/seams.test.ts test/backup.test.ts`
- **Shown able to fail:**
  - Mutation (separate worktree): deferring `exportJson(value)` inside `if (state.note(key) === null)` in `server/backup.ts` failed `seriesStatus treats paused with zero reads as To read, and backup restore normalizes it in SQLite` (the corrupt-JSON rollback assertion).
- **Result:** Exit code 0; 4/4 `test/backup.test.ts` tests and the corrupt-JSON rollback assertion in `test/seams.test.ts` passed.
- **Reproduced:** Fresh-context subagent (`Proof Reproducer`) reran `## Reproduce`; matched (`106` passed, `0` failed, `1` skipped).

### C4: Collapsed `createTimeline` interface, zero raw SQL in `app.ts`, injected `covers` fetch adapter

- **Check:** `node --test test/app.test.ts test/timeline.test.ts test/refresh.test.ts` and `grep -n 'db\.prepare' server/app.ts`
- **Shown able to fail:** `grep -n 'db\.prepare' server/app.ts` matched line 95 (`SELECT 1 FROM issues WHERE id = ?`) on `231787d` and returns no matches (exit 1) on the end state.
- **Result:** Exit code 0 on all tests; `test/app.test.ts` tests `createCovers` directly with an injected `load` adapter; zero `db.prepare` occurrences remain in `server/app.ts`.
- **Reproduced:** Fresh-context subagent (`Proof Reproducer`) reran `## Reproduce`; matched (`106` passed, `0` failed, `1` skipped).

### C5: Unified foldable rows (`web/src/rows.ts`) and pure timeline view state (`web/src/timeline/view.ts`, `web/src/find.ts`)

- **Check:** `node --test test/seams.test.ts test/find.test.ts`
- **Shown able to fail:**
  - Before-state (`231787d` worktree): `test/seams.test.ts` failed (`ERR_MODULE_NOT_FOUND`).
  - Mutation (separate worktree): removing `adapter.scrollBy(hit.top - spot.top);` in `web/src/rows.ts` and removing `clearFind ? new Set<number>() : ` in `web/src/timeline/view.ts` failed both `rows return-spot...` and `timeline view state...` tests in `test/seams.test.ts`.
- **Result:** Exit code 0; all `rows.ts`, `timeline/view.ts`, and `find.ts` tests passed (including `<StrictMode>`-safe cancellation via `onRun`).
- **Reproduced:** Fresh-context subagent (`Proof Reproducer`) reran `## Reproduce`; matched (`106` passed, `0` failed, `1` skipped).

### C6: `server/contract.ts` endpoint typing and production build

- **Check:** `npm run typecheck && npm run build`
- **Shown able to fail:**
  - Mutation (separate worktree): renaming `mine: boolean` to `owned: boolean` in `NewIssue` (`server/contract.ts`) caused `npm run typecheck` to fail with `server/comics.ts(150,5): error TS2322` and `web/src/comics.tsx(205,204): error TS2339`.
- **Result:** Exit code 0; `tsc --noEmit` reported 0 errors and `vite build` produced `dist/` cleanly in 115ms.
- **Reproduced:** Fresh-context subagent (`Proof Reproducer`) reran `## Reproduce`; matched (`106` passed, `0` failed, `1` skipped).

### C7: Full regression suite

- **Check:** `npm test`
- **Shown able to fail:** Demonstrated by Mutations 1–4 above in isolated worktrees.
- **Result:** Exit code 0; 107 total, 106 passed, 0 failed, 1 skipped (`on Cloudflare nothing is served without the password`, skipped when `LONGBOX_ON !== 'cloudflare'`).
- **Reproduced:** Fresh-context subagent (`Proof Reproducer`) reran `## Reproduce`; matched (`106` passed, `0` failed, `1` skipped).

### C8: Live browser interaction and visual parity

- **Check:** Requires manual browser check on `npm start` (`http://localhost:4747`): Library shelves sort/fold/Back return-spot, Recommendations row fold/filter/Back return-spot, and Search → Timeline `?story=` navigation + URL cleanup.
- **Shown able to fail:** N/A (human visual/interaction check).
- **Result:** Awaiting human judgment.
- **Reproduced:** N/A.

## Regressions

| Check | Command | Starting commit (`231787d`) | End state |
| --- | --- | --- | --- |
| Typecheck | `npm run typecheck` | pass | pass |
| Test suite | `npm test` | pass (101 pass, 1 skipped) | pass (106 pass, 1 skipped) |
| Production build | `npm run build` | pass | pass |

## Not proven

- **C8 (awaiting human judgment):** Live browser appearance and interaction feel for Library shelves, Recommendations foldable rows + Back scroll return, and Search → Timeline `?story=` navigation need a human eye in the running app (`npm start`).

## Reproduce

```sh
npm run typecheck
npm test
npm run build
! grep -n 'db\.prepare' server/app.ts
```

## New files

- `test/seams.test.ts` (direct seam tests for `state`, `order.namedByStories`, `seriesStatus`, `backup.restore`, `log.decide`, `web/src/rows.ts`, `web/src/timeline/view.ts`, and `web/src/find.ts`)
- `documentation/verification/2027-01-01-architecture-deepenings.md` (this proof)
