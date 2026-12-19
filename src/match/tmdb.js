// Клиент TMDB: поиск и карточка произведения. Токен (API Read Access Token) идёт заголовком,
// в адрес не попадает. Ответы ужимаются до полей, которые нужны проекту.

export class TmdbError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.name = 'TmdbError';
    this.code = code;
  }
}

const BASE = 'https://api.themoviedb.org/3';
const yearOf = (d) => (typeof d === 'string' && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);

/**
 * Первый выход фильма к зрителю где угодно в мире: прокат (в том числе ограниченный), цифровой релиз,
 * диски, телевидение. Фестивальные и прочие премьерные показы не в счёт: тип 1 в TMDB, а также даты
 * других типов с фестивалем в примечании (TMDB нередко записывает фестивальный показ как прокат).
 * @param {object[]|undefined} results ответ /movie/{id}/release_dates (поле results)
 * @returns {{ date: string, country: string|null, type: number }|null}
 */
/**
 * Даты выхода сезонов: { "1": "2023-10-29", ... }. Спецвыпуски (сезон 0) и сезоны без даты не входят.
 * Дата сезона в TMDB — премьера на первой площадке, то есть первый выход к зрителю.
 */
export function seasonAirDates(seasons) {
  const out = {};
  for (const s of Array.isArray(seasons) ? seasons : []) {
    if (!Number.isInteger(s?.season_number) || s.season_number < 1) continue;
    if (typeof s.air_date !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(s.air_date)) continue;
    out[String(s.season_number)] = s.air_date.slice(0, 10);
  }
  return out;
}

export const FESTIVAL_NOTE = /festiv|\bfest\b|filmfest|berlinale|biennale|mostra|\bfilmfestspiele/i;

export function firstPublicRelease(results) {
  let best = null;
  for (const c of Array.isArray(results) ? results : []) {
    for (const r of Array.isArray(c?.release_dates) ? c.release_dates : []) {
      if (!Number.isInteger(r?.type) || r.type < 2 || r.type > 6) continue;
      if (typeof r.release_date !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(r.release_date)) continue;
      if (typeof r.note === 'string' && FESTIVAL_NOTE.test(r.note)) continue;
      const date = r.release_date.slice(0, 10);
      const country = typeof c.iso_3166_1 === 'string' && /^[A-Z]{2}$/.test(c.iso_3166_1) ? c.iso_3166_1 : null;
      if (best === null || date < best.date) best = { date, country, type: r.type };
    }
  }
  return best;
}

export function createTmdb({ token, fetchImpl = fetch, timeoutMs = 10_000 }) {
  async function get(path, params) {
    const u = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined) u.searchParams.set(k, String(v));
    let res;
    try {
      res = await fetchImpl(u, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new TmdbError(err?.name === 'TimeoutError' ? 'timeout' : 'network', 'TMDB недоступен');
    }
    if (res.status === 401) throw new TmdbError('unauthorized', 'TMDB не принял токен');
    if (res.status === 404) throw new TmdbError('not_found', 'в TMDB такого нет');
    if (!res.ok) throw new TmdbError(res.status === 429 || res.status >= 500 ? 'retryable' : 'api_error', `ответ TMDB ${res.status}`);
    try { return await res.json(); } catch { throw new TmdbError('bad_shape', 'ответ TMDB не JSON'); }
  }

  /** @param {'movie'|'tv'} type */
  async function search(type, query, language = 'en-US') {
    const data = await get(`/search/${type}`, { query, language, include_adult: false, page: 1 });
    const rows = Array.isArray(data.results) ? data.results : [];
    return rows.slice(0, 10).map((r) => ({
      tmdb_type: type,
      tmdb_id: r.id,
      title: (type === 'tv' ? r.name : r.title) ?? '',
      original_title: (type === 'tv' ? r.original_name : r.original_title) ?? '',
      year: yearOf(type === 'tv' ? r.first_air_date : r.release_date),
      original_language: r.original_language ?? null,
      popularity: typeof r.popularity === 'number' ? r.popularity : 0,
      poster_path: typeof r.poster_path === 'string' ? r.poster_path : null,
    }));
  }

  /** @param {'movie'|'tv'} type */
  async function details(type, id) {
    const d = await get(`/${type}/${id}`, { language: 'en-US', append_to_response: type === 'movie' ? 'translations,release_dates' : 'translations' });
    const genres = new Set((d.genres ?? []).map((g) => g.id));
    const ru = (d.translations?.translations ?? []).find((t) => t.iso_639_1 === 'ru')?.data;
    const ruTitle = (type === 'tv' ? ru?.name : ru?.title) || null;
    const countries = type === 'tv' && Array.isArray(d.origin_country) && d.origin_country.length > 0
      ? d.origin_country
      : (d.production_countries ?? []).map((c) => c.iso_3166_1);
    return {
      tmdb_type: type,
      tmdb_id: d.id,
      kind: type === 'tv' ? 'series' : 'film',
      title_original: (type === 'tv' ? d.original_name : d.original_title) ?? '',
      title_en: (type === 'tv' ? d.name : d.title) ?? null,
      title_ru: ruTitle,
      year: yearOf(type === 'tv' ? d.first_air_date : d.release_date),
      last_year: type === 'tv' ? yearOf(d.last_air_date) : yearOf(d.release_date),
      in_production: type === 'tv' ? d.in_production === true : false,
      seasons: type === 'tv' && Number.isInteger(d.number_of_seasons) ? d.number_of_seasons : null,
      popularity: typeof d.popularity === 'number' ? d.popularity : 0,
      original_language: d.original_language ?? null,
      countries: countries.filter((c) => typeof c === 'string' && /^[A-Z]{2}$/.test(c)),
      is_anime: genres.has(16) && d.original_language === 'ja',
      is_documentary: genres.has(99),
      poster_path: typeof d.poster_path === 'string' ? d.poster_path : null,
      // У фильмов — первый выход к зрителю, у сериалов — даты выхода сезонов.
      release: type === 'movie' ? firstPublicRelease(d.release_dates?.results) : null,
      release_checked: type === 'movie',
      season_air: type === 'tv' ? seasonAirDates(d.seasons) : null,
    };
  }

  /** Даты выхода сезонов сериала (см. seasonAirDates). */
  async function seasons(id) {
    const d = await get(`/tv/${id}`, { language: 'en-US' });
    return seasonAirDates(d.seasons);
  }

  /** Первый выход фильма к зрителю (см. firstPublicRelease). */
  async function release(id) {
    const d = await get(`/movie/${id}/release_dates`, {});
    return firstPublicRelease(d.results);
  }

  return { search, details, release, seasons };
}
