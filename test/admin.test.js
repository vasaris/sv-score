import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { secretMatches, createLoginLimiter, parseCookies, sessionCookie, hashToken, SESSION_COOKIE } from '../src/admin/auth.js';
import { createAdminApi } from '../src/admin/routes.js';
import { createApp } from '../src/http/app.js';
import { loadStatic } from '../src/http/static.js';
import { loadConfig, ConfigError } from '../src/config.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = 'correct-horse-battery-staple-0123456789';

test('секрет: сравнение, пустые и чужие типы', () => {
  assert.equal(secretMatches(SECRET, SECRET), true);
  assert.equal(secretMatches(`${SECRET}x`, SECRET), false);
  assert.equal(secretMatches('', SECRET), false);
  assert.equal(secretMatches(undefined, SECRET), false);
  assert.equal(secretMatches({ length: 3 }, SECRET), false);
  assert.equal(secretMatches('', ''), false);
});

test('ограничитель входа: блок после лимита, окно истекает', () => {
  let t = 0;
  const lim = createLoginLimiter({ max: 3, windowMs: 1000, now: () => t });
  lim.fail(); lim.fail();
  assert.equal(lim.blocked(), false);
  lim.fail();
  assert.equal(lim.blocked(), true);
  t = 1500;
  assert.equal(lim.blocked(), false);
});

test('кука сессии: __Host-, HttpOnly, Secure, SameSite=Strict; в базе — хеш', () => {
  const c = sessionCookie('tok');
  assert.match(c, /^__Host-svs=tok; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=\d+$/);
  assert.deepEqual(parseCookies('a=1; __Host-svs=abc=def; a=2'), { a: '1', '__Host-svs': 'abc=def' });
  assert.match(hashToken('tok'), /^[0-9a-f]{64}$/);
  assert.notEqual(hashToken('tok'), 'tok');
});

test('конфиг: короткий ADMIN_SECRET отклоняется, значение не печатается', () => {
  const base = { DATABASE_URL: 'postgres://u:p@h/db' };
  assert.equal(loadConfig(base).adminSecret, null);
  assert.equal(loadConfig({ ...base, ADMIN_SECRET: SECRET }).adminSecret, SECRET);
  try { loadConfig({ ...base, ADMIN_SECRET: 'short-one' }); assert.fail(); }
  catch (e) { assert.ok(e instanceof ConfigError); assert.doesNotMatch(e.message, /short-one/); }
});

function fakeDeps(over = {}) {
  const live = new Set();
  const calls = [];
  const store = new Proxy({}, { get: (_t, name) => async (...args) => { calls.push([name, ...args]); return over.store?.[name]?.(...args) ?? []; } });
  return {
    calls,
    deps: {
      config: { adminSecret: SECRET, anthropicApiKey: 'k'.repeat(30), extractModel: 'm', ...over.config },
      store,
      sessions: {
        create: async () => { const t = 'A'.repeat(43); live.add(t); return t; },
        verify: async (t) => live.has(t),
        destroy: async (t) => { live.delete(t); },
      },
      limiter: createLoginLimiter({ max: 3 }),
      sql: {},
      tmdb: over.tmdb === undefined ? null : over.tmdb,
      buildDraftImpl: over.buildDraftImpl,
      log: (line) => calls.push(['log', line]),
    },
  };
}

async function withServer(deps, fn) {
  const server = createServer(createApp({ health: async () => ({ ok: true }), adminApi: createAdminApi(deps), adminStatic: loadStatic(join(root, 'web/admin'), '/admin') }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, { body, cookie, origin = base, type = 'application/json' } = {}) => fetch(`${base}${path}`, {
    method, redirect: 'manual',
    headers: { ...(body !== undefined ? { 'content-type': type } : {}), ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  try { await fn(call, base); } finally { await new Promise((r) => server.close(r)); }
}
const login = async (call) => {
  const r = await call('POST', '/admin/api/login', { body: { secret: SECRET } });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
};

test('без сессии закрыто всё, кроме входа; ответы не раскрывают подробностей', async () => {
  const { deps, calls } = fakeDeps();
  await withServer(deps, async (call) => {
    for (const [m, p] of [['GET', '/admin/api/session'], ['GET', '/admin/api/drafts'], ['GET', '/admin/api/drafts/1'], ['GET', '/admin/api/groups'],
      ['GET', '/admin/api/lists'], ['GET', '/admin/api/tmdb/search?type=tv&q=x'], ['POST', '/admin/api/drafts'], ['POST', '/admin/api/drafts/1/approve'],
      ['POST', '/admin/api/lists/1/withdraw'], ['POST', '/admin/api/groups'], ['POST', '/admin/api/logout']]) {
      const r = await call(m, p, m === 'POST' ? { body: {} } : {});
      assert.equal(r.status, 401, `${m} ${p}`);
      assert.deepEqual(await r.json(), { ok: false, error: 'no_session', message: 'нужен вход' });
    }
    assert.equal(calls.filter(([n]) => n !== 'log').length, 0, 'до базы запросы без сессии не доходят');
  });
});

test('вход: неверный секрет, лимит попыток, чужой Origin, не-JSON', async () => {
  const { deps } = fakeDeps();
  await withServer(deps, async (call) => {
    assert.equal((await call('POST', '/admin/api/login', { body: { secret: SECRET }, origin: 'https://evil.example' })).status, 403);
    assert.equal((await call('POST', '/admin/api/login', { body: { secret: SECRET }, origin: null })).status, 403);
    assert.equal((await call('POST', '/admin/api/login', { body: `secret=${SECRET}`, type: 'application/x-www-form-urlencoded' })).status, 415);
    assert.equal((await call('POST', '/admin/api/login', { body: '[1]' })).status, 400);
    for (let i = 0; i < 3; i += 1) assert.equal((await call('POST', '/admin/api/login', { body: { secret: 'nope' } })).status, 401);
    const blocked = await call('POST', '/admin/api/login', { body: { secret: SECRET } });
    assert.equal(blocked.status, 429, 'после лимита не пускает даже верный секрет');
  });
});

test('сессия: вход, работа, выход', async () => {
  const { deps, calls } = fakeDeps({ store: { listDrafts: () => [{ id: 1 }] } });
  await withServer(deps, async (call) => {
    const cookie = await login(call);
    assert.match(cookie, new RegExp(`^${SESSION_COOKIE}=`));
    assert.deepEqual(await (await call('GET', '/admin/api/session', { cookie })).json(), { ok: true, import_enabled: true, tmdb_enabled: false });
    assert.deepEqual((await (await call('GET', '/admin/api/drafts', { cookie })).json()).drafts, [{ id: 1 }]);
    assert.deepEqual(calls.find(([n]) => n === 'listDrafts'), ['listDrafts', 'new']);
    assert.equal((await call('POST', '/admin/api/drafts/7/reject', { cookie, origin: 'https://evil.example', body: {} })).status, 403);
    assert.equal((await call('GET', '/admin/api/nope', { cookie })).status, 404);
    assert.equal((await call('GET', '/admin/api/drafts/abc', { cookie })).status, 404);
    assert.equal((await call('POST', '/admin/api/logout', { cookie, body: {} })).status, 200);
    assert.equal((await call('GET', '/admin/api/session', { cookie })).status, 401);
  });
});

test('импорт: выключен без ключа; ошибки загрузки и разбора — понятным текстом; неожиданная — без подробностей', async () => {
  const fail = (name, code, message) => async () => { const e = new Error(message); e.name = name; e.code = code; throw e; };
  const off = fakeDeps({ config: { anthropicApiKey: null } });
  await withServer(off.deps, async (call) => {
    const cookie = await login(call);
    assert.equal((await call('POST', '/admin/api/drafts', { cookie, body: { url: 'https://a.example/' } })).status, 503);
  });
  const blocked = fakeDeps({ buildDraftImpl: fail('FetchError', 'blocked_address', 'внутренний адрес') });
  await withServer(blocked.deps, async (call) => {
    const cookie = await login(call);
    const r = await call('POST', '/admin/api/drafts', { cookie, body: { url: 'http://169.254.169.254/' } });
    assert.equal(r.status, 422);
    assert.equal((await r.json()).error, 'fetch_blocked_address');
    assert.equal((await call('POST', '/admin/api/drafts', { cookie, body: { url: 5 } })).status, 400);
  });
  const boom = fakeDeps({ buildDraftImpl: async () => { throw new Error('connect to postgres://u:hunter2@db failed'); } });
  await withServer(boom.deps, async (call) => {
    const cookie = await login(call);
    const r = await call('POST', '/admin/api/drafts', { cookie, body: { url: 'https://a.example/' } });
    assert.equal(r.status, 500);
    const text = JSON.stringify(await r.json());
    assert.doesNotMatch(text, /hunter2|postgres/);
    assert.doesNotMatch(JSON.stringify(boom.calls), /hunter2/);
  });
});

test('без ADMIN_SECRET закрытой части нет', async () => {
  const { deps } = fakeDeps({ config: { adminSecret: null } });
  await withServer(deps, async (call) => {
    assert.equal((await call('POST', '/admin/api/login', { body: { secret: '' } })).status, 404);
    assert.equal((await call('GET', '/admin/api/session')).status, 404);
  });
});

test('статика закрытой части: только известные файлы, без обхода каталога', async () => {
  const { deps } = fakeDeps();
  await withServer(deps, async (call) => {
    const page = await call('GET', '/admin/', { origin: null });
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(page.headers.get('x-robots-tag'), /noindex/);
    assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
    assert.doesNotMatch(await page.text(), /<script(?![^>]*\bsrc=)|\son[a-z]+=|style=/i, 'без встроенных скриптов и стилей (CSP)');
    assert.equal((await call('GET', '/admin', { origin: null })).status, 302);
    assert.match((await call('GET', '/admin/admin.js', { origin: null })).headers.get('content-type'), /javascript/);
    assert.equal((await call('GET', '/admin/admin.css', { origin: null })).status, 200);
    for (const p of ['/admin/../package.json', '/admin/%2e%2e/package.json', '/admin/..%2fserver.js', '/admin/.env', '/admin/nope.js']) {
      assert.equal((await call('GET', p, { origin: null })).status, 404, p);
    }
  });
});
