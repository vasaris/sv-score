// Операции закрытой части над базой: очередь черновиков, группы, подтверждение и отмена списков.

import { normalizeList } from '../import/normalize.js';
import { titleKey } from '../match/match.js';
import { hostOf } from './triage.js';

export class AdminError extends Error {
  constructor(status, code, message) {
    super(message ?? code);
    this.name = 'AdminError';
    this.status = status;
    this.code = code;
  }
}
const bad = (code, message) => new AdminError(400, code, message);

const CATEGORIES = ['film', 'series'];
const SCOPES = ['general', 'regional', 'genre', 'international', 'other'];

function slugify(name) {
  const map = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
    п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
  const s = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[а-яё]/g, (c) => map[c] ?? '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return s || 'source';
}

export function createStore(sql) {
  // ---------- черновики ----------

  async function listDrafts(status = 'new') {
    return sql`
      select id, origin, source_url, canonical_url, lists_count, all_ok, status, created_at,
             payload->'page'->>'title' as page_title, payload->'page'->>'site_name' as site_name,
             payload->'match' as match, payload
        from import_drafts where status = ${status}
       order by created_at desc limit 200`;
  }

  /** Группа для материала: по домену (запомнен при прошлых подтверждениях), иначе по названию сайта. */
  /** Правило нумерации издания: 'down', 'countdown' или null. */
  async function numberingFor(canonicalUrl) {
    const host = hostOf(canonicalUrl);
    if (!host) return null;
    const [r] = await sql`select numbering from group_domains where host = ${host}`;
    return r?.numbering ?? null;
  }

  async function groupFor(canonicalUrl, siteName) {
    const host = hostOf(canonicalUrl);
    if (host) {
      const [g] = await sql`select g.id, g.name from group_domains d join voting_groups g on g.id = d.group_id where d.host = ${host}`;
      if (g) return g;
    }
    if (typeof siteName === 'string' && siteName.trim()) {
      const rows = await sql`select id, name from voting_groups where lower(name) = lower(${siteName.trim()}) limit 2`;
      if (rows.length === 1) return rows[0];
    }
    return null;
  }

  async function getDraft(id) {
    const [d] = await sql`select id, origin, source_url, canonical_url, content_hash, lists_count, all_ok, status, created_at, payload
                            from import_drafts where id = ${id}`;
    if (!d) throw new AdminError(404, 'not_found', 'черновик не найден');
    return d;
  }

  async function rejectDraft(id) {
    const rows = await sql`update import_drafts set status = 'rejected', resolved_at = now()
                            where id = ${id} and status = 'new' returning id`;
    if (rows.length === 0) throw new AdminError(409, 'not_new', 'черновик уже разобран');
    await sql`insert into audit_log (action, details) values ('draft_rejected', ${sql.json({ draft_id: Number(id) })})`;
  }

  // ---------- группы ----------

  async function listGroups() {
    return sql`select id, slug, name, kind, market, language, in_main,
                      (select count(*)::int from lists l where l.group_id = g.id and l.status = 'approved') as approved_lists,
                      (select count(*)::int from lists l where l.group_id = g.id) as all_lists
                 from voting_groups g order by lower(name)`;
  }

  /** Удалить группу, за которой нет ни одного списка (даже снятого): заведена по ошибке. */
  async function deleteGroup(id) {
    return sql.begin(async (tx) => {
      const [g] = await tx`select id, name from voting_groups where id = ${id} for update`;
      if (!g) throw new AdminError(404, 'not_found', 'группа не найдена');
      const [{ n }] = await tx`select count(*)::int as n from lists where group_id = ${id}`;
      if (n > 0) throw new AdminError(409, 'group_in_use', `у группы есть списки (${n}), включая снятые: удалить нельзя`);
      await tx`delete from voting_groups where id = ${id}`;
      await tx`insert into audit_log (action, details) values ('group_deleted', ${tx.json({ group_id: Number(id), name: g.name })})`;
      return { name: g.name };
    });
  }

  /** Отметка, с чем сверен список: original — с публикацией, index — только с указателем. */
  async function setVerification(id, value) {
    if (!['original', 'index'].includes(value)) throw bad('verification', 'сверка: original или index');
    const rows = await sql`update lists set verification = ${value} where id = ${id} returning ranking_year as year, category, status`;
    if (rows.length === 0) throw new AdminError(404, 'not_found', 'список не найден');
    await sql`insert into audit_log (action, list_id, details) values ('list_verification', ${id}, ${sql.json({ value })})`;
    return rows[0];
  }

  async function createGroup({ name, kind, market = null, language = null }) {
    if (typeof name !== 'string' || name.trim().length < 2 || name.length > 120) throw bad('name', 'название группы: 2–120 знаков');
    if (!['outlet', 'critic', 'poll'].includes(kind)) throw bad('kind', 'тип группы: outlet, critic или poll');
    if (market !== null && !/^[A-Z]{2}$/.test(market)) throw bad('market', 'рынок: две заглавные буквы (US, GB, RU)');
    if (language !== null && !/^[a-z]{2,3}$/.test(language)) throw bad('language', 'язык: код из двух-трёх букв (en, ru)');
    const base = slugify(name.trim());
    for (let i = 0; i < 20; i += 1) {
      const slug = i === 0 ? base : `${base}-${i + 1}`;
      const rows = await sql`insert into voting_groups (slug, name, kind, market, language)
                             values (${slug}, ${name.trim()}, ${kind}, ${market}, ${language})
                             on conflict (slug) do nothing returning id, slug, name, kind, market, language, in_main`;
      if (rows.length > 0) return rows[0];
    }
    throw new AdminError(409, 'slug', 'не удалось подобрать адрес группы');
  }

  // ---------- подтверждение ----------

  /** Проверка и нормализация решения модератора по одному списку черновика. */
  function readDecision(d) {
    if (!d || typeof d !== 'object') throw bad('list', 'нет решения по списку');
    if (!Number.isInteger(d.group_id)) throw bad('group', 'не выбрана группа');
    if (!['editorial', 'personal'].includes(d.kind)) throw bad('kind', 'тип списка');
    if (!CATEGORIES.includes(d.category)) throw bad('category', 'категория: film или series');
    if (!Number.isInteger(d.ranking_year) || d.ranking_year < 1990 || d.ranking_year > 2100) throw bad('year', 'год рейтинга');
    if (!SCOPES.includes(d.list_scope ?? 'general')) throw bad('scope', 'охват списка');
    if (typeof d.title !== 'string' || d.title.trim().length === 0 || d.title.length > 300) throw bad('title', 'название списка');
    if (d.kind === 'personal' && (typeof d.author !== 'string' || d.author.trim().length === 0)) throw bad('author', 'у личного списка нужен автор');
    if (!['ranked', 'unranked'].includes(d.order)) throw bad('order', 'порядок: ranked или unranked');
    if (!Array.isArray(d.entries) || d.entries.length === 0 || d.entries.length > 600) throw bad('entries', 'нет позиций');
    const entries = d.entries.map((e, i) => {
      if (typeof e.raw_title !== 'string' || e.raw_title.trim().length === 0 || e.raw_title.length > 300) throw bad('entry', `позиция ${i + 1}: название`);
      if (!['main', 'hm', 'out'].includes(e.entry_type)) throw bad('entry', `позиция ${i + 1}: тип`);
      const rank = e.rank ?? null;
      if (rank !== null && (!Number.isInteger(rank) || rank < 1 || rank > 1000)) throw bad('entry', `позиция ${i + 1}: место`);
      const season = e.season_number ?? null;
      if (season !== null && (!Number.isInteger(season) || season < 0 || season > 99)) throw bad('entry', `позиция ${i + 1}: сезон`);
      // «Вне зачёта»: строка списка, которая не фильм и не сериал. Произведение ей не нужно.
      if (e.entry_type === 'out') return { raw_title: e.raw_title, entry_type: 'out', rank, season_number: null, work: null };
      const w = e.work;
      const okTmdb = w && ['movie', 'tv'].includes(w.tmdb_type) && Number.isInteger(w.tmdb_id) && w.tmdb_id > 0;
      const okManual = w && w.manual === true;
      const okExisting = w && Number.isInteger(w.work_id) && w.work_id > 0;
      if (okExisting) return { raw_title: e.raw_title, entry_type: e.entry_type, rank, season_number: season, work: { work_id: w.work_id } };
      if (!okTmdb && !okManual) throw bad('entry', `позиция ${i + 1} («${e.raw_title.slice(0, 60)}»): не выбрано произведение`);
      if (okTmdb && (w.tmdb_type === 'tv') !== (d.category === 'series')) throw bad('entry', `позиция ${i + 1}: тип произведения не совпадает с категорией списка`);
      return { raw_title: e.raw_title, entry_type: e.entry_type, rank, season_number: season,
        work: okTmdb ? { tmdb_type: w.tmdb_type, tmdb_id: w.tmdb_id } : { manual: true } };
    });
    // Блок из одних упоминаний допустим: это приложение к материалу, в подсчёте он только ставит отметки.
    if (entries.length === 0) throw bad('entries', 'в списке нет позиций');
    if (!entries.some((e) => e.entry_type !== 'out')) throw bad('entries', 'в списке нет ни одной позиции в зачёт');
    if (d.order === 'ranked' && entries.some((e) => e.entry_type !== 'hm' && e.rank === null)) throw bad('entries', 'у ранжированного списка место нужно каждой основной позиции');
    const numbering = ['down', 'countdown'].includes(d.numbering) ? d.numbering : null;
    return { ...d, numbering, list_scope: d.list_scope ?? 'general', title: d.title.trim(), author: d.kind === 'personal' ? d.author.trim() : null, entries };
  }

  async function upsertWork(tx, category, entry, details) {
    if (entry.work.work_id) {
      const [w] = await tx`select id, kind from works where id = ${entry.work.work_id}`;
      if (!w || w.kind !== category) throw bad('entry', `«${entry.raw_title.slice(0, 60)}»: произведение не найдено или другой категории`);
      return w.id;
    }
    if (entry.work.manual) {
      const [row] = await tx`insert into works (kind, title_original) values (${category}, ${entry.raw_title.trim()}) returning id`;
      return row.id;
    }
    const [existing] = await tx`select id from works where tmdb_type = ${entry.work.tmdb_type} and tmdb_id = ${entry.work.tmdb_id}`;
    if (existing) return existing.id;
    const w = details.get(`${entry.work.tmdb_type}:${entry.work.tmdb_id}`);
    if (!w) throw new AdminError(502, 'tmdb', `не удалось получить карточку TMDB для «${entry.raw_title.slice(0, 60)}»`);
    const lang = typeof w.original_language === 'string' && /^[a-z]{2,3}$/.test(w.original_language) ? w.original_language : null;
    const rel = w.release ?? null;
    const checkedAt = w.release_checked ? new Date() : null;
    const seasonAir = w.season_air ?? null;
    const [row] = await tx`
      insert into works (kind, title_original, title_en, title_ru, year, last_year, original_language, countries,
                         is_anime, is_documentary, tmdb_type, tmdb_id, poster_path, release_date, release_country, release_checked_at,
                         season_air, season_checked_at)
      values (${w.kind}, ${w.title_original || entry.raw_title}, ${w.title_en}, ${w.title_ru}, ${w.year}, ${w.last_year}, ${lang},
              ${w.countries}, ${w.is_anime}, ${w.is_documentary}, ${w.tmdb_type}, ${w.tmdb_id}, ${w.poster_path},
              ${rel?.date ?? null}, ${rel?.country ?? null}, ${checkedAt},
              ${seasonAir ? tx.json(seasonAir) : null}, ${seasonAir ? new Date() : null})
      on conflict (tmdb_type, tmdb_id) do update set updated_at = now()
      returning id`;
    return row.id;
  }

  /**
   * Подтвердить черновик: по каждому включённому списку — бюллетень, ревизия, позиции.
   * @param {(type: string, id: number) => Promise<object>} fetchDetails карточка TMDB (вызывается до транзакции)
   */
  async function approveDraft(id, body, fetchDetails) {
    const draft = await getDraft(id);
    if (draft.status !== 'new') throw new AdminError(409, 'not_new', 'черновик уже разобран');
    if (!body || !Array.isArray(body.lists) || body.lists.length === 0) throw bad('lists', 'не выбран ни один список');
    const decisions = body.lists.map(readDecision);

    // Карточки TMDB для произведений, которых ещё нет в базе, — до транзакции: сеть внутри неё не держим.
    const details = new Map();
    for (const d of decisions) {
      for (const e of d.entries) {
        if (!e.work || e.work.manual || e.work.work_id) continue;
        const key = `${e.work.tmdb_type}:${e.work.tmdb_id}`;
        if (details.has(key)) continue;
        const [have] = await sql`select 1 from works where tmdb_type = ${e.work.tmdb_type} and tmdb_id = ${e.work.tmdb_id}`;
        details.set(key, have ? null : await fetchDetails(e.work.tmdb_type, e.work.tmdb_id));
      }
    }

    return sql.begin(async (tx) => {
      const [locked] = await tx`select status from import_drafts where id = ${id} for update`;
      if (locked.status !== 'new') throw new AdminError(409, 'not_new', 'черновик уже разобран');
      const created = [];
      for (const d of decisions) {
        const [group] = await tx`select id from voting_groups where id = ${d.group_id}`;
        if (!group) throw bad('group', 'группа не найдена');

        const norm = normalizeList({
          title: d.title, category: d.category, ranking_year: d.ranking_year, kind: d.kind, author: d.author,
          rank_type: d.order, declared_size: null,
          entries: d.entries.map((e) => ({ raw_title: e.raw_title, entry_type: e.entry_type, rank: e.rank, season_number: e.season_number })),
        });

        let authorId = null;
        if (d.author) {
          const [a] = await tx`select id from authors where lower(name) = lower(${d.author}) order by id limit 1`;
          authorId = a ? a.id : (await tx`insert into authors (name) values (${d.author}) returning id`)[0].id;
        }

        // Тот же бюллетень (адрес, категория, год, автор) — новая ревизия, а не второй голос.
        let [list] = await tx`
          select id, group_id from lists
           where canonical_url = ${draft.canonical_url} and category = ${d.category} and ranking_year = ${d.ranking_year}
             and coalesce(author_id, 0) = ${authorId ?? 0}`;
        if (!list) {
          const pub = /^(\d{4}-\d{2}-\d{2})/.exec(String(draft.payload?.page?.published ?? ''))?.[1] ?? null;
          [list] = await tx`
            insert into lists (group_id, author_id, kind, ranking_year, category, list_scope, title, canonical_url, publication_date)
            values (${d.group_id}, ${authorId}, ${d.kind}, ${d.ranking_year}, ${d.category}, ${d.list_scope}, ${d.title}, ${draft.canonical_url}, ${pub})
            returning id, group_id`;
        } else if (created.includes(list.id)) {
          throw new AdminError(409, 'same_ballot', 'в материале два списка одной категории без автора: объедините их или задайте автора');
        }

        const [rev] = await tx`
          insert into list_revisions (list_id, rank_type, declared_size, content_hash, extraction_version, checks, origin, draft_id)
          values (${list.id}, ${norm.rank_type}, ${null}, ${draft.content_hash}, ${`draft:${draft.id}`},
                  ${sql.json(d.checks ?? {})}, ${draft.origin}, ${draft.id})
          on conflict (list_id, content_hash, extraction_version) do update
            set rank_type = excluded.rank_type, checks = excluded.checks, origin = excluded.origin
          returning id`;
        // Тот же черновик подтверждают повторно (список сняли с зачёта и вернули с правками): позиции пишем заново.
        await tx`delete from list_entries where revision_id = ${rev.id}`;

        for (const [i, e] of norm.entries.entries()) {
          const src = d.entries[i];
          const workId = src.work ? await upsertWork(tx, d.category, src, details) : null;
          await tx`
            insert into list_entries (revision_id, position, entry_type, rank_from, rank_to, ranked, raw_title, season_number, work_id, match_status)
            values (${rev.id}, ${e.position}, ${e.entry_type}, ${e.rank_from}, ${e.rank_to}, ${e.ranked}, ${e.raw_title}, ${e.season_number}, ${workId}, 'confirmed')`;
          const key = workId === null ? null : titleKey(e.raw_title);
          if (key) {
            await tx`insert into title_aliases (category, ranking_year, title_key, work_id)
                     values (${d.category}, ${d.ranking_year}, ${key}, ${workId})
                     on conflict (category, ranking_year, title_key) do update set work_id = excluded.work_id`;
          }
        }

        await tx`update lists set group_id = ${d.group_id}, kind = ${d.kind}, list_scope = ${d.list_scope}, title = ${d.title},
                        status = 'approved', current_revision = ${rev.id}, approved_at = now()
                  where id = ${list.id}`;
        await tx`insert into audit_log (action, list_id, details)
                 values ('list_approved', ${list.id}, ${sql.json({ draft_id: Number(draft.id), revision_id: Number(rev.id), entries: norm.entries.length })})`;
        created.push(list.id);
      }
      const host = hostOf(draft.canonical_url);
      if (host && host.length >= 3 && host.length <= 253) {
        const numbering = decisions.find((d) => d.numbering)?.numbering ?? null;
        await tx`insert into group_domains (host, group_id, numbering) values (${host}, ${decisions[0].group_id}, ${numbering})
                 on conflict (host) do update set group_id = excluded.group_id, updated_at = now(),
                   numbering = coalesce(excluded.numbering, group_domains.numbering)`;
      }
      await tx`update import_drafts set status = 'resolved', resolved_at = now() where id = ${id}`;
      const seen = new Map();
      for (const d of decisions) seen.set(`${d.ranking_year}:${d.category}`, { year: d.ranking_year, category: d.category });
      return { lists: created.map(Number), rankings: [...seen.values()] };
    });
  }

  // ---------- списки в зачёте ----------

  async function listLists() {
    return sql`
      select l.id, l.title, l.category, l.ranking_year, l.kind, l.list_scope, l.status, l.canonical_url, l.approved_at, l.verification,
             g.name as group_name, a.name as author,
             (select count(*)::int from list_entries e where e.revision_id = l.current_revision and e.entry_type = 'main') as entries
        from lists l join voting_groups g on g.id = l.group_id left join authors a on a.id = l.author_id
       order by l.approved_at desc nulls last, l.id desc limit 500`;
  }

  /** Снять список с зачёта. Ревизии и позиции остаются: решение обратимо (restoreList). */
  async function withdrawList(id) {
    const rows = await sql`update lists set status = 'withdrawn', current_revision = null, approved_at = null
                            where id = ${id} and status = 'approved' returning ranking_year as year, category`;
    if (rows.length === 0) throw new AdminError(409, 'not_approved', 'список не в зачёте');
    await sql`insert into audit_log (action, list_id) values ('list_withdrawn', ${id})`;
    return rows[0];
  }

  /** Вернуть снятый список в зачёт с его последней подтверждённой ревизией. */
  async function restoreList(id) {
    const rows = await sql`
      update lists l set status = 'approved', approved_at = now(),
             current_revision = (select max(r.id) from list_revisions r where r.list_id = l.id)
       where l.id = ${id} and l.status = 'withdrawn'
         and exists (select 1 from list_revisions r where r.list_id = l.id)
      returning ranking_year as year, category`;
    if (rows.length === 0) throw new AdminError(409, 'not_withdrawn', 'список не снят с зачёта');
    await sql`insert into audit_log (action, list_id) values ('list_restored', ${id})`;
    return rows[0];
  }

  async function aliasLookup(category, key, year) {
    if (!Number.isInteger(year)) return null;
    const [w] = await sql`
      select w.tmdb_type, w.tmdb_id, w.kind, w.title_original, w.title_en, w.title_ru, w.year, w.last_year,
             w.original_language, w.poster_path, w.id as work_id
        from title_aliases a join works w on w.id = a.work_id
       where a.category = ${category} and a.ranking_year = ${year} and a.title_key = ${key}`;
    return w ?? null;
  }

  // ---------- год выхода фильма к зрителю ----------

  /**
   * Произведения, у которых даты выхода не проверяли или проверяли раньше `before`
   * (фильмы — выход к зрителю, сериалы — сезоны).
   */
  async function worksToCheck(kind, limit, before = null) {
    return kind === 'film'
      ? sql`select id, tmdb_id from works where kind = 'film' and tmdb_type = 'movie' and merged_into is null
             and (release_checked_at is null or release_checked_at < ${before ?? new Date(0)}) order by id limit ${limit}`
      : sql`select id, tmdb_id from works where kind = 'series' and tmdb_type = 'tv' and merged_into is null
             and (season_checked_at is null or season_checked_at < ${before ?? new Date(0)}) order by id limit ${limit}`;
  }
  async function countWorksToCheck(kind, before = null) {
    const [r] = kind === 'film'
      ? await sql`select count(*)::int as n from works where kind = 'film' and tmdb_type = 'movie' and merged_into is null
                   and (release_checked_at is null or release_checked_at < ${before ?? new Date(0)})`
      : await sql`select count(*)::int as n from works where kind = 'series' and tmdb_type = 'tv' and merged_into is null
                   and (season_checked_at is null or season_checked_at < ${before ?? new Date(0)})`;
    return r.n;
  }
  async function saveSeasons(id, air) {
    await sql`update works set season_air = ${sql.json(air ?? {})}, season_checked_at = now(), updated_at = now() where id = ${id}`;
  }

  /** Позиции сериалов в подтверждённых списках года: сериал, сезон, даты сезонов, ручная правка. */
  async function seriesSeasons(year) {
    return sql`
      select distinct w.id, coalesce(w.title_en, w.title_original) as title, w.tmdb_id, e.season_number, w.season_air,
             w.season_checked_at, w.season_year_manual
        from lists l join list_entries e on e.revision_id = l.current_revision
        join works w0 on w0.id = e.work_id join works w on w.id = coalesce(w0.merged_into, w0.id)
       where l.status = 'approved' and l.ranking_year = ${year} and l.category = 'series' and w.kind = 'series'
       order by 2, 4`;
  }

  /** Ручной год сезона (season null — позиции без номера сезона; year null — снять правку). */
  async function setSeasonYear(id, season, year) {
    if (season !== null && !(Number.isInteger(season) && season >= 1 && season <= 200)) throw bad('season', 'сезон — целое 1–200 или null');
    if (year !== null && !(Number.isInteger(year) && year >= 1900 && year <= 2100)) throw bad('year', 'год — целое число 1900–2100 или null');
    const key = String(season ?? 0);
    const rows = year === null
      ? await sql`update works set season_year_manual = season_year_manual - ${key}, updated_at = now() where id = ${id} and kind = 'series' returning id`
      : await sql`update works set season_year_manual = season_year_manual || ${sql.json({ [key]: year })}, updated_at = now() where id = ${id} and kind = 'series' returning id`;
    if (rows.length === 0) throw new AdminError(404, 'not_found', 'сериал не найден');
    await sql`insert into audit_log (action, details) values ('season_year_set', ${sql.json({ work_id: Number(id), season, year })})`;
  }
  async function saveRelease(id, rel) {
    await sql`update works set release_date = ${rel?.date ?? null}, release_country = ${rel?.country ?? null},
                release_checked_at = now(), updated_at = now() where id = ${id}`;
  }

  /** Фильмы в подтверждённых списках года: год карточки TMDB, дата выхода к зрителю, ручная правка. */
  async function filmYears(year) {
    return sql`
      select distinct w.id, coalesce(w.title_en, w.title_original) as title, w.tmdb_id, w.year, w.release_date::text as release_date,
             w.release_country, w.release_checked_at, w.release_year_manual
        from lists l join list_entries e on e.revision_id = l.current_revision
        join works w0 on w0.id = e.work_id join works w on w.id = coalesce(w0.merged_into, w0.id)
       where l.status = 'approved' and l.ranking_year = ${year} and l.category = 'film' and w.kind = 'film'
       order by 2`;
  }

  /** Ручной год выхода к зрителю (null — снять правку). */
  async function setReleaseYear(id, year) {
    if (year !== null && !(Number.isInteger(year) && year >= 1900 && year <= 2100)) throw bad('year', 'год — целое число 1900–2100 или null');
    const rows = await sql`update works set release_year_manual = ${year}, updated_at = now() where id = ${id} and kind = 'film' returning id`;
    if (rows.length === 0) throw new AdminError(404, 'not_found', 'фильм не найден');
    await sql`insert into audit_log (action, details) values ('release_year_set', ${sql.json({ work_id: Number(id), year })})`;
  }

  return { worksToCheck, countWorksToCheck, saveRelease, saveSeasons, seriesSeasons, setSeasonYear, filmYears, setReleaseYear, groupFor, numberingFor, listDrafts, getDraft, rejectDraft, listGroups, createGroup, deleteGroup, setVerification, approveDraft, listLists, withdrawList, restoreList, aliasLookup };
}
