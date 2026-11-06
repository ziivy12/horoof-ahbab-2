# Source provenance and delivery status

## Timeline known from provided files and conversation

- **Original source ZIP:** `repository-e271da061cc330a225e35b00c65b05099653d947.zip`, 2026-10-30, 33 file entries before font exclusion. This is the Wix Code Store Astro frontend and shared engine at known revision `e271da061cc330a225e35b00c65b05099653d947`.
- **Unpublished patch ZIP:** `horoof_updated_source_patch.zip`, 2026-10-30, 10 file entries: modified game engine, App, Admin, CSS, tests, 28 riddles and source patch explanation. These overrides were applied to this handoff's `src/` and `tests/`.
- **Unpublished draft riddles:** `data/riddles_28_draft.json` from patch. 28 records in `draft` status, not imported into production.
- **This unified handoff ZIP:** intended for Claude/GitHub migration, not for uploading directly into Wix as a static site.

## State of work

- **Actual Wix production deployment:** no publication of the latest patch has been verified; do not assert the features are live.
- **Backend:** original running separate server identified in `src/server/game-proxy.ts`, but its source code and production DB export are **missing**.
- **Questions:** the original README references an earlier source bank of 1,015 questions, but neither the full bank nor any current production count is in this handoff. The number 2,000 is a target, not an achieved count.
- **Fonts:** font binaries intentionally excluded; CSS uses a remotely delivered Cairo face; see `ASSETS_AND_FONTS.md`.
- **Testing:** during this packaging session, 39/39 Node-based engine tests passed after transpiling the TypeScript engine/tests with the global TypeScript compiler to CommonJS and running Node’s built-in test runner. 11 TS/TSX source files were also syntax-transpiled with no diagnostics, and all 28 riddle drafts passed the structural `validateQuestion` check. This is **not** a full Astro build, backend integration or production E2E test; Claude must still rerun and extend tests in the target environment.
- **Deployment:** none was performed by assembling this package.
- **Visual references:** added four historical mobile website screenshots under `docs/reference-images/`; these should not be treated as a final verified production capture.

## What Claude must not do

- Don't reconstruct absent proprietary backend behavior from made-up facts or claim data migration without backup/export.
- Don't publish frontend patch alone against an old server expecting `select → buzzing`.
- Don't copy `wix.config.json` into an unrelated production hosting environment expecting it to work.
- Don't upload this source as a **static Wix drop**, which would replace the current server-rendered site and remove API routes.
- Don't silently publish draft questions or expose private answers to participants.
- Don't destroy the current live Wix site; maintain a rollback path and ask before final cutover.
