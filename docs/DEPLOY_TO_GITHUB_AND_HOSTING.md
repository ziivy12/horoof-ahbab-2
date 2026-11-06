# GitHub + hosting migration — practical plan

## 1. GitHub is the source repository, not the full hosting solution

Create an owner-controlled private GitHub repository first. Commit only source, documentation, example config and reviewed draft riddles. The `.gitignore` excludes environment credentials, local tooling, `node_modules`, build outputs and fonts. Do not commit secret values, session tokens, admin passwords, or raw production user data.

## 2. Choose a deployment route deliberately

**Route A: Keep existing Wix Headless hosting**

Use the original site's `wix.config.json`, compatible Wix Node environment, `npm ci`, Wix-managed Astro build, `.wix/build-metadata.json` + `dist/`, and Wix release workflow. The **separate backend must be upgraded first or together** with new `preQuestion` rules. Preserve existing domain and room data. No static drop: it removes the SSR API proxy.

**Route B: Host independently, maintain source on GitHub (the owner asked for this)**

Provision a frontend hosting platform that supports Astro SSR/API routes and a real-time Node service that supports WebSockets/Socket.IO plus PostgreSQL or compatible persistent DB. Either (1) same-origin frontend + backend behind one reverse proxy, or (2) separate HTTPS/WSS origins with secure auth and precise CORS. Frontend can be an Astro app with adapter appropriate to the new host, but the Wix-specific secret proxy and adapter must be removed or replaced. Configure GitHub Actions to build/test, then deploy both services and migrate data only with explicit authority.

**GitHub Pages is not enough** for backend rooms, `POST /api/rooms`, Socket.IO, SSR and database-driven question administration. Hosting static `dist/client` alone breaks the current app.

## 3. Dependencies and local developer setup

The source `package.json` came from the Wix Astro project. Run on a version of Node that satisfies the installed package engines; check the `engines` requirements and update lockfiles under test. The original notes mention Node >=24.18 for the Wix CLI; don't assume the machine's default Node is sufficient. Install dependencies with `npm ci`. For a Wix build, follow the official Wix environment setup and CLI authentication, with private local `.env.local` and secret manager. For other hosting, replace the Wix integrations, configure new adapter and backend URL, then run `npm run build` plus tests.

## 4. Required environment variables (suggested names for the new service)

See `.env.example`. `BACKEND_BASE_URL`, `DATABASE_URL`, `SESSION_SIGNING_SECRET`, `ADMIN_PASSWORD_HASH`, `CORS_ALLOWED_ORIGIN`, `PORT`, plus any Redis URL, are examples for Claude's newly built backend. Do not use placeholders as live credentials. Treat any old `HOROOF_BACKEND_ACCESS_TOKEN` as a Wix-side secret only; retrieve its actual value from the account's secret manager if intentionally retaining that backend.

## 5. CI/CD verification gates

- Install dependencies reproducibly; lint/type-check; run Node engine tests.
- Integrate server tests: two concurrent buzzers, no double winner, admin rights, help window and automatic reveal after two failures.
- Run browser E2E at 320px, 390px, desktop and public-TV width.
- Test backend deploy + frontend preview against a staging DB; create real room and join on two devices.
- Verify complete question dataset import (quantity, deduplication, alphabet coverage, DRAFT vs PUBLISHED) before announcing totals.
- Test latency separately: browser→frontend API, frontend API→backend, DB, event push, visible button response.
- Prepare backup and rollback. Change production domain only after approval.

## 6. Code resources inside this package

- `src/` — complete available frontend and shared game-rule source.
- `tests/` — inherited/updated tests; must be re-run, not assumed pass.
- `data/` — 28 non-published riddles.
- `docs/` — precise product description, API contract, source history, QA and assets guidance.
- `public/` — icons and PWA files but no font binaries.

## 7. GitHub CLI examples (only if CLI is installed and signed in)

```bash
git init
git add .
git commit -m "Import Horoof source and unpublished game improvements"
# Create an owner-controlled repository in GitHub or with gh repo create after login.
# Then add the remote and push after reviewing changes, ignores, and secret checks.
```

These commands do not publish a live site by themselves. Do not invent a repository URL or claim deployment success without verifying it.
