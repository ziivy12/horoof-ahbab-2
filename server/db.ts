import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<{rows: T[]}>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

/** PostgreSQL when a URL is given; embedded PGlite otherwise (local development and tests). */
export async function openDb(url?: string, dataDir?: string): Promise<Db> {
  if (url) {
    const {default: pg} = await import('pg');
    const needsTls = process.env.DATABASE_SSL !== 'false' && !/@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url) && !/sslmode=disable/.test(url);
    // Timeouts so a connection the pooler dropped while idle fails fast and is replaced, instead of hanging every request.
    const pool = new pg.Pool({connectionString: url, max: 6, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, query_timeout: 15000, keepAlive: true, ...(needsTls ? {ssl: {rejectUnauthorized: false}} : {})});
    pool.on('error', error => console.error(JSON.stringify({level: 'error', msg: 'pg pool', error: error.message})));
    return {
      query: (sql, params) => pool.query(sql, params as any[]) as any,
      exec: async sql => {await pool.query(sql);},
      close: () => pool.end()
    };
  }
  const {PGlite} = await import('@electric-sql/pglite');
  const lite = dataDir ? new PGlite(dataDir) : new PGlite();
  await lite.waitReady;
  return {
    query: (sql, params) => lite.query(sql, params as any[]) as any,
    exec: async sql => {await lite.exec(sql);},
    close: () => lite.close()
  };
}

export async function migrate(db: Db, directory = join(process.cwd(), 'migrations')): Promise<string[]> {
  await db.exec('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const applied = new Set((await db.query<{name: string}>('select name from schema_migrations')).rows.map(row => row.name));
  const ran: string[] = [];
  for (const name of readdirSync(directory).filter(file => file.endsWith('.sql')).sort()) {
    if (applied.has(name)) continue;
    await db.exec(`begin;\n${readFileSync(join(directory, name), 'utf8')}\ninsert into schema_migrations (name) values ('${name.replace(/'/g, "''")}');\ncommit;`);
    ran.push(name);
  }
  return ran;
}
