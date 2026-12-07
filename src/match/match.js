// Сопоставление названия из списка с произведением.
// Автоматически — только однозначный случай: ровно одно произведение с точно таким названием,
// которое выходило в окне рейтинга. Всё остальное — модератору, с кандидатами.

import { foldText } from '../import/checks.js';

export function titleKey(s) {
  return foldText(s).replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const hasCyrillic = (s) => /[Ѐ-ӿ]/.test(s);

/** Выходило ли произведение в окне рейтинга года rankingYear. */
export function inWindow(work, rankingYear) {
  if (!Number.isInteger(rankingYear)) return true;
  if (work.kind === 'series') {
    if (work.year !== null && work.year > rankingYear) return false;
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
  if (list.category !== 'film' && list.category !== 'series') return { status: 'unmatched', reason: 'category', candidates: [] };
  const key = titleKey(entry.raw_title);
  if (key.length === 0) return { status: 'unmatched', reason: 'empty', candidates: [] };

  // Название, уже подтверждённое модератором в этом рейтинге, второй раз не ищется.
  const known = deps.alias ? await deps.alias(list.category, key, list.ranking_year) : null;
  if (known) return { status: 'auto', via: 'alias', work: known, candidates: [] };

  const type = list.category === 'series' ? 'tv' : 'movie';
  const cache = deps.cache ?? new Map();
  const once = (k, fn) => { if (!cache.has(k)) cache.set(k, fn()); return cache.get(k); };

  let found;
  try {
    found = await once(`s:${type}:${key}`, () => deps.tmdb.search(type, entry.raw_title, hasCyrillic(entry.raw_title) ? 'ru-RU' : 'en-US'));
  } catch (err) {
    return { status: 'unmatched', reason: err?.code ?? 'error', candidates: [] };
  }
  if (found.length === 0) return { status: 'unmatched', reason: 'no_results', candidates: [] };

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

  const sure = candidates.filter((c) => c.exact && c.in_window);
  if (sure.length === 1) return { status: 'auto', via: 'tmdb', work: sure[0], candidates };
  return { status: 'ambiguous', reason: sure.length > 1 ? 'several_exact' : exact.length > 0 ? 'out_of_window' : 'no_exact', candidates };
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
