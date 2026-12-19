// Закрытая часть: /admin/api/*. Всё, кроме входа, требует сессии.
// Изменяющие запросы — только POST с JSON и своим Origin (плюс кука SameSite=Strict).

import { AdminError } from './store.js';
import { secretMatches, parseCookies, sessionCookie, clearCookie, SESSION_COOKIE } from './auth.js';
import { buildDraft, saveDraft } from '../import/pipeline.js';
import { matchDraft } from '../match/match.js';
import { recount, rankingKeys, filmYear, seasonYear } from '../ranking/recount.js';
import { triage, decisionsFromDraft, applyNumbering } from './triage.js';
import { checkUrl } from '../import/fetch.js';

const BATCH_MAX = 25;

const MAX_BODY = 512 * 1024;

async function readJson(req) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new AdminError(415, 'content_type', 'нужен application/json');
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new AdminError(413, 'too_large', 'слишком большой запрос');
    chunks.push(c);
  }
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
    return v;
  } catch { throw new AdminError(400, 'bad_json', 'тело запроса не JSON-объект'); }
}

const publicError = (err) => {
  if (err instanceof AdminError) return { status: err.status, body: { ok: false, error: err.code, message: err.message } };
  if (err?.name === 'FetchError') return { status: 422, body: { ok: false, error: `fetch_${err.code}`, message: `страница не загрузилась: ${err.message}` } };
  if (err?.name === 'ExtractError') return { status: 502, body: { ok: false, error: `extract_${err.code}`, message: `разбор не удался: ${err.message}` } };
  if (err?.name === 'TmdbError') return { status: 502, body: { ok: false, error: `tmdb_${err.code}`, message: err.message } };
  if (err?.code === '23505') return { status: 409, body: { ok: false, error: 'conflict', message: 'такая запись уже есть' } };
  return null;
};

/**
 * @param {{ config: object, store: object, sessions: object, limiter: object, sql: object, tmdb: object|null,
 *           buildDraftImpl?: typeof buildDraft, log?: (line: string) => void }} deps
 * @returns {(req, res, path: string, send: Function) => Promise<boolean>} true — запрос обработан
 */
export function createAdminApi(deps) {
  const { config, store, sessions, limiter, sql, tmdb } = deps;
  const buildDraftImpl = deps.buildDraftImpl ?? buildDraft;
  const log = deps.log ?? ((line) => console.error(line));
  const recountImpl = deps.recountImpl ?? recount;

  // Пересчёт после изменения зачёта. Сбой пересчёта не отменяет само решение: рейтинг остаётся прежним,
  // модератор видит предупреждение и может пересчитать кнопкой.
  async function recountAll(keys) {
    let failed = 0;
    for (const k of keys) {
      try { await recountImpl(sql, { year: k.year, category: k.category }); }
      catch (err) { failed += 1; log(`recount: ${k.year}/${k.category} failed (${err?.name ?? 'Error'}${err?.code ? ` ${err.code}` : ''})`); }
    }
    return { recounted: keys.length - failed, recount_failed: failed };
  }

  async function importOne(input) {
    const draft = await buildDraftImpl(input, { apiKey: config.anthropicApiKey, model: config.extractModel });
    if (tmdb) await matchDraft(draft, { tmdb, alias: store.aliasLookup });
    applyNumbering(draft, await store.numberingFor(draft.canonical_url));
    return saveDraft(sql, draft);
  }
  const withTriage = async (d) => triage(d, await store.groupFor(d.canonical_url, d.payload?.page?.site_name));
  const fetchDetails = async (type, id) => {
    if (!tmdb) throw new AdminError(503, 'tmdb_off', 'TMDB не настроен: произведение можно добавить только вручную');
    return tmdb.details(type, id);
  };

  // Пакетный разбор идёт в фоне, по одному адресу. Состояние — в памяти процесса: после перезапуска
  // сервиса недоразобранные адреса нужно отправить заново (готовые черновики уже в базе).
  const batch = { running: false, total: 0, done: 0, current: null, failed: [], finished_at: null };
  async function runBatch(urls) {
    Object.assign(batch, { running: true, total: urls.length, done: 0, current: null, failed: [], finished_at: null });
    for (const url of urls) {
      batch.current = url;
      try { await importOne({ url }); }
      catch (err) {
        const pub = publicError(err);
        batch.failed.push({ url, message: pub?.body.message ?? 'внутренняя ошибка' });
        if (!pub) log(`batch: import failed (${err?.name ?? 'Error'}${err?.code ? ` ${err.code}` : ''})`);
      }
      batch.done += 1;
    }
    Object.assign(batch, { running: false, current: null, finished_at: new Date().toISOString() });
  }

  const json = (send, res, status, body, headers = {}) =>
    send(res, status, 'application/json; charset=utf-8', `${JSON.stringify(body)}\n`, headers);

  function originOk(req) {
    const origin = req.headers.origin;
    if (!origin) return false;
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  }

  return async function adminApi(req, res, path, send) {
    if (!path.startsWith('/admin/api/')) return false;
    // Без секрета закрытой части нет вовсе.
    if (!config.adminSecret) { send(res, 404, 'text/plain; charset=utf-8', 'Not Found\n'); return true; }
    const route = `${req.method} ${path.slice('/admin/api'.length)}`;
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];

    try {
      if (req.method !== 'GET' && req.method !== 'POST') throw new AdminError(405, 'method', 'метод не поддерживается');
      if (req.method === 'POST' && !originOk(req)) throw new AdminError(403, 'origin', 'запрос с чужого адреса');

      if (route === 'POST /login') {
        if (limiter.blocked()) throw new AdminError(429, 'too_many', 'слишком много попыток, подождите 15 минут');
        const body = await readJson(req);
        if (!secretMatches(body.secret, config.adminSecret)) {
          limiter.fail();
          throw new AdminError(401, 'bad_secret', 'секрет не подошёл');
        }
        limiter.reset();
        json(send, res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(await sessions.create()) });
        return true;
      }

      if (!(await sessions.verify(token))) throw new AdminError(401, 'no_session', 'нужен вход');

      if (route === 'GET /session') {
        json(send, res, 200, { ok: true, import_enabled: Boolean(config.anthropicApiKey), tmdb_enabled: Boolean(tmdb) });
        return true;
      }
      if (route === 'POST /logout') {
        await sessions.destroy(token);
        json(send, res, 200, { ok: true }, { 'Set-Cookie': clearCookie });
        return true;
      }

      if (route === 'GET /drafts') {
        const drafts = [];
        for (const { payload, ...d } of await store.listDrafts('new')) drafts.push({ ...d, triage: await withTriage({ ...d, payload }) });
        json(send, res, 200, { ok: true, drafts, batch });
        return true;
      }
      if (route === 'GET /batch') { json(send, res, 200, { ok: true, batch }); return true; }
      if (route === 'POST /drafts/batch') {
        if (!config.anthropicApiKey) throw new AdminError(503, 'import_off', 'импорт выключен: не задан ANTHROPIC_API_KEY');
        if (batch.running) throw new AdminError(409, 'batch_running', 'предыдущая пачка ещё разбирается');
        const body = await readJson(req);
        if (!Array.isArray(body.urls) || body.urls.length === 0) throw new AdminError(400, 'urls', 'нужен список адресов');
        if (body.urls.length > BATCH_MAX) throw new AdminError(400, 'urls', `не больше ${BATCH_MAX} адресов за раз`);
        const urls = [];
        for (const u of body.urls) {
          if (typeof u !== 'string') throw new AdminError(400, 'urls', 'адрес должен быть строкой');
          let href;
          try { href = checkUrl(u.trim()).href; } catch { throw new AdminError(400, 'urls', `не похоже на адрес: ${u.slice(0, 80)}`); }
          if (!urls.includes(href)) urls.push(href);
        }
        runBatch(urls).catch(() => { batch.running = false; });
        json(send, res, 202, { ok: true, accepted: urls.length });
        return true;
      }

      if (route === 'POST /drafts') {
        if (!config.anthropicApiKey) throw new AdminError(503, 'import_off', 'импорт выключен: не задан ANTHROPIC_API_KEY');
        const body = await readJson(req);
        if (typeof body.url !== 'string') throw new AdminError(400, 'url', 'нужен адрес источника');
        if (body.text !== undefined && typeof body.text !== 'string') throw new AdminError(400, 'text', 'текст должен быть строкой');
        json(send, res, 200, { ok: true, ...(await importOne({ url: body.url, text: body.text })) });
        return true;
      }

      let m;
      if ((m = /^GET \/drafts\/(\d{1,12})$/.exec(route))) {
        const draft = await store.getDraft(m[1]);
        json(send, res, 200, { ok: true, draft, triage: await withTriage(draft) });
        return true;
      }
      // Зелёный черновик — в зачёт без правок. Светофор пересчитывается здесь же: кнопка в очереди могла устареть.
      if ((m = /^POST \/drafts\/(\d{1,12})\/approve-clean$/.exec(route))) {
        const draft = await store.getDraft(m[1]);
        const t = await withTriage(draft);
        if (t.level !== 'green') throw new AdminError(409, 'not_clean', `черновик нужно открыть: ${[...t.reasons, ...t.notes].join('; ')}`);
        const done = await store.approveDraft(m[1], decisionsFromDraft(draft, t.group_id), fetchDetails);
        json(send, res, 200, { ok: true, lists: done.lists, ...(await recountAll(done.rankings)) });
        return true;
      }
      if ((m = /^POST \/drafts\/(\d{1,12})\/reject$/.exec(route))) { await store.rejectDraft(m[1]); json(send, res, 200, { ok: true }); return true; }
      if ((m = /^POST \/drafts\/(\d{1,12})\/approve$/.exec(route))) {
        const body = await readJson(req);
        const done = await store.approveDraft(m[1], body, fetchDetails);
        json(send, res, 200, { ok: true, lists: done.lists, ...(await recountAll(done.rankings)) });
        return true;
      }

      if (route === 'GET /groups') { json(send, res, 200, { ok: true, groups: await store.listGroups() }); return true; }
      if (route === 'POST /groups') {
        const b = await readJson(req);
        json(send, res, 200, { ok: true, group: await store.createGroup({ name: b.name, kind: b.kind, market: b.market || null, language: b.language || null }) });
        return true;
      }

      if (route === 'GET /lists') { json(send, res, 200, { ok: true, lists: await store.listLists() }); return true; }
      if ((m = /^POST \/lists\/(\d{1,12})\/withdraw$/.exec(route))) { const k = await store.withdrawList(m[1]); json(send, res, 200, { ok: true, ...(await recountAll([k])) }); return true; }

      if ((m = /^POST \/lists\/(\d{1,12})\/verification$/.exec(route))) {
        const k = await store.setVerification(m[1], (await readJson(req)).value);
        json(send, res, 200, { ok: true, ...(k.status === 'approved' ? await recountAll([{ year: k.year, category: k.category }]) : {}) });
        return true;
      }
      if ((m = /^POST \/groups\/(\d{1,12})\/delete$/.exec(route))) { json(send, res, 200, { ok: true, ...(await store.deleteGroup(m[1])) }); return true; }
      if ((m = /^POST \/lists\/(\d{1,12})\/restore$/.exec(route))) { const k = await store.restoreList(m[1]); json(send, res, 200, { ok: true, ...(await recountAll([k])) }); return true; }
      // Даты выхода к зрителю: фильмы — первый выход, сериалы — сезоны. Дозаполнение из TMDB идёт порциями
      // и рейтинг не пересчитывает: сначала сводка (GET /film-years, GET /series-seasons), потом POST /recount.
      // recheck_before (ISO) — перепроверить и то, что проверяли раньше этого момента.
      if (route === 'POST /works/release-refresh') {
        if (!tmdb) throw new AdminError(503, 'tmdb_off', 'TMDB не настроен');
        const body = await readJson(req);
        const kind = body.kind === 'series' ? 'series' : 'film';
        const limit = Number.isInteger(body.limit) ? Math.min(Math.max(body.limit, 1), 200) : 80;
        let before = null;
        if (body.recheck_before !== undefined) {
          before = new Date(body.recheck_before);
          if (typeof body.recheck_before !== 'string' || Number.isNaN(before.getTime())) throw new AdminError(400, 'recheck_before', 'recheck_before — дата ISO');
        }
        const queue = [...(await store.worksToCheck(kind, limit, before))];
        let checked = 0;
        const failed = [];
        await Promise.all(Array.from({ length: 4 }, async () => {
          for (let w = queue.shift(); w; w = queue.shift()) {
            try {
              if (kind === 'film') await store.saveRelease(w.id, await tmdb.release(w.tmdb_id));
              else await store.saveSeasons(w.id, await tmdb.seasons(w.tmdb_id));
              checked += 1;
            } catch (err) { if (err?.name !== 'TmdbError') throw err; failed.push(Number(w.id)); }
          }
        }));
        json(send, res, 200, { ok: true, kind, checked, failed, left: await store.countWorksToCheck(kind, before) });
        return true;
      }
      if (route === 'GET /series-seasons') {
        const year = Number(new URL(req.url, 'http://x').searchParams.get('year'));
        if (!Number.isInteger(year) || year < 1900 || year > 2100) throw new AdminError(400, 'year', 'нужен year');
        const rows = (await store.seriesSeasons(year)).map((w) => {
          const y = seasonYear(w, w.season_number, year);
          return { id: Number(w.id), title: w.title, tmdb_id: w.tmdb_id, season: w.season_number ?? null, checked: Boolean(w.season_checked_at),
            air: w.season_number ? (w.season_air?.[String(w.season_number)] ?? null) : null, manual: w.season_year_manual ?? {},
            year: y, out: Number.isInteger(y) && y < year };
        });
        json(send, res, 200, { ok: true, year, rows });
        return true;
      }
      if ((m = /^POST \/works\/(\d{1,12})\/season-year$/.exec(route))) {
        const body = await readJson(req);
        await store.setSeasonYear(m[1], body.season ?? null, body.year ?? null);
        json(send, res, 200, { ok: true, ...(await recountAll((await (deps.rankingKeysImpl ?? rankingKeys)(sql)).filter((k) => k.category === 'series'))) });
        return true;
      }
      if (route === 'GET /film-years') {
        const year = Number(new URL(req.url, 'http://x').searchParams.get('year'));
        if (!Number.isInteger(year) || year < 1900 || year > 2100) throw new AdminError(400, 'year', 'нужен year');
        const films = (await store.filmYears(year)).map((w) => {
          const effective = filmYear(w);
          return { id: Number(w.id), title: w.title, tmdb_id: w.tmdb_id, tmdb_year: w.year ?? null, release_date: w.release_date ?? null,
            release_country: w.release_country ?? null, checked: Boolean(w.release_checked_at), manual: w.release_year_manual ?? null,
            year: effective, out_by_tmdb_year: Number.isInteger(w.year) && w.year < year, out: Number.isInteger(effective) && effective < year };
        });
        json(send, res, 200, { ok: true, year, films });
        return true;
      }
      if ((m = /^POST \/works\/(\d{1,12})\/release-year$/.exec(route))) {
        const body = await readJson(req);
        await store.setReleaseYear(m[1], body.year ?? null);
        json(send, res, 200, { ok: true, ...(await recountAll((await (deps.rankingKeysImpl ?? rankingKeys)(sql)).filter((k) => k.category === 'film'))) });
        return true;
      }
      if (route === 'POST /recount') { json(send, res, 200, { ok: true, ...(await recountAll(await (deps.rankingKeysImpl ?? rankingKeys)(sql))) }); return true; }

      if (route === 'GET /tmdb/search') {
        if (!tmdb) throw new AdminError(503, 'tmdb_off', 'TMDB не настроен');
        const u = new URL(req.url, 'http://x');
        const type = u.searchParams.get('type');
        const q = (u.searchParams.get('q') ?? '').trim();
        if (!['movie', 'tv'].includes(type) || q.length === 0 || q.length > 200) throw new AdminError(400, 'query', 'нужны type и q');
        // Номер карточки или ссылка на неё — точное попадание, когда поиск по названию тонет в однофамильцах.
        const byId = /^(?:https?:\/\/(?:www\.)?themoviedb\.org\/(movie|tv)\/)?(\d{1,9})(?:[-/?#].*)?$/i.exec(q) ?? /^(movie|tv)\/(\d{1,9})$/i.exec(q);
        if (byId) {
          if (byId[1] && byId[1].toLowerCase() !== type) throw new AdminError(400, 'query', 'тип карточки не совпадает с категорией списка');
          let w = null;
          try { w = await tmdb.details(type, Number(byId[2])); } catch { /* карточки нет */ }
          const one = w && w.tmdb_id ? [{ tmdb_type: type, tmdb_id: w.tmdb_id, title: w.title_en ?? w.title_original, original_title: w.title_original, year: w.year ?? null, original_language: w.original_language ?? null, popularity: w.popularity ?? 0, poster_path: w.poster_path ?? null }] : [];
          // Голое число может быть и названием («1917», «2046»): тогда к карточке добавляется обычный поиск.
          const rest = /^\d+$/.test(q) ? (await tmdb.search(type, q, 'en-US')).filter((r) => r.tmdb_id !== one[0]?.tmdb_id) : [];
          json(send, res, 200, { ok: true, results: [...one, ...rest] });
          return true;
        }
        // Год рейтинга, если передан: карточки этого и прошлого года поднимаются наверх (однофамильцы прошлых лет — вниз).
        const y = Number(u.searchParams.get('y'));
        const found = await tmdb.search(type, q, /[Ѐ-ӿ]/.test(q) ? 'ru-RU' : 'en-US');
        const near = (r) => (Number.isInteger(y) && y > 1900 && r.year !== null && r.year !== undefined && r.year <= y && r.year >= y - 1 ? 0 : 1);
        json(send, res, 200, { ok: true, results: found.map((r, i) => [r, i]).sort((a, b) => near(a[0]) - near(b[0]) || a[1] - b[1]).map((x) => x[0]) });
        return true;
      }

      throw new AdminError(404, 'not_found', 'нет такого маршрута');
    } catch (err) {
      const pub = publicError(err);
      if (pub) { json(send, res, pub.status, pub.body, pub.status === 401 && err.code === 'no_session' ? { 'Set-Cookie': clearCookie } : {}); return true; }
      // Неожиданная ошибка: наружу — без подробностей, в лог — имя и код, без сообщения драйвера.
      log(`admin: ${route.replace(/\d+/g, ':id')} failed (${err?.name ?? 'Error'}${err?.code ? ` ${err.code}` : ''})`);
      json(send, res, 500, { ok: false, error: 'internal', message: 'внутренняя ошибка' });
      return true;
    }
  };
}
