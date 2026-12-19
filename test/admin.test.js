import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { secretMatches, createLoginLimiter, parseCookies, sessionCookie, hashToken, SESSION_COOKIE } from '../src/admin/auth.js';
import { createAdminApi } from '../src/admin/routes.js';
import { triage, decisionsFromDraft, hostOf } from '../src/admin/triage.js';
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

test('год выхода фильмов и сезонов: дозаполнение порцией без пересчёта, сводка по году, ручная правка', async () => {
  const saved = [];
  const { deps, calls } = fakeDeps({
    tmdb: {
      release: async (id) => { if (id === 13) throw Object.assign(new Error('x'), { name: 'TmdbError' }); return id === 12 ? null : { date: '2026-03-13', country: 'GB', type: 3 }; },
      seasons: async () => ({ 1: '2024-12-09', 2: '2026-01-10' }),
    },
    store: {
      worksToCheck: (kind) => (kind === 'film' ? [{ id: '1', tmdb_id: 11 }, { id: '2', tmdb_id: 12 }, { id: '3', tmdb_id: 13 }] : [{ id: '9', tmdb_id: 99 }]),
      saveRelease: (id, rel) => { saved.push([id, rel]); },
      saveSeasons: (id, air) => { saved.push([id, air]); },
      countWorksToCheck: () => 1,
      seriesSeasons: () => [{ id: '9', title: 'Tehran', tmdb_id: 99, season_number: 1, season_air: { 1: '2024-12-09' }, season_checked_at: new Date(), season_year_manual: {} }],
      filmYears: () => [{ id: '1', title: 'Wasteman', tmdb_id: 11, year: 2025, release_date: '2026-03-13', release_country: 'GB', release_checked_at: new Date(), release_year_manual: null }],
    },
  });
  deps.recountImpl = async () => ({});
  deps.rankingKeysImpl = async () => [{ year: 2026, category: 'film' }, { year: 2026, category: 'series' }];
  await withServer(deps, async (call) => {
    const cookie = await login(call);
    const r = await call('POST', '/admin/api/works/release-refresh', { body: { limit: 3 }, cookie });
    assert.deepEqual(await r.json(), { ok: true, kind: 'film', checked: 2, failed: [3], left: 1 });
    assert.deepEqual(saved.sort(), [['1', { date: '2026-03-13', country: 'GB', type: 3 }], ['2', null]]);
    const sr = await call('POST', '/admin/api/works/release-refresh', { body: { kind: 'series', recheck_before: '2026-12-19T12:00:00Z' }, cookie });
    assert.deepEqual(await sr.json(), { ok: true, kind: 'series', checked: 1, failed: [], left: 1 });
    assert.equal((await call('POST', '/admin/api/works/release-refresh', { body: { recheck_before: 'вчера' }, cookie })).status, 400);
    const ss = await (await call('GET', '/admin/api/series-seasons?year=2026', { cookie })).json();
    assert.deepEqual([ss.rows[0].air, ss.rows[0].year, ss.rows[0].out], ['2024-12-09', 2024, true]);
    const sm = await (await call('POST', '/admin/api/works/9/season-year', { body: { season: 1, year: 2026 }, cookie })).json();
    assert.deepEqual(sm, { ok: true, recounted: 1, recount_failed: 0 });
    assert.deepEqual(calls.find(([n]) => n === 'setSeasonYear'), ['setSeasonYear', '9', 1, 2026]);
    assert.equal(calls.filter(([n]) => n === 'log').length, 0);
    const y = await (await call('GET', '/admin/api/film-years?year=2026', { cookie })).json();
    assert.deepEqual([y.films[0].year, y.films[0].out, y.films[0].out_by_tmdb_year], [2026, false, true]);
    assert.equal((await call('GET', '/admin/api/film-years', { cookie })).status, 400);
    const m = await (await call('POST', '/admin/api/works/7/release-year', { body: { year: 2025 }, cookie })).json();
    assert.deepEqual(m, { ok: true, recounted: 1, recount_failed: 0 });
    assert.deepEqual(calls.find(([n]) => n === 'setReleaseYear'), ['setReleaseYear', '7', 2025]);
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
    const queue = await (await call('GET', '/admin/api/drafts', { cookie })).json();
    assert.deepEqual([queue.drafts.length, queue.drafts[0].id, queue.drafts[0].triage.level, queue.batch.running], [1, 1, 'red', false]);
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

const cleanDraft = () => ({ canonical_url: 'https://www.Example.com/best', payload: { complete: true, match: { auto: 2, ambiguous: 0, unmatched: 0 }, page: { site_name: 'Example' },
  lists: [{ title: 'Top 2', category: 'series', ranking_year: 2026, kind: 'editorial', author: null, rank_type: 'ranked', checks: { has_entries: { ok: true } },
    entries: [{ raw_title: 'A', entry_type: 'main', source_rank: 1, season_number: 2, match: { status: 'auto', work: { tmdb_type: 'tv', tmdb_id: 5 } } },
      { raw_title: 'B', entry_type: 'hm', source_rank: null, season_number: null, match: { status: 'auto', work: { work_id: 9, tmdb_type: 'tv', tmdb_id: 6 } } }] }] } });

test('светофор: зелёный только без единого вопроса; жёлтый — подсказки; красный — пустые строки, проверки, нет группы', () => {
  const g = { id: 3, name: 'Example' };
  assert.equal(hostOf('https://www.Example.com/best'), 'example.com');
  assert.deepEqual(triage(cleanDraft(), g), { level: 'green', yellow: 0, empty: 0, reasons: [], notes: [], group_id: 3, group_name: 'Example' });
  assert.deepEqual([triage(cleanDraft(), null).level, triage(cleanDraft(), null).reasons], ['red', ['новое издание: нужна группа']]);
  const y = cleanDraft(); y.payload.lists[0].entries[0].match = { status: 'ambiguous', suggested: 5, candidates: [] };
  assert.deepEqual([triage(y, g).level, triage(y, g).yellow], ['yellow', 1]);
  const u = cleanDraft(); u.payload.lists[0].rank_type = 'unranked';
  assert.deepEqual([triage(u, g).level, triage(u, g).notes.length], ['yellow', 1]);
  const mutate = (fn) => { const d = cleanDraft(); fn(d.payload); return triage(d, g); };
  assert.equal(mutate((p) => { p.lists[0].entries[1].match = { status: 'ambiguous', suggested: null }; }).empty, 1);
  for (const fn of [(p) => { p.lists[0].entries[0].match = { status: 'unmatched' }; }, (p) => { p.lists[0].checks.x = { ok: false }; }, (p) => { p.complete = false; },
    (p) => { p.lists = []; }, (p) => { p.lists[0].category = 'game'; }, (p) => { p.lists[0].ranking_year = null; }, (p) => { delete p.match; },
    (p) => { p.lists[0].kind = 'personal'; }]) assert.equal(mutate(fn).level, 'red');
  const d = decisionsFromDraft(cleanDraft(), 3).lists[0];
  assert.deepEqual([d.group_id, d.order, d.entries[0], d.entries[1].work],
    [3, 'ranked', { raw_title: 'A', entry_type: 'main', rank: 1, season_number: 2, work: { tmdb_type: 'tv', tmdb_id: 5 } }, { work_id: 9 }]);
});

test('пачка адресов разбирается в фоне; зелёный черновик подтверждается без тела, остальные — отказ', async () => {
  const built = [];
  const draftRow = cleanDraft();
  const { deps, calls } = fakeDeps({
    buildDraftImpl: async ({ url }) => { built.push(url); if (url.includes('bad')) { const e = new Error('HTTP 403'); e.name = 'FetchError'; e.code = 'http'; throw e; } return { payload: { lists: [] } }; },
    store: { getDraft: () => draftRow, groupFor: () => ({ id: 3, name: 'Example' }), approveDraft: () => ({ lists: [11], rankings: [] }) },
  });
  deps.sql = Object.assign(async () => [{ id: 1 }], { json: (x) => x });
  await withServer(deps, async (call) => {
    const cookie = await login(call);
    assert.equal((await call('POST', '/admin/api/drafts/batch', { cookie, body: { urls: [] } })).status, 400);
    assert.equal((await call('POST', '/admin/api/drafts/batch', { cookie, body: { urls: ['http://127.0.0.1/x'] } })).status, 400);
    const r = await call('POST', '/admin/api/drafts/batch', { cookie, body: { urls: ['https://a.example/1', 'https://a.example/bad', 'https://a.example/1'] } });
    assert.deepEqual([r.status, (await r.json()).accepted], [202, 2]);
    let b;
    for (let i = 0; i < 50; i += 1) { b = (await (await call('GET', '/admin/api/batch', { cookie })).json()).batch; if (!b.running) break; await new Promise((res) => setTimeout(res, 10)); }
    assert.deepEqual([b.total, b.done, b.failed.length, b.failed[0].url, built.length], [2, 2, 1, 'https://a.example/bad', 2]);
    assert.match(b.failed[0].message, /не загрузилась/);

    const ok = await call('POST', '/admin/api/drafts/5/approve-clean', { cookie, body: {} });
    assert.deepEqual([ok.status, (await ok.json()).lists], [200, [11]]);
    const sent = calls.find(([n]) => n === 'approveDraft');
    assert.deepEqual([sent[1], sent[2].lists[0].group_id, sent[2].lists[0].entries.length], ['5', 3, 2]);
    draftRow.payload.lists[0].entries[0].match = { status: 'ambiguous', suggested: 5 };
    const no = await call('POST', '/admin/api/drafts/5/approve-clean', { cookie, body: {} });
    assert.deepEqual([no.status, (await no.json()).error], [409, 'not_clean']);
  });
});

test('правило издания: список без мест нумеруется по порядку строк и остаётся жёлтым', async () => {
  const { applyNumbering } = await import('../src/admin/triage.js');
  const d = cleanDraft(); d.payload.lists[0].rank_type = 'unranked';
  d.payload.lists[0].entries = [0, 1, 2].map((i) => ({ raw_title: `T${i}`, entry_type: 'main', source_rank: null, season_number: null, match: { status: 'auto', work: { tmdb_type: 'tv', tmdb_id: i + 1 } } }));
  applyNumbering(d, 'countdown');
  assert.deepEqual([d.payload.lists[0].rank_type, d.payload.lists[0].entries.map((e) => e.source_rank)], ['ranked', [3, 2, 1]]);
  const t = triage(d, { id: 3, name: 'Example' });
  assert.deepEqual([t.level, t.notes.length], ['yellow', 1]);
  assert.equal(decisionsFromDraft(d, 3).lists[0].entries[2].rank, 1);
  const same = cleanDraft(); applyNumbering(same, 'countdown');
  assert.equal(same.payload.lists[0].numbered_by_rule, undefined, 'ранжированный список правило не трогает');
});

test('поиск произведения по номеру карточки TMDB или ссылке', async () => {
  const asked = [];
  const { deps } = fakeDeps({});
  deps.tmdb = { search: async () => { asked.push('search'); return []; },
    details: async (type, id) => { asked.push(`${type}/${id}`); if (id === 404) throw new Error('nope'); return { tmdb_id: id, title_en: 'Fast', title_original: 'Fast', year: 2026, original_language: 'en' }; } };
  await withServer(deps, async (call) => {
    const cookie = await login(call);
    const get = async (q, type = 'movie') => { const r = await call('GET', `/admin/api/tmdb/search?type=${type}&q=${encodeURIComponent(q)}`, { cookie }); return [r.status, (await r.json()).results]; };
    for (const q of ['1694936', 'movie/1694936', 'https://www.themoviedb.org/movie/1694936-fast']) {
      const [st, res] = await get(q);
      assert.deepEqual([st, res.length, res[0].tmdb_id, res[0].title, res[0].year], [200, 1, 1694936, 'Fast', 2026], q);
    }
    assert.deepEqual(await get('404'), [200, []]);
    assert.equal((await get('tv/5'))[0], 400);
    assert.equal(asked.filter((x) => x === 'search').length, 2, 'поиск по названию — только для голого числа');
    await get('Fast 2026');
    assert.equal(asked.at(-1), 'search');
  });
});
