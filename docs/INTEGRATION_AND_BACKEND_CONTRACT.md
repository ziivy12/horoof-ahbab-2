# Existing architecture and backend integration contract

## Proven source components (available)

- `src/pages/index.astro`: HTML `lang=ar dir=rtl`, loads React client and PWA service worker.
- `src/game/App.tsx`: React app, main screen selection, host/player/display role presentation, API and Socket.IO transport, local browser storage.
- `src/game/Admin.tsx`: question-bank moderator/editor client.
- `src/game/styles.css`, `src/game/Admin.css`: existing styles.
- `src/game/display.ts`, `src/game/useMusic.ts`: letter rendering and audio handling.
- `src/shared/engine.ts`: **game state/roles/actions/board/rules**, including 2026-10-30 pre-question patch.
- `src/shared/questions.ts`: Arabic validation and accepted-answer normalization.
- `src/server/game-proxy.ts`: current Wix server-side API bridge; this relies on Wix elevated secrets and a separate upstream game backend.
- `src/pages/api/[...path].ts`: Astro API entry point.
- `tests/*.test.ts`: Node `node:test` suite for engine rules and help flow.

## Architecture in the existing Wix production design

Browser (React) → same-origin `/api/...` Astro route → `proxyGameRequest` (Wix Astro server) → `https://horoof-ahbab-7k29.ziivy7.chatgpt.site` (separate authoritative game server) → production game room state and question bank.

The Wix secret name is `HOROOF_BACKEND_ACCESS_TOKEN` and is fetched server-side via elevated `@wix/secrets`; **the credential value is not in this package**. The proxy sends it in a protected server-to-server header. When moving hosting, remove the Wix dependency or replace with your chosen hosting's server-side secret store. Prefer a single direct trusted game API/WebSocket origin where possible, using secure visitor authorization, HTTPS/WSS and appropriate CORS/CSRF validation.

**The upstream backend's original source is NOT HERE.** Do not mistake `src/shared/engine.ts` for a complete backend. It only holds pure rules; there are no database persistence layers, room API handlers, authenticated session service or server Socket.IO implementation included.

## Existing frontend endpoints expected (via `/api` prefix)

- `GET /api/health` → `{ transport: 'polling' | ... , ... }` (the frontend uses this to choose polling vs Socket.IO).
- `GET /api/bank/stats` → public question statistics.
- `POST /api/rooms` → create room (`{ config, local }`), return `{ code, token, role, state }` or equivalent used by `saveSession`.
- `GET /api/rooms/:sixDigitCode?token=...` → role-scoped room state with monotonically changing `version` and ideally `revision`, `serverTime`.
- `POST /api/rooms/:code/join` → join player (`{ name, team }`).
- `POST /api/rooms/:code/join-host` → authenticated host rejoin flow; never allow untrusted public escalation.
- `POST /api/rooms/:code/action` → `{ token, action: {id, type, payload} }` → authoritative updated state.
- `POST /api/rooms/:code/buzz` → `{ token, questionId, attemptId }` → atomically accept only first valid buzz.
- `POST /api/rooms/:code/participants/:id` → host-authorized participant team changes or removal.
- `POST /api/solo/start` → create solo challenge (`count`, `timerSeconds`, etc.).
- `POST /api/solo/:id/answer` → submit answer with challenge token/identity/index.
- `POST /api/solo/:id/next` → next solo question.
- `POST /api/admin/login` → secure admin login, no hardcoded passwords.
- `GET /api/admin/questions` → admin question search with filters.
- `POST /api/admin/questions` and `PUT /api/admin/questions/:id` → admin write.
- `POST /api/admin/questions/:id/publish`, `/disable` → publication state.
- `POST /api/admin/validate` → question validation.
- `POST /api/admin/import` → import draft JSON/CSV question records.
- `GET /api/admin/export?format=json|csv` → authorized export.

**Check actual request/response shape in `src/game/App.tsx`, `src/game/Admin.tsx`, and `src/server/game-proxy.ts` before implementing.** This list is a summary, not a replacement for integration tests.

## Socket.IO contract expectations

The React client calls `io()` (same origin in the Wix edition), passes `{ code, token }` in auth, listens to `state`, and emits `heartbeat` every ~10 seconds. A new backend must either support Socket.IO with the same events or change the client and test reconnection accordingly. Rooms should broadcast role-filtered state (host/display/participant) with authoritative revision and server timestamp.

## Core game phases after the unpublished patch

`waiting → selecting → preQuestion → buzzing → answering/opponent → resolved/selecting → roundComplete → matchComplete`. There can be a closed `question` state for manual stop and a `preQuestion` state for category help. Consult the actual engine Phase type and `applyCommand` switch statement for complete legal transitions.

**Pre-question compatibility hazard:** The currently published backend may have the older `select → buzzing` behavior. Frontend patch uses `select → preQuestion → beginQuestion`; deploy new backend and frontend together with an explicit compatibility strategy.

## State security concerns

Do not send unrevealed question/answer from participant APIs. For display, question text may be shown only after `beginQuestion`. For host, private answer is allowed. Question/result display should be controlled by server-projected public state, not just hidden by CSS. Never trust a client-supplied team, role, command type, timer, or winner; authorize server-side for the room and session. Design atomic compare-and-swap or transactional room updates so race presses cannot both win.

## Missing database

No schema or production DB dump is bundled. The replacement should define at least: `questions`, `rooms`, `room_participants`/sessions, current game state, command idempotency, and durable question usage; add safe migrations, backups, indexes and retention. Any proposed schema is *new work*, not an export of the original DB.
