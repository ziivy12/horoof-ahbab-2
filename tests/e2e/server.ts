// Disposable server for browser tests: in-memory database, fixture questions, built frontend.
import {readFileSync} from 'node:fs';
import {buildApp, defaultStaticDir} from '../../server/app';
import {migrate, openDb} from '../../server/db';
import {hashPassword} from '../../server/security';
import {fixtureQuestions} from '../server/harness';

const db = await openDb();
await migrate(db);
const {app, bank} = await buildApp({db, sessionSecret: 'e2e-only-secret', adminPasswordHash: await hashPassword('e2e-only-password'), staticDir: defaultStaticDir(), relaxedLimits: true});
// The longest clue in the bank, so the smallest phone is tested with it.
const longest = JSON.parse(readFileSync('data/starter_questions_draft.json', 'utf8')).map((q: {hint: string}) => q.hint).sort((a: string, b: string) => b.length - a.length)[0];
await bank.importRecords(fixtureQuestions(6).map((q: object) => ({...q, hint: longest})), {preserve: true});
await app.listen({port: 3100, host: '127.0.0.1'});
