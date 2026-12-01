// Pages served from another origin (the Wix site) may call the game server; any other origin may not.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {buildApp} from '../../server/app';
import {migrate, openDb} from '../../server/db';

const SITE = 'https://hooroof.net';
let url = '', close: () => Promise<void>;
before(async () => {
  const db = await openDb();
  await migrate(db);
  const built = await buildApp({db, sessionSecret: 'test-only-secret', publicOrigin: `${SITE}, https://www.hooroof.net`, relaxedLimits: true});
  await built.app.listen({port: 0, host: '127.0.0.1'});
  url = `http://127.0.0.1:${(built.app.server.address() as {port: number}).port}`;
  close = async () => {await built.close(); await db.close();};
});
after(() => close());

test('a listed site gets a preflight answer and CORS headers', async () => {
  const preflight = await fetch(url + '/api/rooms', {method: 'OPTIONS', headers: {Origin: SITE, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'}});
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), SITE);
  assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /Content-Type/);
  const health = await fetch(url + '/api/health', {headers: {Origin: 'https://www.hooroof.net'}});
  assert.equal(health.headers.get('access-control-allow-origin'), 'https://www.hooroof.net');
});

test('another site gets no CORS headers and its writes are refused', async () => {
  const health = await fetch(url + '/api/health', {headers: {Origin: 'https://evil.example'}});
  assert.equal(health.headers.get('access-control-allow-origin'), null);
  const write = await fetch(url + '/api/rooms', {method: 'POST', headers: {Origin: 'https://evil.example', 'Content-Type': 'application/json'}, body: '{}'});
  assert.equal(write.status, 403);
});
