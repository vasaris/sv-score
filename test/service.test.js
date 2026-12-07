import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadConfig, ConfigError } from '../src/config.js';
import { createApp } from '../src/http/app.js';
import { listMigrations } from '../src/migrations.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('конфиг: порт по умолчанию и из окружения', () => {
  assert.equal(loadConfig({ DATABASE_URL: 'postgres://u:p@h/db' }).port, 8080);
  assert.equal(loadConfig({ DATABASE_URL: 'postgresql://u:p@h/db', PORT: '3000' }).port, 3000);
});

test('конфиг: отказ называет переменные и не печатает значения', () => {
  try {
    loadConfig({ DATABASE_URL: 'mysql://user:topsecret@h/db', PORT: '99999' });
    assert.fail('должен был отказать');
  } catch (err) {
    assert.ok(err instanceof ConfigError);
    assert.match(err.message, /DATABASE_URL/);
    assert.match(err.message, /PORT/);
    assert.doesNotMatch(err.message, /topsecret/);
  }
  assert.throws(() => loadConfig({}), ConfigError);
});

test('миграции: имена по шаблону, порядок по номеру', () => {
  const list = listMigrations(join(root, 'migrations'));
  assert.ok(list.length >= 1);
  assert.equal(list[0].version, '0001_init');
  assert.deepEqual(list.map((m) => m.version), list.map((m) => m.version).toSorted());
});

async function withApp(health, fn) {
  const server = createServer(createApp({ health }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { await new Promise((r) => server.close(r)); }
}

test('health: 200 при живой базе, 503 при отказе, тело без подробностей ошибки', async () => {
  await withApp(async () => ({ ok: true, migrations: 1 }), async (base) => {
    const r = await fetch(`${base}/health`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, migrations: 1 });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(`${base}/health`, { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(`${base}/health`, { method: 'POST' })).status, 405);
  });
  await withApp(async () => { throw new Error('connect ECONNREFUSED postgres://u:secret@h'); }, async (base) => {
    const r = await fetch(`${base}/health`);
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { ok: false });
  });
});

test('главная — заглушка с защитными заголовками; прочее — 404', async () => {
  await withApp(async () => ({ ok: true }), async (base) => {
    const r = await fetch(`${base}/`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
    assert.match(await r.text(), /Streamingverse Score/);
    assert.equal((await fetch(`${base}/admin`)).status, 404);
    assert.equal((await fetch(`${base}/.env`)).status, 404);
  });
});
