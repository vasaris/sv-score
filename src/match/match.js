// Сопоставление названия из списка с произведением.
// Автоматически — только однозначный случай: ровно одно произведение с точно таким названием,
// которое выходило в окне рейтинга. Всё остальное — модератору, с кандидатами.

import { foldText } from '../import/checks.js';

export function titleKey(s) {
  return foldText(s).replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * Название без хвоста с сезоном: «For All Mankind Season 5», «Slow Horses (S6)», «Fargo, сезон 5».
 * В каталоге сериал записан без сезона, поэтому поиск и сравнение идут по чистому названию.
 */
export function stripSeason(title) {
  const t = String(title).trim();
  const cut = t
    .replace(/[\s:,.–—-]*\(?(?<!\p{L})(?:season|series|сезон)\s*(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\)?\s*$/iu, '')
    .replace(/[\s:,.–—-]*\(?\bS\d{1,2}\)?\s*$/u, '')
    .replace(/[\s:,.–—-]*\(?\d{1,2}(?:-?й)?\s+сезон\)?\s*$/iu, '')
    .replace(/[\s:,.–—-]*\(?\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|final)\s+season\)?\s*$/iu, '')
    .trim();
  return cut.length > 0 ? cut : t;
}

/**
 * Варианты названия на случай опечатки источника: сдвоенная буква («Bennett» → «Bennet»)
 * и одна лишняя буква в длинном слове («Werewulf» → «Werwulf»). Не больше limit вариантов.
 */
export function typoVariants(title, limit = 16) {
  const out = new Set();
  const words = title.split(' ');
  const put = (i, w) => { const v = words.map((x, j) => (j === i ? w : x)).join(' '); if (v !== title) out.add(v); };
  words.forEach((w, i) => { if (w.length >= 5 && /(\p{L})\1/u.test(w)) put(i, w.replace(/(\p{L})\1/u, '$1')); });
  words.forEach((w, i) => {
    if (w.length < 6) return;
    for (let k = 1; k < w.length - 1 && out.size < limit; k += 1) put(i, w.slice(0, k) + w.slice(k + 1));
  });
  return [...out].slice(0, limit);
}

const hasCyrillic = (s) => /[Ѐ-ӿ]/.test(s);

/** Выходило ли произведение в окне рейтинга года rankingYear. */
export function inWindow(work, rankingYear) {
  if (!Number.isInteger(rankingYear)) return true;
  if (work.kind === 'series') {
    // Карточка без даты премьеры — заготовка в каталоге, а не вышедший сериал.
    if (work.year === null || work.year > rankingYear) return false;
    return work.in_production || (work.last_year !== null && work.last_year >= rankingYear - 1);
  }
  // Фильм: фестивальная премьера годом-двумя раньше проката — обычное дело.
  return work.year !== null && work.year <= rankingYear && work.year >= rankingYear - 2;
}

/**
 * @param {{ raw_title: string }} entry
 * @param {{ category: string, ranking_year: number|null }} list
 * @param {{ tmdb: ReturnType<import('./tmdb.js').createTmdb>, alias?: (category: string, key: string, year: number|null) => Promise<object|null>,
 *           cache?: Map<string, Promise<object>> }} deps
 */
export async function matchEntry(entry, list, deps) {
  if (list.category === 'anime') {
    // Список аниме: чаще сериал, иногда фильм. Сначала подтверждённые названия раздела, затем поиск сериала, затем фильма.
    const k = titleKey(stripSeason(entry.raw_title));
    const known = k.length > 0 && deps.alias ? await deps.alias('anime', k, list.ranking_year) : null;
    if (known) return { status: 'auto', via: 'alias', work: known, candidates: [] };
    const asSeries = await matchEntry(entry, { ...list, category: 'series' }, deps);
    if (asSeries.status !== 'unmatched') return asSeries;
    const asFilm = await matchEntry(entry, { ...list, category: 'film' }, deps);
    return asFilm.status !== 'unmatched' ? asFilm : asSeries;
  }
  if (list.category !== 'film' && list.category !== 'series') return { status: 'unmatched', reason: 'category', candidates: [] };
  const title = list.category === 'series' ? stripSeason(entry.raw_title) : String(entry.raw_title);
  const key = titleKey(title);
  if (key.length === 0) return { status: 'unmatched', reason: 'empty', candidates: [] };

  // Название, уже подтверждённое модератором в этом рейтинге, второй раз не ищется.
  const known = deps.alias ? await deps.alias(list.category, key, list.ranking_year) : null;
  if (known) return { status: 'auto', via: 'alias', work: known, candidates: [] };

  const type = list.category === 'series' ? 'tv' : 'movie';
  const cache = deps.cache ?? new Map();
  const once = (k, fn) => { if (!cache.has(k)) cache.set(k, fn()); return cache.get(k); };

  let found;
  try {
    found = await once(`s:${type}:${key}`, () => deps.tmdb.search(type, title, hasCyrillic(title) ? 'ru-RU' : 'en-US'));
  } catch (err) {
    return { status: 'unmatched', reason: err?.code ?? 'error', candidates: [] };
  }
  if (found.length === 0) {
    // Ничего не нашлось: возможно, в источнике опечатка. Совпадение по варианту — только подсказка модератору.
    for (const variant of typoVariants(title)) {
      let alt;
      try { alt = await once(`s:${type}:${titleKey(variant)}`, () => deps.tmdb.search(type, variant, 'en-US')); } catch { break; }
      const hit = alt.filter((c) => titleKey(c.title) === titleKey(variant) || titleKey(c.original_title) === titleKey(variant)).slice(0, 3);
      if (hit.length === 0) continue;
      const cands = [];
      for (const c of hit) { try { cands.push(await once(`d:${type}:${c.tmdb_id}`, () => deps.tmdb.details(type, c.tmdb_id))); } catch { /* пропуск */ } }
      const inWin = cands.map((w) => ({ ...w, exact: false, in_window: inWindow(w, list.ranking_year) })).filter((w) => w.in_window);
      if (inWin.length > 0) {
        const best = inWin.toSorted((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))[0];
        return { status: 'ambiguous', reason: 'typo', suggested: best.tmdb_id, candidates: inWin };
      }
    }
    return { status: 'unmatched', reason: 'no_results', candidates: [] };
  }

  const exact = found.filter((c) => titleKey(c.title) === key || titleKey(c.original_title) === key);
  const pool = (exact.length > 0 ? exact : found).slice(0, 5);

  const detailed = [];
  for (const c of pool) {
    try {
      detailed.push(await once(`d:${type}:${c.tmdb_id}`, () => deps.tmdb.details(type, c.tmdb_id)));
    } catch { /* кандидат без карточки пропускается */ }
  }
  const candidates = detailed.map((w) => ({ ...w, exact: exact.some((c) => c.tmdb_id === w.tmdb_id), in_window: inWindow(w, list.ranking_year) }));
  if (candidates.length === 0) return { status: 'unmatched', reason: 'no_details', candidates: [] };

  let sure = candidates.filter((c) => c.exact && c.in_window);
  // Источник назвал сезон: тёзки, у которых столько сезонов нет, отпадают («Survivor», сезон 50).
  if (sure.length > 1 && Number.isInteger(entry.season_number) && entry.season_number > 1) {
    const enough = sure.filter((c) => c.seasons !== null && c.seasons >= entry.season_number);
    if (enough.length >= 1) sure = enough;
  }
  if (sure.length === 1) return { status: 'auto', via: 'tmdb', work: sure[0], candidates };
  // Подсказка модератору (не решение): среди подходящих — самый популярный.
  const ranked = (sure.length > 0 ? sure : candidates.filter((c) => c.in_window).length > 0 ? candidates.filter((c) => c.in_window) : candidates)
    .toSorted((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
  return { status: 'ambiguous', reason: sure.length > 1 ? 'several_exact' : exact.length > 0 ? 'out_of_window' : 'no_exact',
    suggested: ranked[0]?.tmdb_id ?? null, candidates };
}

/** Сопоставить все позиции черновика. Ошибка TMDB по одной позиции не валит остальные. */
export async function matchDraft(draft, deps, { concurrency = 4 } = {}) {
  const cache = deps.cache ?? new Map();
  const jobs = [];
  for (const list of draft.payload.lists) for (const entry of list.entries) jobs.push({ list, entry });
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const { list, entry } = jobs[next++];
      entry.match = await matchEntry(entry, list, { ...deps, cache });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  const stats = { auto: 0, ambiguous: 0, unmatched: 0 };
  for (const { entry } of jobs) stats[entry.match.status] += 1;
  draft.payload.match = stats;
  return draft;
}
