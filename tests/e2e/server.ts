// Disposable server for browser tests: in-memory database, fixture questions, built frontend.
import {buildApp, defaultStaticDir} from '../../server/app';
import {migrate, openDb} from '../../server/db';
import {hashPassword} from '../../server/security';
import {fixtureQuestions} from '../server/harness';

const db = await openDb();
await migrate(db);
const {app, bank} = await buildApp({db, sessionSecret: 'e2e-only-secret', adminPasswordHash: await hashPassword('e2e-only-password'), staticDir: defaultStaticDir(), relaxedLimits: true});
await bank.importRecords(fixtureQuestions(6), {preserve: true});
await app.listen({port: 3100, host: '127.0.0.1'});
