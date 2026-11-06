import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {buildApp, defaultStaticDir} from './app';
import {migrate, openDb} from './db';
import {newToken} from './security';

const production = process.env.NODE_ENV === 'production';
const required = (name: string) => {
  const value = process.env[name];
  if (!value) {console.error(`Missing required environment variable ${name}`); process.exit(1);}
  return value;
};
const databaseUrl = production ? required('DATABASE_URL') : process.env.DATABASE_URL;
const sessionSecret = production ? required('SESSION_SIGNING_SECRET') : process.env.SESSION_SIGNING_SECRET || newToken();

const db = await openDb(databaseUrl, join(process.cwd(), '.data', 'pglite'));
const migrated = await migrate(db);
const {app, close, bank} = await buildApp({
  db, sessionSecret, adminPasswordHash: process.env.ADMIN_PASSWORD_HASH, publicOrigin: process.env.PUBLIC_SITE_ORIGIN,
  staticDir: defaultStaticDir(), release: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? process.env.RELEASE, trustProxy: production
});
// Trial databases only: each start replaces the seeded bank with the file in this release, so a
// reviewed question update reaches the preview. Questions added in the portal are left alone.
// Production leaves this unset.
if (process.env.SEED_PREVIEW_QUESTIONS === 'yes') {
  await db.query("delete from questions where id like 'starter-%' or id like 'draft-riddle-%'");
  await bank.reload();
  const records = JSON.parse(readFileSync(join(process.cwd(), 'data', 'starter_questions_draft.json'), 'utf8'));
  const report = await bank.importRecords(records.map((record: object) => ({...record, status: 'published'})), {preserve: true});
  console.log(JSON.stringify({level: 'info', msg: 'preview bank seeded', imported: report.imported, rejected: report.rejected.length}));
}
const port = Number(process.env.PORT || 3000);
await app.listen({port, host: '0.0.0.0'});
console.log(JSON.stringify({level: 'info', msg: 'listening', port, migrated, published: bank.playable.length, database: databaseUrl ? 'postgres' : 'pglite'}));

let closing = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => {
  if (closing) return;
  closing = true;
  void close().then(() => db.close()).finally(() => process.exit(0));
});
