// Закрытая часть: /admin/api/*. Всё, кроме входа, требует сессии.
// Изменяющие запросы — только POST с JSON и своим Origin (плюс кука SameSite=Strict).

import { AdminError } from './store.js';
import { secretMatches, parseCookies, sessionCookie, clearCookie, SESSION_COOKIE } from './auth.js';
import { buildDraft, saveDraft } from '../import/pipeline.js';
import { matchDraft } from '../match/match.js';
import { recount, rankingKeys } from '../ranking/recount.js';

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

      if (route === 'GET /drafts') { json(send, res, 200, { ok: true, drafts: await store.listDrafts('new') }); return true; }

      if (route === 'POST /drafts') {
        if (!config.anthropicApiKey) throw new AdminError(503, 'import_off', 'импорт выключен: не задан ANTHROPIC_API_KEY');
        const body = await readJson(req);
        if (typeof body.url !== 'string') throw new AdminError(400, 'url', 'нужен адрес источника');
        if (body.text !== undefined && typeof body.text !== 'string') throw new AdminError(400, 'text', 'текст должен быть строкой');
        const draft = await buildDraftImpl({ url: body.url, text: body.text }, { apiKey: config.anthropicApiKey, model: config.extractModel });
        if (tmdb) await matchDraft(draft, { tmdb, alias: store.aliasLookup });
        json(send, res, 200, { ok: true, ...(await saveDraft(sql, draft)) });
        return true;
      }

      let m;
      if ((m = /^GET \/drafts\/(\d{1,12})$/.exec(route))) { json(send, res, 200, { ok: true, draft: await store.getDraft(m[1]) }); return true; }
      if ((m = /^POST \/drafts\/(\d{1,12})\/reject$/.exec(route))) { await store.rejectDraft(m[1]); json(send, res, 200, { ok: true }); return true; }
      if ((m = /^POST \/drafts\/(\d{1,12})\/approve$/.exec(route))) {
        const body = await readJson(req);
        const fetchDetails = async (type, id) => {
          if (!tmdb) throw new AdminError(503, 'tmdb_off', 'TMDB не настроен: произведение можно добавить только вручную');
          return tmdb.details(type, id);
        };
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

      if ((m = /^POST \/lists\/(\d{1,12})\/restore$/.exec(route))) { const k = await store.restoreList(m[1]); json(send, res, 200, { ok: true, ...(await recountAll([k])) }); return true; }
      if (route === 'POST /recount') { json(send, res, 200, { ok: true, ...(await recountAll(await (deps.rankingKeysImpl ?? rankingKeys)(sql))) }); return true; }

      if (route === 'GET /tmdb/search') {
        if (!tmdb) throw new AdminError(503, 'tmdb_off', 'TMDB не настроен');
        const u = new URL(req.url, 'http://x');
        const type = u.searchParams.get('type');
        const q = (u.searchParams.get('q') ?? '').trim();
        if (!['movie', 'tv'].includes(type) || q.length === 0 || q.length > 200) throw new AdminError(400, 'query', 'нужны type и q');
        json(send, res, 200, { ok: true, results: await tmdb.search(type, q, /[Ѐ-ӿ]/.test(q) ? 'ru-RU' : 'en-US') });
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
