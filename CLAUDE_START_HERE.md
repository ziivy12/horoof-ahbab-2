# CLAUDE — MASTER HANDOFF PROMPT (READ THIS FIRST)

You are taking ownership of an existing Arabic RTL quiz-game codebase, **حروف مع أحبابك** (Horoof Ma'a Ahbabak). The owner is migrating future development to **Claude + GitHub**. This archive is a complete handoff of the frontend and shared game engine available to us, with the latest unpublished source patch already merged. It is **not** the original server repository or production database.

## Your mission

1. Read this file, `README.md`, and **every file in `docs/`**. Inspect all existing source and tests. Do not merely recreate the homepage. Retain and extend this exact product and brand.
2. Set up a production-quality GitHub repository and reproducible development environment, with `.env.example`, protected secrets, automated quality checks, a meaningful commit history, and a clear README. Never commit secrets, tokens, full exported production user data, or vendor credentials.
3. Design/implement or import the **authoritative game backend**. Its original source and database are **NOT IN THIS ARCHIVE**. Use `src/shared/engine.ts` as the canonical rules reference, and `docs/INTEGRATION_AND_BACKEND_CONTRACT.md` as the interoperability guide. If authorized access to the old backend is possible, inspect it before deciding how to migrate; otherwise build a compatible new backend and database, test thoroughly, and configure an explicit new endpoint. Do not claim to have migrated data you cannot access.
4. Port or retain the Astro/React frontend (`src/game/App.tsx`, `Admin.tsx`, `styles.css`, `src/pages/index.astro`) and related public assets. When moving away from Wix hosting, replace the Wix-dependent `@wix/essentials`, `@wix/secrets`, Wix Astro hosting adapter, and `src/server/game-proxy.ts` with secure equivalents appropriate to the chosen hosting topology. Never expose the service credential in frontend bundles.
5. Deploy the frontend **and** backend to supported hosting using connected or explicitly authorized accounts and a reliable CI/CD path from GitHub. GitHub Pages alone is insufficient for an SSR API and real-time Socket.IO game server. Do not replace the owner's currently live Wix site or modify its DNS until requested.
6. Test all flows end-to-end and fix defects. Measure buzz and host-action latency; avoid vague performance claims. Verify the new deployment on real phones and at least two simultaneous clients.

## Product and UI identity — must preserve

- Arabic language, `lang=ar`, full RTL. Site title **حروف مع أحبابك** spelled exactly.
- Cairo typography and polished family game-show design: primary purple/violet, Team A green, Team B orange, bright gold selection, generous whitespace, high contrast.
- 28 Arabic letters in a responsive hexagonal board; correctly render **هـ** and **أ**, center glyphs, support 4×4, 5×5 (default), 6×6 boards.
- Team A (green) connects **TOP → BOTTOM**. Team B (orange) connects **LEFT → RIGHT**. These directions must not swap even when color/name changes. Use odd-r hex-neighbor topology and an actual path algorithm.
- Default host name **محمد**; customizable competition and team names/colors, 1/2/3 match wins, timers (0,15,30,45,60,90s), mode standard/hidden, pause/resume, sounds/music, automatic path win, manual result option, new round.
- Two teams with any number of players; unique six-digit room code; host/player/public-display roles; QR invite; host rejoining an existing room by code; secure session reconnection.

## Screens — must remain distinct

**Host:** board, current question and privately viewable answer, first buzzer winner, current team, judgment Correct/Incorrect, timer, room controls, participants, next question, cancellation/replacement, pre-question category help management, pause, undo, next round, leaderboard, public-screen link.

**Player:** mobile-first **جرس** and **مساعدة** as the two main controls, team name and minimal status. **NEVER show the question text**. Do not expose a private correct answer before official reveal, even in the network payload or browser cache. Show immediate *pending/submitted* feedback on buzz but only show winning status when server confirms.

**Public display:** giant responsive board, selected letter, question, team scores, answer timer, accepted first buzzer, auto-revealed answers and winning celebration. No private host token/hidden answer.

## Exact canonical game flow — non-negotiable

1. Host/authorized team selects a vacant hex cell. Server enters `preQuestion` without selecting or exposing any question. This is a help window.
2. Either team, if its once-per-round help credit remains, may request **اختيار فئة**. Host may pick an available category for that single question. Cancel does not spend credit; successful use does. Both teams must not concurrently apply incompatible help; one pending request is resolved authoritatively.
3. Host chooses **عرض السؤال وفتح الأجراس** or applies a valid help request. The server selects an unseen question for the cell's letter (and selected category if applicable), publishes it to host/public display, and opens buzzers **in the same state transition**. No post-reveal help; no extra action required to open buzzers.
4. First server-accepted atomic buzz wins. Start its 0/15/30/45/60/90 second countdown. Ignore duplicate and stale `attemptId`/`commandId` actions.
5. Host marks answer correct: publish answer, award cell to winner, increment score, allow the winning team next cell choice, check for winning hex path.
6. Host marks first attempt wrong or first timer expires: transfer immediately to the *other team* without another buzzer; start opponent timer.
7. Host marks second attempt wrong or second timer expires: do not award cell; automatically reveal the correct answer on the public screen; keep the answer visible until the host changes question/cell.
8. No question repeats in one match, including replacements, undo and help; track IDs AND normalized text fingerprints; do not refund consumed help on undo.
9. Support the existing non-network solo mode (5/10/20/30 questions, 0/15/30/60 timer, 1/2/3 points) with written-answer normalization, feedback, and local personal best.

## Critical UX/performance fixes already attempted in this snapshot

- Unpublished patch refactors the game to `preQuestion`, before question reveal, and includes a frontend flow for category help, player question hiding, improved buzz visual feedback, and server timeout/incorrect resolution.
- Prior site had latency when clicking a letter, tapping a buzzer, changing a question, or revealing answers. **Audit and measure**: browser→Wix proxy→separate game backend (when using Wix), backend DB, transport, rendering; prefer trusted WebSocket push/efficient single-writer room updates. Eliminate needless polls and requests where safe. Preserve fairness, authentication, and semantics.
- Avoid showing question in participant room states. `src/shared/engine.ts::publicState(role)` must distinguish host/display/participant. Do not rely only on hiding DOM elements.
- Updated `src/game/App.tsx`, `src/shared/engine.ts`, `tests/` are designed to work **only with a matching backend update**; merely deploying the frontend will not enable these behaviors reliably.

## Questions, categories and admin

- The production question bank is on the absent backend; not embedded in this archive. Older project README **mentions 1,015 source questions**, but this archive does **not** contain the full production question dataset or guarantee the current total. If the owner provides an export, import it; otherwise create a reviewed and balanced bank, with an eventual goal of 2,000+ well-sourced quality questions.
- Prefer medium/hard for adults 18+, use easy only as explicit fallback. Random categories in normal play; category help constrains only a single selected question.
- Categories: معرفة عامة، اللغة العربية، أمثال شعبية، ألغاز، جغرافيا، علوم، تاريخ، حيوانات وطبيعة، رياضة، الحياة اليومية.
- Draft content is at `data/riddles_28_draft.json`: **28 drafts, not published**. Review factual correctness, ambiguous answers, matching Arabic initial letter, and duplicate text before publishing. Folk proverbs require cultural accuracy; never fabricate famous sayings. Do not auto-publish AI-generated records.
- Admin UI (`src/game/Admin.tsx`) supports secure login, stats, searching/filtering, create/edit, validate, publish/disable, import/export CSV/JSON. Preserve protection; never put a default admin password into the repo.
- Arabic initial matching ignores a leading definite article ال when appropriate; handle alef variants; avoid breaking lexical exceptions; full display answer remains grammatically correct.

## Engineering and security requirements

- Real-time, server-authoritative single-winner buzz, synchronized immutable room revisions, idempotent command IDs, validated actions and roles, atomic writes.
- Persistent rooms and questions; secure session tokens; authenticated host; no trusting `actor.team` or game state supplied by clients; prevent unauthorized `correct`, `reveal`, `start`, and database mutations.
- Database schema/migrations, indexes, backups, rate limiting, input validation, structured tracing/metrics, safe reconnect, timeout and pause handling; no leaked backend token, session, answer, or database password.
- Accessible Arabic UI, mobile widths 320/360/390/430px, tablets and TV, no horizontal overflow. Sound/music optional and subject to browser autoplay restrictions. Maintain PWA manifest and safe asset caching; do not cache live state as though offline.
- Use tested build/lint/typecheck/unit integration/E2E flows. Existing tests in `tests/` are an important starting point. This handoff packaging session ran **39/39 passing engine tests** using TypeScript-to-CommonJS transpilation and Node test runner, plus syntax-transpiled 11 TS/TSX files and validated all 28 riddle objects. **This does not verify the Astro build or backend/production E2E.** Rerun tests in your environment before claiming complete deployment.

## What I need you to deliver

A complete GitHub repository including all frontend source, missing backend service, DB migrations, seed/import tooling, `.env.example`, Docker/dev scripts if appropriate, CI test workflow, README, and deployment instructions. Deploy a working preview URL, demonstrate host + two teams + public display + solo + admin, verify no question/answer leaks, and report exact measured latency. List any missing accounts/credentials or unavailable old production data as blockers instead of fabricating success.

## Order of work

(1) Audit → (2) GitHub repo → (3) Backend/server implementation or authorized import → (4) Frontend integration → (5) data import/review → (6) automated tests → (7) preview deployment → (8) live multi-device verification → (9) production cutover only on owner's authorization.

**Do not start a different game from scratch and call it equivalent. This codebase is the foundation.**
