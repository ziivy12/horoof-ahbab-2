# حروف مع أحبابك — Complete GitHub & Claude Handoff

**ابدأ بفتح `CLAUDE_START_HERE.md`**. هذه الحزمة هي مشروع المصدر الكامل المتاح من Wix مدمجًا مع أحدث تعديلات غير منشورة وملفات شرح اللعبة، ومُهيّأة لرفعها إلى مستودع GitHub.

## What is actually included

- Source code from the real existing Wix-managed Astro/React/TypeScript website (not a mockup).
- October 30 unpublished source patch already merged into `src/` and `tests/`.
- 28 Arabic riddles in **DRAFT** status in `data/riddles_28_draft.json` (never claim they have been published).
- App icons, static manifests, Arabic UX styling, code for the game UI, host controls, player buzzer, public screen, solo mode, admin UI, and Wix API proxy.
- Detailed handoff, backend/API requirements, GitHub migration instructions, QA plan, and 4 historical mobile design reference screenshots in `docs/`.
- The bundled engine test suite was executed during packaging: **39/39 local tests passed**; no full build or production deployment was executed.

## What is NOT included

- The separate original authoritative game server's source code or its production database/export.
- Live room data, admin passwords, API access tokens, Wix secrets, production configuration.
- Bundled font binary files. The CSS now uses Cairo from Google Fonts; see `docs/ASSETS_AND_FONTS.md`.

**Critical:** GitHub stores the repository; it does not automatically operate a real-time server. Claude must obtain authorized backend/database access or build and deploy a compatible replacement, with secure migrations and real verification.

## First things to tell Claude

1. Read `CLAUDE_START_HERE.md` and every document under `docs/` before changing source files.
2. Inspect the existing code and run tests; preserve the brand, UI, and game rules.
3. Create a *new GitHub repository* from this project or connect the correct user-authorized repository; never push secrets.
4. For independently deployed hosting, replace Wix-specific server dependencies and the Wix backend proxy safely. Do **not** publish the existing Astro source to GitHub Pages expecting multiplayer/API routes to work.
5. Reconstruct the server with the existing `src/shared/engine.ts` game rules and a secure database unless the genuine backend source is supplied.
6. Work in a new deployment until tests pass; do not replace the currently published Wix website without explicit instruction.

## Current known production site

- Name: حروف مع أحبابك
- Site: https://headless-lhsgklwppoe-ziivysony-1409.wix-site-host.com/
- Wix site ID: b6dc195d-91a6-47eb-b3ce-d4d742b072cf
- Wix app/client ID: d4f7052c-6bca-47aa-9436-224d00b72f7f
- Known original source revision: e271da061cc330a225e35b00c65b05099653d947 (2026-10-30)
- This handoff is a source snapshot, **not a verified record of the production site as of the day you deploy**.

## Local source commands

```sh
npm ci
npm run build
```

The current source is tied to Wix Astro and may require Wix-specific environment/CLI setup for builds. Read `docs/DEPLOY_TO_GITHUB_AND_HOSTING.md` for two routes.

No production deployment was performed when this handoff package was assembled.
