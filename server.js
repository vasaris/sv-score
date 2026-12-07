import { createServer } from 'node:http';
import { loadConfig } from './src/config.js';
import { connect } from './src/db.js';
import { createApp } from './src/http/app.js';
import { loadStatic } from './src/http/static.js';
import { createAdminApi } from './src/admin/routes.js';
import { createStore } from './src/admin/store.js';
import { createSessions, createLoginLimiter } from './src/admin/auth.js';
import { createTmdb } from './src/match/tmdb.js';
import { currentRankings, currentSnapshot } from './src/ranking/recount.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

let config;
try {
  config = loadConfig(process.env);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const sql = connect(config.databaseUrl);

async function health() {
  const [row] = await sql`select count(*)::int as n from schema_migrations`;
  return { ok: true, migrations: row.n };
}

const root = dirname(fileURLToPath(import.meta.url));
const tmdb = config.tmdbToken ? createTmdb({ token: config.tmdbToken }) : null;
const adminApi = createAdminApi({
  config, sql, tmdb, store: createStore(sql), sessions: createSessions(sql), limiter: createLoginLimiter(),
});
const adminStatic = config.adminSecret ? loadStatic(join(root, 'web/admin'), '/admin') : null;

const rankings = { list: () => currentRankings(sql), get: (key) => currentSnapshot(sql, key) };

const siteStatic = loadStatic(join(root, 'web/site'), '');

const server = createServer(createApp({ health, adminApi, adminStatic, rankings, siteStatic }));
// Импорт списка ждёт загрузку страницы и ответ модели — запросу нужно до двух с половиной минут.
server.requestTimeout = 170_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;

server.listen(config.port, '0.0.0.0', () => {
  console.log(`sv-score: listening on ${config.port} (admin ${config.adminSecret ? 'on' : 'off'}, import ${config.anthropicApiKey ? 'on' : 'off'}, tmdb ${tmdb ? 'on' : 'off'})`);
});

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`sv-score: ${signal}, shutting down`);
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  server.close(async () => {
    await sql.end({ timeout: 5 }).catch(() => {});
    process.exit(0);
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
