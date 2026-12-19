// Пересчёт рейтинга и публикация снимком.
// Снимок неизменяем; публичная часть читает только тот, на который указывает ranking_current.
// Пересчёт упал — указатель не сдвинулся, читатель видит прежний рейтинг.

import { METHODS } from '../scoring/methods.js';
import { aggregate, countedLists, isSupplement, maturity } from '../scoring/aggregate.js';

/**
 * Год фильма для рейтинга: когда он впервые стал доступен зрителю где угодно в мире (прокат, стриминг,
 * телевидение, диски; фестивальные показы не в счёт). Ручная правка сильнее TMDB. Пока дату выхода
 * не проверяли, берётся год карточки TMDB. Проверили, а выхода к зрителю нет — null: фильм в зачёте.
 */
export function filmYear(w) {
  if (!w) return null;
  if (Number.isInteger(w.release_year_manual)) return w.release_year_manual;
  if (w.release_checked_at) {
    if (!w.release_date) return null;
    const d = w.release_date instanceof Date ? w.release_date.toISOString() : String(w.release_date);
    return /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null;
  }
  return Number.isInteger(w.year) ? w.year : null;
}

/**
 * Год сезона сериала для рейтинга `year`: когда сезон впервые вышел к зрителю (TMDB, дата премьеры сезона).
 * Позиция без номера сезона — это сезон года рейтинга, а если в этом году сезона не было, последний
 * вышедший до него. Ручная правка (по номеру сезона, «0» — без номера) сильнее TMDB. Даты не проверяли
 * или сезона в TMDB нет — null: позиция в зачёте.
 */
export function seasonYear(w, season, year) {
  if (!w) return null;
  const key = Number.isInteger(season) && season > 0 ? String(season) : '0';
  const manual = w.season_year_manual?.[key];
  if (Number.isInteger(manual)) return manual;
  if (!w.season_checked_at || !w.season_air || typeof w.season_air !== 'object') return null;
  const yearOf = (d) => (typeof d === 'string' && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);
  if (key !== '0') return yearOf(w.season_air[key]);
  const years = Object.values(w.season_air).map(yearOf).filter((y) => Number.isInteger(y) && y <= year);
  return years.length > 0 ? Math.max(...years) : null;
}

/**
 * Собрать содержимое снимков из строк базы (чистая функция — проверяется без базы).
 * @param {{ lists: object[], entries: object[], works: object[], groups: object[] }} data
 * @returns {Record<string, object>} снимок на каждую методику
 */
export function buildSnapshots({ lists, entries, works, groups }, { year, category, now = new Date() }) {
  const workById = new Map(works.map((w) => [String(w.id), w]));
  const groupById = new Map(groups.map((g) => [String(g.id), g]));
  const byList = new Map(lists.map((l) => [String(l.id), { ...l, entries: [] }]));
  for (const e of entries) byList.get(String(e.list_id))?.entries.push(e);

  // Фильмы и сезоны сериалов, вышедшие к зрителю раньше года рейтинга, идут вне зачёта: место в списке
  // сохраняют, очков не получают, соседи не сдвигаются; упоминания таких позиций не учитываются вовсе.
  const isPast = (workId, season) => {
    if (workId === null || workId === undefined) return false;
    const w = workById.get(String(workId));
    const y = category === 'film' ? filmYear(w) : category === 'series' ? seasonYear(w, season, year) : null;
    return Number.isInteger(y) && y < year;
  };
  const input = [...byList.values()].map((l) => ({
    id: String(l.id),
    groupId: String(l.group_id),
    kind: l.kind,
    entries: l.entries.filter((e) => e.work_id !== null || e.entry_type === 'out')
      .filter((e) => !(e.entry_type === 'hm' && isPast(e.work_id, e.season_number)))
      .map((e) => {
        const past = e.entry_type === 'main' && isPast(e.work_id, e.season_number);
        return {
          workId: e.work_id === null || past ? null : String(e.work_id), type: past ? 'out' : e.entry_type,
          rankFrom: e.rank_from ?? undefined, rankTo: e.rank_to ?? undefined, ranked: e.ranked,
        };
      }),
  }));
  const inputById = new Map(input.map((l) => [l.id, l]));

  // Какие списки группы идут в зачёт — для страницы источников и статистики состава.
  const counted = new Set();
  const perGroup = new Map();
  for (const l of input) { if (!perGroup.has(l.groupId)) perGroup.set(l.groupId, []); perGroup.get(l.groupId).push(l); }
  const countedPerGroup = new Map();
  for (const [gid, gl] of perGroup) { const c = countedLists(gl); countedPerGroup.set(String(gid), c.length); for (const l of c) counted.add(l.id); }

  // Как тайтл называли сами издания, если это не совпадает с карточкой (старое название шоу, перевод):
  // по этим вариантам его находит поиск на сайте.
  const akaByWork = new Map();
  for (const e of entries) {
    if (e.work_id === null || e.work_id === undefined || typeof e.raw_title !== 'string') continue;
    const k = String(e.work_id);
    if (!akaByWork.has(k)) akaByWork.set(k, new Map());
    const t = e.raw_title.trim().slice(0, 80);
    if (t) akaByWork.get(k).set(t.toLocaleLowerCase(), t);
  }
  const aka = (w) => {
    const own = [w.title_en, w.title_original, w.title_ru].filter(Boolean).map((t) => t.toLocaleLowerCase());
    return [...(akaByWork.get(String(w.id)) ?? new Map()).entries()]
      .filter(([low]) => !own.some((t) => low.includes(t))).map(([, t]) => t).sort().slice(0, 6);
  };

  const publicWork = (w) => ({
    id: Number(w.id), kind: w.kind, title: w.title_en ?? w.title_original, title_original: w.title_original, title_ru: w.title_ru ?? null,
    year: (w.kind === 'film' ? filmYear(w) : null) ?? w.year ?? null, language: w.original_language ?? null, countries: w.countries ?? [], anime: w.is_anime === true,
    documentary: w.is_documentary === true, poster: w.poster_path ?? null,
    tmdb: w.tmdb_id ? { type: w.tmdb_type, id: w.tmdb_id } : null,
    aka: aka(w),
  });

  const sources = [...perGroup.keys()].map((gid) => {
    const g = groupById.get(gid);
    return {
      slug: g.slug, name: g.name, kind: g.kind, market: g.market ?? null, language: g.language ?? null,
      lists: perGroup.get(gid).map((l) => {
        const src = byList.get(l.id);
        return { id: Number(src.id), title: src.title, url: src.canonical_url, kind: src.kind, author: src.author ?? null,
          counted: counted.has(l.id), supplement: isSupplement(l), mentions: inputById.get(l.id).entries.filter((e) => e.type === 'hm').length, size: src.entries.filter((e) => e.entry_type !== 'hm').length, excluded: inputById.get(l.id).entries.filter((e) => e.type === 'out').length, rank_type: src.rank_type, verification: src.verification ?? 'original',
          published: src.publication_date ?? null };
      }),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const out = {};
  for (const methodId of Object.keys(METHODS)) {
    const agg = aggregate(input, { method: methodId });
    out[methodId] = {
      method: methodId, year, category, generated_at: now.toISOString(),
      groups: agg.groups, lists: agg.lists, publications: agg.publications, maturity: maturity(agg.groups),
      // Внутри одного места порядок показа: сначала те, у кого есть ещё и упоминания, затем по алфавиту.
      rows: agg.rows.filter((r) => workById.has(r.workId)).toSorted((a, b) => a.place - b.place || b.hmGroups - a.hmGroups
        || String(workById.get(a.workId).title_en ?? workById.get(a.workId).title_original).localeCompare(String(workById.get(b.workId).title_en ?? workById.get(b.workId).title_original), 'en', { sensitivity: 'base' }))
        .map((r) => ({
        place: r.place,
        work: publicWork(workById.get(r.workId)),
        score: Math.round(r.score * 10000) / 10000,
        groups: r.groups, lists: r.lists,
        first_places: Math.round(r.firstPlaces * 100) / 100,
        hm_groups: r.hmGroups,
        avg_rank: r.avgRank === null ? null : Math.round(r.avgRank * 10) / 10,
        ranked_lists: r.rankedLists,
        mention_share: Math.round(r.mentionShare * 1000) / 1000,
        votes: r.votes.map((v) => {
          const src = byList.get(v.listId);
          const g = groupById.get(String(src.group_id));
          const own = src.entries.filter((e) => String(e.work_id) === r.workId);
          const e = own.filter((x) => x.entry_type === 'main').sort((a, b) => a.rank_from - b.rank_from)[0] ?? own[0];
          return {
            group: g.slug, source: g.name, list_id: Number(src.id), list: src.title, url: src.canonical_url, author: src.author ?? null,
            type: v.main ? 'main' : 'hm',
            rank: v.main && e.ranked ? (e.rank_from === e.rank_to ? e.rank_from : [e.rank_from, e.rank_to]) : null,
            of: src.entries.filter((x) => x.entry_type !== 'hm').length,
            season: e?.season_number ?? null,
            points: Math.round(v.points * 10000) / 10000,
            // Сколько списков издания усреднено в один голос: очки списка уже поделены на это число.
            split: countedPerGroup.get(String(src.group_id)) ?? 1,
          };
        }).sort((a, b) => b.points - a.points || a.source.localeCompare(b.source)),
      })),
      sources,
    };
  }
  return out;
}

/** Пересчитать рейтинг года и категории и переключить указатели на новые снимки. */
export async function recount(sql, { year, category }) {
  return sql.begin(async (tx) => {
    // Два одновременных пересчёта одного рейтинга выстраиваются в очередь.
    await tx`select pg_advisory_xact_lock(${7_260_413}, ${year * 10 + (category === 'film' ? 1 : category === 'series' ? 2 : 3)})`;
    const lists = await tx`
      select l.id, l.group_id, l.kind, l.title, l.canonical_url, l.publication_date, l.verification, a.name as author, r.rank_type
        from lists l join voting_groups g on g.id = l.group_id join list_revisions r on r.id = l.current_revision
        left join authors a on a.id = l.author_id
       where l.status = 'approved' and l.ranking_year = ${year} and l.category = ${category}
         and l.list_scope = 'general' and g.in_main`;
    const ids = lists.map((l) => l.id);
    const entries = ids.length === 0 ? [] : await tx`
      select l.id as list_id, e.entry_type, e.rank_from, e.rank_to, e.ranked, e.season_number, e.raw_title, coalesce(w.merged_into, w.id) as work_id
        from lists l join list_entries e on e.revision_id = l.current_revision left join works w on w.id = e.work_id
       where l.id in ${tx(ids)}`;
    const workIds = [...new Set(entries.map((e) => e.work_id).filter((x) => x !== null))];
    const works = workIds.length === 0 ? [] : await tx`select * from works where id in ${tx(workIds)}`;
    const groupIds = [...new Set(lists.map((l) => l.group_id))];
    const groups = groupIds.length === 0 ? [] : await tx`select id, slug, name, kind, market, language from voting_groups where id in ${tx(groupIds)}`;

    const snapshots = buildSnapshots({ lists, entries, works, groups }, { year, category });
    const result = {};
    for (const [method, payload] of Object.entries(snapshots)) {
      const [snap] = await tx`
        insert into ranking_snapshots (ranking_year, category, formula_version, groups_count, lists_count, payload)
        values (${year}, ${category}, ${method}, ${payload.groups}, ${payload.lists}, ${tx.json(payload)}) returning id`;
      await tx`
        insert into ranking_current (ranking_year, category, formula_version, snapshot_id)
        values (${year}, ${category}, ${method}, ${snap.id})
        on conflict (ranking_year, category, formula_version) do update set snapshot_id = excluded.snapshot_id, updated_at = now()`;
      result[method] = { snapshot_id: Number(snap.id), rows: payload.rows.length, groups: payload.groups };
    }
    return result;
  });
}

/** Все рейтинги, по которым есть хоть один список (для полного пересчёта). */
export async function rankingKeys(sql) {
  return sql`select distinct ranking_year as year, category from lists where status in ('approved', 'withdrawn') order by 1, 2`;
}

// ---------- чтение для публичной части ----------

export async function currentRankings(sql) {
  return sql`
    select c.ranking_year as year, c.category, c.formula_version as method, s.groups_count as groups, s.lists_count as lists,
           jsonb_array_length(s.payload->'rows') as titles, s.created_at as generated_at
      from ranking_current c join ranking_snapshots s on s.id = c.snapshot_id
     order by c.ranking_year desc, c.category, c.formula_version`;
}

export async function currentSnapshot(sql, { year, category, method }) {
  const [row] = await sql`
    select s.id, s.payload from ranking_current c join ranking_snapshots s on s.id = c.snapshot_id
     where c.ranking_year = ${year} and c.category = ${category} and c.formula_version = ${method}`;
  return row ?? null;
}
