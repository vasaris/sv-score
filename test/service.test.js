import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadConfig, ConfigError } from '../src/config.js';
import { createApp } from '../src/http/app.js';
import { listMigrations } from '../src/migrations.js';
import { loadStatic } from '../src/http/static.js';
import { createServer as mkServer } from 'node:http';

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

test('публичный сайт: две языковые версии, статика, кэш, без встроенных скриптов', async () => {
  const server = mkServer(createApp({ health: async () => ({ ok: true }), siteStatic: loadStatic(join(root, 'web/site'), '') }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const ru = await fetch(`${base}/`);
    const ruHtml = await ru.text();
    assert.deepEqual([ru.status, ru.headers.get('cache-control')], [200, 'no-cache']);
    assert.match(ruHtml, /<html lang="ru">/);
    const en = await fetch(`${base}/en/`);
    const enHtml = await en.text();
    assert.match(enHtml, /<html lang="en">/);
    for (const html of [ruHtml, enHtml]) {
      assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)|\son[a-z]+=|\sstyle=/i);
      assert.match(html, /hreflang="ru" href="\/"/);
      assert.match(html, /hreflang="en" href="\/en\/"/);
    }
    assert.equal((await fetch(`${base}/en`, { redirect: 'manual' })).status, 302);
    const host = new URL(base).host;
    assert.match(ruHtml, new RegExp(`og:image" content="https://${host}/og-ru\\.png"`));
    assert.match(enHtml, new RegExp(`og:url" content="https://${host}/en/"`));
    assert.doesNotMatch(ruHtml, /__ORIGIN__/);
    for (const p of ['/methodology/', '/en/methodology/', '/sources/', '/en/sources/', '/more/', '/en/more/']) {
      const page = await fetch(base + p);
      const html = await page.text();
      assert.equal(page.status, 200, p);
      assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)|\son[a-z]+=|\sstyle=|__ORIGIN__/i, p);
    }
    const filmHtml = await (await fetch(`${base}/film/`)).text();
    assert.match(filmHtml, new RegExp(`og:url" content="https://${host}/film/"`));
    assert.match(filmHtml, new RegExp(`og:image" content="https://${host}/og-film-ru\\.png"`));
    assert.match(await (await fetch(`${base}/en/film/`)).text(), /og-film-en\.png/);
    assert.equal((await fetch(`${base}/film`, { redirect: 'manual' })).headers.get('location'), '/film/');
    const animeHtml = await (await fetch(`${base}/anime/`)).text();
    assert.match(animeHtml, new RegExp(`og:image" content="https://${host}/og-anime-ru\\.png"`));
    assert.match(await (await fetch(`${base}/en/anime/`)).text(), /og-anime-en\.png/);
    assert.equal((await fetch(`${base}/anime`, { redirect: 'manual' })).headers.get('location'), '/anime/');
    for (const p of ['/og-ru.png', '/og-en.png', '/og-film-ru.png', '/og-film-en.png', '/og-anime-ru.png', '/og-anime-en.png', '/favicon.svg', '/favicon.png', '/avatar.png', '/apple-touch-icon.png', '/sources.js', '/nav.js']) assert.equal((await fetch(base + p)).status, 200, p);
    assert.match((await fetch(`${base}/site.js`)).headers.get('content-type'), /javascript/);
    assert.equal((await fetch(`${base}/site.css`)).headers.get('cache-control'), 'public, max-age=300');
    assert.match(await (await fetch(`${base}/fonts.css`)).text(), /font-family: Inter/);
    const font = await fetch(`${base}/fonts/inter-cyrillic-wght-normal.woff2`);
    assert.deepEqual([font.status, font.headers.get('content-type'), font.headers.get('cache-control')], [200, 'font/woff2', 'public, max-age=31536000, immutable']);
    for (const p of ['/nope', '/en/nope.js', '/../package.json', '/%2e%2e/server.js', '/fonts/', '/.env']) assert.equal((await fetch(base + p)).status, 404, p);
    assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 405);
  } finally { await new Promise((r) => server.close(r)); }
});
