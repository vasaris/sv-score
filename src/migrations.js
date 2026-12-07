// Раннер миграций: файлы migrations/NNNN_*.sql по порядку, каждый своей транзакцией.
// Одновременные запуски (два деплоя) разводит рекомендательная блокировка.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE_RE = /^([0-9]{4}_[a-z0-9_]+)\.sql$/;
const LOCK_KEY = 7_260_412; // произвольная константа проекта

export function listMigrations(dir) {
  return readdirSync(dir)
    .map((name) => FILE_RE.exec(name))
    .filter(Boolean)
    .map((m) => ({ version: m[1], file: join(dir, m[0]) }))
    .sort((a, b) => (a.version < b.version ? -1 : 1));
}

/** @returns {Promise<string[]>} версии, применённые этим запуском */
export async function migrate(sql, dir) {
  const applied = [];
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${LOCK_KEY})`;
    await tx`create table if not exists schema_migrations (
      version text primary key, applied_at timestamptz not null default now())`;
    const done = new Set((await tx`select version from schema_migrations`).map((r) => r.version));
    for (const m of listMigrations(dir)) {
      if (done.has(m.version)) continue;
      await tx.unsafe(readFileSync(m.file, 'utf8'));
      await tx`insert into schema_migrations (version) values (${m.version})`;
      applied.push(m.version);
    }
  });
  return applied;
}
