# Authoritative backend — NOT INCLUDED IN ORIGINAL SOURCE

This folder is intentionally documentation-only. The existing Wix project communicates with a separate ChatGPT Sites backend through `src/server/game-proxy.ts`. The server's own handlers, real-time Socket.IO implementation, database migrations, question bank and private credentials were **not part of the supplied export**.

Claude must either import genuine authorized server source or implement a tested replacement that matches `docs/INTEGRATION_AND_BACKEND_CONTRACT.md` and the rules in `src/shared/engine.ts`. Never claim that this placeholder is a working backend.
