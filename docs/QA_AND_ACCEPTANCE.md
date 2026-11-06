# Acceptance checks before telling the owner the game is complete

## Structure and security

- Brand name is exactly «حروف مع أحبابك» in title/header/manifest; Arabic RTL and Cairo on mobile/desktop.
- Backend authority is server side; host sessions and admin token verified, role spoofing rejected.
- No secret or unrevealed answer in the player GET payload, browser source, or Socket.IO events.
- Wix-specific dependencies removed safely if using non-Wix hosting; `npm run build` works in the chosen hosting environment.
- Protected secret store, backup/migration and frontend/backend version compatibility documented.

## Game flow (test against real backend)

- Host creates room (six digits); two participants join opposite teams; public screen connects.
- Pre-question category help exists **before** question is selected/exposed; both team credits independently tracked.
- Help is consumed only on successful apply; disabled after `beginQuestion`; cancel doesn't consume.
- New question automatically opens buzzers; never require extra button once visible under normal flow.
- Two near-simultaneous presses: one winner, exactly one accepted event, late/stale buzz rejected.
- Wrong first answer transfers automatically to opponent without extra buzz; timer starts.
- Wrong second answer (or timeout) reveals correct answer on TV/public without manual Reveal click.
- Correct answer awards hex cell and next selection to winner; undo respects rule safeguards.
- Green builds top-to-bottom; orange left-to-right. No false wins on diagonal corner-only contacts.
- Question or answer not duplicated in same competition, even after replace/help/undo/rejoin.
- 4x4 / 5x5 / 6x6 and 1/2/3 wins work as expected.
- Host rejoin, refresh/reconnect, pause/resume maintain state and timer.
- Solo 5/10/20/30 question play, timed/untimed, accepted Arabic forms, final scores.
- Admin question editing/validation/status/import/export secure; drafts not playable until published.

## Layout

- 320px, 360px, 390px, 430px, tablet, desktop, 1080p TV.
- Participant view's primary actions are clearly «جرس» and «مساعدة»; question text absent.
- Arabic letters centered, «هـ» and «أ» correct; no horizontal scroll or overlapped buttons.
- Sound toggles respect browser playback restrictions; PWA does not cache live state.

## Measured performance, not assumptions

Record P50/P95 timings in staging for: select cell→preQuestion, beginQuestion→display question, player click→acknowledged buzz, server accepted buzz→host display, host incorrect→second team turn, second incorrect→public answer. Capture endpoint timings, render timings and regional RTT; avoid promising zero latency.

## Test provenance

During packaging, **39/39 local logic tests passed** using a global TypeScript transpilation into CommonJS plus `node --test` on the resulting JavaScript files. Additionally 11 TS/TSX source files had successful syntax transpilation, and 28 draft riddle objects passed `validateQuestion`. This is **not** a full dependency installation, Astro SSR build, production deployment or backend E2E run. Claude must run tests itself on its chosen stack and provide reproducible command output, versions, and actual production checks.
