// Сквозная проверка закрытой части на настоящем Postgres. Запускается только с TEST_DATABASE_URL
// (пустая база, которую можно портить); без переменной тест пропускается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { connect } from '../src/db.js';
import { migrate } from '../src/migrations.js';
import { createApp } from '../src/http/app.js';
import { createAdminApi } from '../src/admin/routes.js';
import { createStore } from '../src/admin/store.js';
import { createSessions, createLoginLimiter } from '../src/admin/auth.js';
import { buildDraft } from '../src/import/pipeline.js';
import { currentRankings, currentSnapshot } from '../src/ranking/recount.js';

const url = process.env.TEST_DATABASE_URL;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = 'integration-secret-0123456789-abcdefgh';

const extraction = {
  complete: true, notes: null,
  lists: [{ title: 'The 5 Best TV Shows of 2026', category: 'series', ranking_year: 2026, kind: 'editorial', author: null, rank_type: 'ranked', declared_size: 5,
    entries: [['Harbor Lights', 5, 2], ['Les Enfants du siècle', 4, null], ['Quiet Division', 3, null], ['The Cartographer’s Daughter', 2, null], ['Northern Line', 1, null]]
      .map(([raw_title, rank, season_number]) => ({ raw_title, entry_type: 'main', rank, season_number }))
      .concat([{ raw_title: 'Paper Kingdom', entry_type: 'hm', rank: null, season_number: null }]) }],
};
const TITLES = { 101: 'Harbor Lights', 102: 'Les Enfants du siècle', 103: 'Quiet Division', 104: 'The Cartographer’s Daughter', 105: 'Northern Line', 106: 'Paper Kingdom' };
const tmdb = {
  async search(type, q) { return Object.entries(TITLES).filter(([, t]) => t === q).map(([id, t]) => ({ tmdb_type: type, tmdb_id: Number(id), title: t, original_title: t, year: 2026, original_language: 'en', popularity: 1, poster_path: null })); },
  async details(type, id) { return { tmdb_type: type, tmdb_id: id, kind: 'series', title_original: TITLES[id], title_en: TITLES[id], title_ru: null, year: 2026, last_year: 2026,
    in_production: false, seasons: 2, popularity: 1, original_language: id === 102 ? 'fr' : 'en', countries: ['US'], is_anime: false, is_documentary: false, poster_path: '/p.jpg' }; },
};

test('закрытая часть на настоящей базе: импорт → подтверждение → снятие → повтор', { skip: url ? false : 'нет TEST_DATABASE_URL' }, async () => {
  const sql = connect(url);
  await migrate(sql, join(root, 'migrations'));
  const html = readFileSync(join(root, 'test/fixtures/list-reversed.html'), 'utf8');
  let pageHtml = html;
  const store = createStore(sql);
  const api = createAdminApi({
    config: { adminSecret: SECRET, anthropicApiKey: 'k'.repeat(30), extractModel: 'claude-test' },
    sql, tmdb, store, sessions: createSessions(sql), limiter: createLoginLimiter(),
    buildDraftImpl: (input, deps) => buildDraft(input, { ...deps,
      fetchPageImpl: async (u) => ({ url: u, html: pageHtml }),
      extractImpl: async () => ({ result: structuredClone(extraction), usage: { input_tokens: 1, output_tokens: 1 }, model: 'claude-test' }) }),
  });
  const server = createServer(createApp({ health: async () => ({ ok: true }), adminApi: api,
    rankings: { list: () => currentRankings(sql), get: (key) => currentSnapshot(sql, key) } }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { origin: base, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json(), headers: r.headers };
  };

  try {
    const login = await call('POST', '/admin/api/login', { secret: SECRET });
    assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie').split(';')[0];
    const [{ n: sessions }] = await sql`select count(*)::int as n from admin_sessions`;
    assert.equal(sessions, 1);
    const [{ token_hash: stored }] = await sql`select token_hash from admin_sessions`;
    assert.ok(!cookie.includes(stored), 'в базе хеш, а не токен');

    // импорт: черновик с сопоставлением; повтор — тот же черновик
    const imp = await call('POST', '/admin/api/drafts', { url: 'https://weekly.example/tv/best-tv-shows-2026/?utm=1' });
    assert.deepEqual([imp.status, imp.body.duplicate], [200, false]);
    assert.equal((await call('POST', '/admin/api/drafts', { url: 'https://weekly.example/tv/best-tv-shows-2026/' })).body.duplicate, true);
    // отклонённый черновик повторным разбором возвращается в очередь
    assert.equal((await call('POST', `/admin/api/drafts/${imp.body.id}/reject`, {})).status, 200);
    assert.equal((await call('GET', '/admin/api/drafts')).body.drafts.length, 0);
    const reparsed = await call('POST', '/admin/api/drafts', { url: 'https://weekly.example/tv/best-tv-shows-2026/' });
    assert.deepEqual([reparsed.body.id, reparsed.body.duplicate], [imp.body.id, false]);
    const draft = (await call('GET', `/admin/api/drafts/${imp.body.id}`)).body.draft;
    assert.deepEqual(draft.payload.match, { auto: 6, ambiguous: 0, unmatched: 0 });
    assert.equal((await call('GET', '/admin/api/drafts')).body.drafts.length, 1);

    // группа
    const g = await call('POST', '/admin/api/groups', { name: 'Example Weekly', kind: 'outlet', market: 'US', language: 'en' });
    assert.equal(g.body.group.slug, 'example-weekly');
    assert.equal((await call('POST', '/admin/api/groups', { name: 'Example Weekly', kind: 'outlet' })).body.group.slug, 'example-weekly-2');
    assert.equal((await call('POST', '/admin/api/groups', { name: 'X', kind: 'outlet' })).status, 400);
    assert.equal((await call('POST', '/admin/api/groups', { name: 'Кинопоиск', kind: 'outlet', market: 'RU', language: 'ru' })).body.group.slug, 'kinopoisk');

    const decision = (over = {}) => ({ lists: [{
      group_id: Number(g.body.group.id), kind: 'editorial', category: 'series', ranking_year: 2026, list_scope: 'general',
      title: 'The 5 Best TV Shows of 2026', author: '', order: 'ranked', checks: draft.payload.lists[0].checks,
      entries: draft.payload.lists[0].entries.map((e) => ({ raw_title: e.raw_title, entry_type: e.entry_type, rank: e.source_rank, season_number: e.season_number,
        work: { tmdb_type: e.match.work.tmdb_type, tmdb_id: e.match.work.tmdb_id } })),
      ...over }] });

    // отказы подтверждения ничего не пишут
    const noWork = decision(); noWork.lists[0].entries[1].work = null;
    assert.equal((await call('POST', `/admin/api/drafts/${imp.body.id}/approve`, noWork)).status, 400);
    const noRank = decision(); noRank.lists[0].entries[0].rank = null;
    assert.equal((await call('POST', `/admin/api/drafts/${imp.body.id}/approve`, noRank)).status, 400);
    assert.equal((await call('POST', `/admin/api/drafts/${imp.body.id}/approve`, decision({ group_id: 999999 }))).status, 400);
    assert.equal((await call('POST', `/admin/api/drafts/${imp.body.id}/approve`, decision({ kind: 'personal', author: ' ' }))).status, 400);
    assert.equal((await sql`select count(*)::int as n from lists`)[0].n, 0);
    assert.equal((await sql`select count(*)::int as n from works`)[0].n, 0);

    // подтверждение
    const ok = await call('POST', `/admin/api/drafts/${imp.body.id}/approve`, decision());
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const listId = ok.body.lists[0];
    const rows = await sql`
      select e.raw_title, e.entry_type, e.rank_from, e.rank_to, e.ranked, e.season_number, w.tmdb_id, w.original_language
        from lists l join list_entries e on e.revision_id = l.current_revision join works w on w.id = e.work_id
       where l.id = ${listId} order by e.rank_from nulls last`;
    assert.deepEqual(rows.map((r) => [r.raw_title, r.rank_from, r.entry_type]), [
      ['Northern Line', 1, 'main'], ['The Cartographer’s Daughter', 2, 'main'], ['Quiet Division', 3, 'main'],
      ['Les Enfants du siècle', 4, 'main'], ['Harbor Lights', 5, 'main'], ['Paper Kingdom', null, 'hm']]);
    assert.equal(rows.find((r) => r.raw_title === 'Harbor Lights').season_number, 2);
    assert.equal(rows.find((r) => r.raw_title === 'Les Enfants du siècle').original_language, 'fr');
    const [list] = await sql`select status, approved_at, current_revision from lists where id = ${listId}`;
    assert.equal(list.status, 'approved');
    assert.ok(list.approved_at && list.current_revision);
    assert.equal((await sql`select status from import_drafts where id = ${imp.body.id}`)[0].status, 'resolved');
    assert.equal((await sql`select count(*)::int as n from title_aliases`)[0].n, 6);
    assert.equal((await call('GET', '/admin/api/drafts')).body.drafts.length, 0);
    assert.equal((await call('POST', `/admin/api/drafts/${imp.body.id}/approve`, decision())).status, 409, 'второй раз тот же черновик не подтверждается');
    assert.equal((await call('POST', `/admin/api/drafts/${imp.body.id}/reject`, {})).status, 409);

    // рейтинг пересчитан и опубликован снимком
    assert.deepEqual([ok.body.recounted, ok.body.recount_failed], [1, 0]);
    const pub = await (await fetch(`${base}/api/rankings/2026/series`)).json();
    assert.deepEqual(pub.rows.slice(0, 2).map((r) => [r.place, r.work.title, r.score]), [[1, 'Northern Line', 10], [2, 'The Cartographer’s Daughter', 7]]);
    assert.deepEqual([pub.groups, pub.lists, pub.maturity], [1, 1, 'forming']);
    assert.equal(pub.rows.find((r) => r.work.title === 'Paper Kingdom').hm_groups, 1);
    assert.equal(pub.rows[0].votes[0].url, 'https://weekly.example/tv/best-tv-shows-2026/');
    assert.equal((await (await fetch(`${base}/api/rankings`)).json()).rankings.length, 3);
    assert.equal((await fetch(`${base}/api/rankings/2026/film`)).status, 404);

    // в зачёте
    const lists = (await call('GET', '/admin/api/lists')).body.lists;
    assert.deepEqual([lists.length, lists[0].status, lists[0].entries, lists[0].group_name], [1, 'approved', 5, 'Example Weekly']);

    // обновлённая страница → новый черновик → новая ревизия того же бюллетеня, не второй голос
    pageHtml = html.replace('It was a strange year', 'It was, in hindsight, a strange year');
    const imp2 = await call('POST', '/admin/api/drafts', { url: 'https://weekly.example/tv/best-tv-shows-2026/' });
    assert.equal(imp2.body.duplicate, false);
    const draft2 = (await call('GET', `/admin/api/drafts/${imp2.body.id}`)).body.draft;
    assert.ok(draft2.payload.lists[0].entries.every((e) => e.match.via === 'alias'), 'подтверждённые названия берутся из памяти');
    const again = { lists: [{ ...decision().lists[0], entries: draft2.payload.lists[0].entries.map((e) => ({ raw_title: e.raw_title, entry_type: e.entry_type,
      rank: e.source_rank, season_number: e.season_number, work: { work_id: Number(e.match.work.work_id) } })) }] };
    const ok2 = await call('POST', `/admin/api/drafts/${imp2.body.id}/approve`, again);
    assert.equal(ok2.status, 200, JSON.stringify(ok2.body));
    assert.deepEqual(ok2.body.lists, [listId]);
    assert.equal((await sql`select count(*)::int as n from lists`)[0].n, 1);
    assert.equal((await sql`select count(*)::int as n from list_revisions`)[0].n, 2);
    assert.equal((await sql`select count(*)::int as n from works`)[0].n, 6);

    // пометка сверки видна в источниках; пустую группу можно удалить, группу со списком — нельзя
    assert.equal((await call('POST', `/admin/api/lists/${listId}/verification`, { value: 'index' })).status, 200);
    assert.equal((await call('POST', `/admin/api/lists/${listId}/verification`, { value: 'maybe' })).status, 400);
    const withMark = await (await fetch(`${base}/api/rankings/2026/series`)).json();
    assert.equal(withMark.sources[0].lists[0].verification, 'index');
    assert.equal(withMark.rows[0].votes[0].split, 1);
    const spare = await call('POST', '/admin/api/groups', { name: 'Заведена по ошибке', kind: 'outlet' });
    assert.equal((await call('POST', `/admin/api/groups/${spare.body.group.id}/delete`, {})).status, 200);
    assert.equal((await call('POST', `/admin/api/groups/${spare.body.group.id}/delete`, {})).status, 404);
    const [{ group_id: usedGroup }] = await sql`select group_id from lists where id = ${listId}`;
    assert.equal((await call('POST', `/admin/api/groups/${usedGroup}/delete`, {})).status, 409);

    // снятие с зачёта
    assert.equal((await call('POST', `/admin/api/lists/${listId}/withdraw`, {})).status, 200);
    assert.equal((await call('POST', `/admin/api/lists/${listId}/withdraw`, {})).status, 409);
    assert.equal((await (await fetch(`${base}/api/rankings/2026/series`)).json()).rows.length, 0, 'снятый список уходит из рейтинга');
    assert.deepEqual((await sql`select status, current_revision from lists where id = ${listId}`)[0], { status: 'withdrawn', current_revision: null });
    assert.equal((await sql`select count(*)::int as n from list_entries`)[0].n, 12, 'позиции снятого списка не удаляются');
    // возврат в зачёт — с последней ревизией
    assert.equal((await call('POST', `/admin/api/lists/${listId}/restore`, {})).status, 200);
    assert.equal((await call('POST', `/admin/api/lists/${listId}/restore`, {})).status, 409);
    const [back] = await sql`select status, current_revision, (select max(id) from list_revisions) as latest from lists where id = ${listId}`;
    assert.deepEqual([back.status, back.current_revision], ['approved', back.latest]);
    assert.equal((await (await fetch(`${base}/api/rankings/2026/series`)).json()).rows.length, 6, 'возвращённый — возвращается');

    // сняли, разобрали ту же страницу заново и подтвердили тот же черновик с правкой: это не конфликт, позиции переписаны
    assert.equal((await call('POST', `/admin/api/lists/${listId}/withdraw`, {})).status, 200);
    const imp3 = await call('POST', '/admin/api/drafts', { url: 'https://weekly.example/tv/best-tv-shows-2026/' });
    assert.deepEqual([imp3.body.id, imp3.body.duplicate], [imp2.body.id, false], 'снятый список возвращает свой черновик в очередь');
    const trimmed = { lists: [{ ...again.lists[0], entries: [...again.lists[0].entries.slice(0, 4),
      { raw_title: 'The World Cup', entry_type: 'out', rank: 1, season_number: null, work: null }] }] };
    const ok3 = await call('POST', `/admin/api/drafts/${imp3.body.id}/approve`, trimmed);
    assert.equal(ok3.status, 200, JSON.stringify(ok3.body));
    assert.equal((await sql`select count(*)::int as n from list_revisions`)[0].n, 2, 'ревизия та же, не третья');
    const [cur] = await sql`select current_revision from lists where id = ${listId}`;
    assert.equal((await sql`select count(*)::int as n from list_entries where revision_id = ${cur.current_revision}`)[0].n, 5, 'позиции ревизии переписаны');
    assert.deepEqual((await sql`select entry_type, rank_from, work_id from list_entries where revision_id = ${cur.current_revision} and entry_type = 'out'`)[0],
      { entry_type: 'out', rank_from: 1, work_id: null }, 'позиция вне зачёта хранится без произведения и со своим местом');
    const outPub = await (await fetch(`${base}/api/rankings/2026/series`)).json();
    assert.equal(outPub.rows.length, 4, 'вне зачёта в рейтинг не попадает');
    assert.equal(outPub.rows[0].votes[0].of, 5, 'но входит в размер списка');
    assert.equal(outPub.rows[0].score, 7, 'и первое место остаётся за ней: лучший сериал получает очки второго');
    // возвращаем полный состав для проверок ниже
    assert.equal((await call('POST', `/admin/api/lists/${listId}/withdraw`, {})).status, 200);
    const imp4 = await call('POST', '/admin/api/drafts', { url: 'https://weekly.example/tv/best-tv-shows-2026/' });
    assert.equal((await call('POST', `/admin/api/drafts/${imp4.body.id}/approve`, again)).status, 200);
    assert.equal((await (await fetch(`${base}/api/rankings/2026/series`)).json()).rows.length, 6);
    assert.deepEqual((await call('POST', '/admin/api/recount', {})).body, { ok: true, recounted: 1, recount_failed: 0 });
    const [{ n: snaps }] = await sql`select count(*)::int as n from ranking_snapshots`;
    assert.equal(snaps, 30, 'десять пересчётов по три методики; старые снимки не удаляются');
    assert.equal((await sql`select count(*)::int as n from ranking_current`)[0].n, 3);
    assert.deepEqual((await sql`select action from audit_log order by id`).map((r) => r.action), ['draft_rejected', 'list_approved', 'list_approved', 'list_verification', 'group_deleted', 'list_withdrawn', 'list_restored', 'list_withdrawn', 'list_approved', 'list_withdrawn', 'list_approved']);

    // материал со снятым списком можно разобрать заново; пока список в зачёте — нельзя
    assert.equal((await call('POST', '/admin/api/drafts', { url: 'https://weekly.example/tv/best-tv-shows-2026/' })).body.duplicate, true);
    assert.equal((await call('POST', `/admin/api/lists/${listId}/withdraw`, {})).status, 200);
    const redo = await call('POST', '/admin/api/drafts', { url: 'https://weekly.example/tv/best-tv-shows-2026/' });
    assert.equal(redo.body.duplicate, false);
    assert.equal((await sql`select status from import_drafts where id = ${redo.body.id}`)[0].status, 'new');

    // раздел «Аниме»: тот же материал подтверждается как список аниме; сериалы и фильмы стоят рядом
    const redoDraft = (await call('GET', `/admin/api/drafts/${redo.body.id}`)).body.draft;
    const animeEntries = redoDraft.payload.lists[0].entries.map((e) => ({ raw_title: e.raw_title, entry_type: e.entry_type,
      rank: e.source_rank, season_number: e.season_number, work: { work_id: Number(e.match.work.work_id) } }));
    animeEntries[0].work = { tmdb_type: 'movie', tmdb_id: 106 };
    const asSeries = { lists: [{ ...decision().lists[0], entries: animeEntries }] };
    assert.equal((await call('POST', `/admin/api/drafts/${redo.body.id}/approve`, asSeries)).status, 400, 'в списке сериалов карточка фильма не проходит');
    const asAnime = { lists: [{ ...decision().lists[0], category: 'anime', title: 'The 5 Best Anime of 2026', entries: animeEntries }] };
    const animeOk = await call('POST', `/admin/api/drafts/${redo.body.id}/approve`, asAnime);
    assert.equal(animeOk.status, 200, JSON.stringify(animeOk.body));
    const animePub = await (await fetch(`${base}/api/rankings/2026/anime`)).json();
    assert.equal(animePub.category, 'anime');
    assert.equal(animePub.rows.length, 6);
    assert.equal(animePub.groups, 1);
    assert.ok(animePub.rows.some((r) => r.work.tmdb.type === 'movie'), 'фильм в рейтинге аниме');
    assert.equal((await sql`select count(*)::int as n from ranking_current where category = 'anime'`)[0].n, 3);
    assert.equal((await fetch(`${base}/api/rankings/2026/game`)).status, 404);

    // выход гасит сессию в базе
    await call('POST', '/admin/api/logout', {});
    assert.equal((await sql`select count(*)::int as n from admin_sessions`)[0].n, 0);
    assert.equal((await call('GET', '/admin/api/lists')).status, 401);
  } finally {
    await new Promise((r) => server.close(r));
    await sql.end({ timeout: 5 });
  }
});
