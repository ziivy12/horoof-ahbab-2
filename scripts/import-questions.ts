// Usage: npm run questions:import -- <file.json|file.csv> [--preserve-status] [--dry-run]
// Default: every record becomes a draft. --preserve-status keeps ids and publication status
// and is meant only for an owner-provided export of the original production bank.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Bank, parseImport} from '../server/bank';
import {migrate, openDb} from '../server/db';

const args = process.argv.slice(2), file = args.find(arg => !arg.startsWith('--'));
if (!file) {console.error('Usage: questions:import <file> [--preserve-status] [--dry-run]'); process.exit(1);}
const parsed = parseImport(file.toLowerCase().endsWith('.csv') ? 'csv' : 'json', readFileSync(file, 'utf8'));
// Publishes for a trial database only, and only when the operator asks for it twice.
const publishPreview = args.includes('--publish-preview');
if (publishPreview && process.env.CONFIRM_PREVIEW_DATABASE !== 'yes') {console.error('Set CONFIRM_PREVIEW_DATABASE=yes to publish into a trial database.'); process.exit(1);}
const records = publishPreview ? parsed.map(record => ({...record, status: 'published'})) : parsed;
const db = await openDb(process.env.DATABASE_URL, join(process.cwd(), '.data', 'pglite'));
await migrate(db);
const bank = new Bank(db);
await bank.reload();
const dryRun = args.includes('--dry-run');
if (dryRun) await db.exec('begin');
const report = await bank.importRecords(records, {preserve: publishPreview || args.includes('--preserve-status')});
if (dryRun) await db.exec('rollback');
const coverage = bank.stats();
console.log(JSON.stringify({dryRun, read: records.length, imported: report.imported, rejected: report.rejected.length, sampleRejections: report.rejected.slice(0, 20), published: coverage.published, draft: coverage.draft}, null, 2));
await db.close();
