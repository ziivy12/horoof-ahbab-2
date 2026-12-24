import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Bank} from '../../server/bank';
import {migrate, openDb} from '../../server/db';

// During a deploy the old and new servers share one database and both seed it on start.
test('two servers seeding the same database at once both start with the full bank', async () => {
  const db = await openDb();
  try {
    await migrate(db);
    const records = JSON.parse(readFileSync(join(process.cwd(), 'data', 'starter_questions_draft.json'), 'utf8'))
      .map((record: object) => ({...record, status: 'published'}));
    const first = new Bank(db), second = new Bank(db);
    // Both read the empty table before either one inserts.
    await Promise.all([first.reload(), second.reload()]);
    await Promise.all([first.importRecords(records, {preserve: true}), second.importRecords(records, {preserve: true})]);
    assert.ok(first.all.length > 1000);
    assert.equal(second.all.length, first.all.length);
    const {rows} = await db.query<{n: number}>('select count(*)::int as n from questions');
    assert.equal(rows[0].n, first.all.length);
  } finally {await db.close();}
});
