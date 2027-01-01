# Handoff: Architecture deepenings

Supersedes: none
Workspace: /Volumes/APFS-G-DRIVE/Codelab/Dyrits/FLOPPIES (branch `refactor/architecture-deepenings`)

To resume: read this whole file first. Treat every claim in State not marked verified as unverified, and check it against the Sources. Read the superseded handoff only when something here cannot be resolved from this file and its Sources. Confirm what was in flight and what you will do next with the user before starting. Never edit this file: a later state goes into a new handoff.

## Goal

Implement all eight deepening candidates from the `0.36.16` architecture review without changing observable behavior, preserving the rule that a paused series with zero reads has status "To read" (`want`), and land the result via a pull request against `main`.

## State

- **Work commit (verified via `git log` and `git range-diff`):** `e64d44a` — `Deepen server and web module seams across the app` on branch `refactor/architecture-deepenings`, rebased cleanly with zero conflicts onto `origin/main` (`9702c85`, Floppies `0.36.17`).
- **Code review (verified via independent Standards and Specifications reviewers):**
  - Standards axis: 5 smell findings (`STD-1`–`STD-5`) raised and all 5 verified resolved; 0 open; 0 documented violations (repository documents no coding standards file).
  - Specifications axis: 6 findings (`SPEC-1`–`SPEC-6`) raised and all 6 verified resolved; 0 open.
- **Verification proof (verified via `npm run typecheck`, `npm test`, `npm run build`, isolated worktree falsification, and fresh-context replay):** `documentation/verification/2027-01-01-architecture-deepenings.md`.
  - Overall verdict: `not proven` (7 `proven`, 1 `awaiting human judgment`, 0 `failed`).
  - Rebased tip checks on `e64d44a` (verified by running commands directly): `npm run typecheck` exit 0 (0 errors); `npm test` exit 0 (107 total, 106 passed, 0 failed, 1 skipped Cloudflare-only); `npm run build` exit 0 (Vite built in 128ms).
  - Remaining unautomated check: claim `C8` (live browser visual/interaction parity for Library shelves return-spot, Recommendations row folding/Back return-spot, and Search → Timeline `?story=` navigation + URL cleanup).
- **Working tree:** Clean after committing this handoff and `AGENTS.md`.

## Decisions

- **Preserve all observable behavior and compatibility:** Kept all HTTP routes, JSON payload shapes, CSS selectors, and old export file compatibility unchanged; normalized restored zero-read `paused` series via `pausedOr` after reads are inserted so SQLite, `server/timeline/next.ts`, `server/recommendations.ts`, and the screen all agree on `want` ("To read").
- **No-Metron-login fallback preserved:** `server/state.ts` owns `moved(id)` for stored series, while `server/timeline/lookup.ts` keeps its `comics.second` guard before following `moved:` to a Metron ID.
- **StrictMode-safe return-spot restoration:** `useRowStack` clears its pending restoration ref inside the scheduled animation frame callback (`onRun` in `web/src/rows.ts`) so cancelled StrictMode frames do not drop scroll restoration.
- **Handoffs are shared and committed:** Committed under `.agents/handoffs/` so reviewers and future sessions share one tracked history without dead links from `AGENTS.md`.

## Next

1. Perform the human browser check for claim `C8` on `npm start` (`http://localhost:4747`): verify Library shelves sorting/folding/Back return-spot, Recommendations row folding/filtering/Back return-spot, and Search → Timeline `?story=` opening + URL cleanup.
2. Optionally run `npm run test:cloudflare` if verifying Cloudflare Durable Object runtime before deploy.
3. Review and merge the pull request from `refactor/architecture-deepenings` into `main`, then remove the handoff pointer line from `AGENTS.md` once done.

## Open questions

- None.

## Sources

- Architecture audit report: `documentation/architecture-audit/architecture-audit-2027-01-01-1259.html`
- Verification proof: `documentation/verification/2027-01-01-architecture-deepenings.md`
- Work commit: `e64d44a` (`Deepen server and web module seams across the app`)
- Base commit: `9702c85` (`Floppies 0.36.17: publisher rows headed by logo and count, four new logos (#59)`)
- New seam tests: `test/seams.test.ts`
