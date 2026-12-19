import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTmdb, TmdbError, firstPublicRelease, seasonAirDates } from '../src/match/tmdb.js';
import { matchEntry, matchDraft, titleKey, inWindow, stripSeason, typoVariants } from '../src/match/match.js';
import { loadConfig, ConfigError } from '../src/config.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('клиент TMDB: токен в заголовке, не в адресе; поля ужаты', async () => {
  const calls = [];
  const tmdb = createTmdb({ token: 'tok-secret', fetchImpl: async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('/search/tv')) {
      return json({ results: [{ id: 7, name: 'Industry', original_name: 'Industry', first_air_date: '2020-11-09', original_language: 'en', popularity: 80.5, poster_path: '/p.jpg', overview: 'long text' }] });
    }
    return json({ id: 7, name: 'Industry', original_name: 'Industry', first_air_date: '2020-11-09', last_air_date: '2026-03-01', in_production: true,
      original_language: 'en', origin_country: ['GB', 'US'], genres: [{ id: 18, name: 'Drama' }], poster_path: '/p.jpg',
      translations: { translations: [{ iso_639_1: 'ru', data: { name: 'Индустрия' } }, { iso_639_1: 'de', data: { name: 'Industry' } }] } });
  } });
  const [c] = await tmdb.search('tv', 'Industry');
  assert.deepEqual(c, { tmdb_type: 'tv', tmdb_id: 7, title: 'Industry', original_title: 'Industry', year: 2020, original_language: 'en', popularity: 80.5, poster_path: '/p.jpg' });
  const d = await tmdb.details('tv', 7);
  assert.equal(d.kind, 'series');
  assert.equal(d.title_ru, 'Индустрия');
  assert.deepEqual(d.countries, ['GB', 'US']);
  assert.equal(d.last_year, 2026);
  assert.equal(d.is_anime, false);
  for (const call of calls) {
    assert.doesNotMatch(call.url, /tok-secret/);
    assert.equal(call.init.headers.Authorization, 'Bearer tok-secret');
  }
  assert.match(calls[0].url, /query=Industry/);
});

test('клиент TMDB: фильм, аниме, документальное, ошибки', async () => {
  const mk = (handler) => createTmdb({ token: 't', fetchImpl: handler });
  const film = await mk(async () => json({ id: 3, title: 'Flies', original_title: 'Moscas', release_date: '2026-02-14', original_language: 'es',
    production_countries: [{ iso_3166_1: 'MX' }, { iso_3166_1: 'xx' }], genres: [{ id: 99 }], poster_path: null })).details('movie', 3);
  assert.deepEqual([film.kind, film.title_original, film.title_en, film.year, film.is_documentary, film.title_ru], ['film', 'Moscas', 'Flies', 2026, true, null]);
  assert.deepEqual(film.countries, ['MX']);
  const anime = await mk(async () => json({ id: 4, name: 'X', original_name: 'X', original_language: 'ja', genres: [{ id: 16 }] })).details('tv', 4);
  assert.equal(anime.is_anime, true);
  const code = async (p) => { try { await p; } catch (e) { assert.ok(e instanceof TmdbError); return e.code; } return null; };
  assert.equal(await code(mk(async () => json({}, 401)).search('tv', 'x')), 'unauthorized');
  assert.equal(await code(mk(async () => json({}, 429)).search('tv', 'x')), 'retryable');
  assert.equal(await code(mk(async () => json({}, 404)).details('tv', 1)), 'not_found');
  assert.equal(await code(mk(async () => { throw new TypeError('fetch failed'); }).search('tv', 'x')), 'network');
  assert.deepEqual(await mk(async () => json({ results: null })).search('movie', 'x'), []);
});

test('выход к зрителю: фестивальная премьера не в счёт, берётся самый ранний выход в любой стране', async () => {
  const rd = [
    { iso_3166_1: 'CA', release_dates: [{ type: 1, release_date: '2025-09-07T00:00:00.000Z' }] },
    { iso_3166_1: 'GB', release_dates: [{ type: 3, release_date: '2026-03-13T00:00:00.000Z' }, { type: 4, release_date: '2026-06-01T00:00:00.000Z' }] },
    { iso_3166_1: 'US', release_dates: [{ type: 2, release_date: '2026-02-20T00:00:00.000Z' }, { type: 9, release_date: '2020-01-01' }, { type: 3, release_date: 'soon' }] },
  ];
  assert.deepEqual(firstPublicRelease(rd), { date: '2026-02-20', country: 'US', type: 2 });
  assert.equal(firstPublicRelease([{ iso_3166_1: 'IT', release_dates: [{ type: 1, release_date: '2025-08-27' }] }]), null);
  assert.equal(firstPublicRelease(undefined), null);
  // Фестивальный показ, записанный в TMDB как прокат, тоже не в счёт; окно в онлайн-магазине — в счёт.
  assert.deepEqual(firstPublicRelease([
    { iso_3166_1: 'GB', release_dates: [{ type: 2, release_date: '2025-11-08', note: 'Belfast Film Festival' }, { type: 3, release_date: '2026-01-01', note: '' }] },
    { iso_3166_1: 'DE', release_dates: [{ type: 3, release_date: '2025-02-20', note: 'Berlinale' }] },
  ]), { date: '2026-01-01', country: 'GB', type: 3 });
  assert.equal(firstPublicRelease([{ iso_3166_1: 'AU', release_dates: [{ type: 4, release_date: '2025-12-10', note: 'Letterboxd Video Store' }] }]).date, '2025-12-10');
  assert.deepEqual(seasonAirDates([{ season_number: 0, air_date: '2019-01-01' }, { season_number: 1, air_date: '2024-12-09' }, { season_number: 2, air_date: null }]), { 1: '2024-12-09' });
  const tmdb = createTmdb({ token: 't', fetchImpl: async (url) => {
    if (String(url).includes('/release_dates')) return json({ id: 5, results: rd });
    assert.match(String(url), /append_to_response=translations%2Crelease_dates/);
    return json({ id: 5, title: 'Wasteman', original_title: 'Wasteman', release_date: '2025-09-07', genres: [], release_dates: { results: rd } });
  } });
  const d = await tmdb.details('movie', 5);
  assert.deepEqual([d.year, d.release, d.release_checked], [2025, { date: '2026-02-20', country: 'US', type: 2 }, true]);
  assert.deepEqual(await tmdb.release(5), { date: '2026-02-20', country: 'US', type: 2 });
});

test('ключ названия и окно рейтинга', () => {
  assert.equal(titleKey('Margo’s Got Money Troubles'), titleKey("margo's got  money troubles"));
  assert.equal(titleKey('Salt & Iron'), titleKey('Salt and Iron'));
  assert.equal(titleKey('BEEF'), titleKey('Beef'));
  assert.equal(titleKey('Дюна: Часть третья'), 'дюна часть третья');
  const s = (o) => ({ kind: 'series', year: 2020, last_year: 2026, in_production: false, ...o });
  assert.equal(inWindow(s({}), 2026), true);
  assert.equal(inWindow(s({ last_year: 2025 }), 2026), true);
  assert.equal(inWindow(s({ last_year: 2010 }), 2026), false);
  assert.equal(inWindow(s({ last_year: 2010, in_production: true }), 2026), true);
  assert.equal(inWindow(s({ year: 2027, last_year: 2027 }), 2026), false);
  assert.equal(inWindow(s({ year: null, last_year: null, in_production: true }), 2026), false);
  const f = (year) => ({ kind: 'film', year });
  assert.deepEqual([2023, 2024, 2025, 2026, 2027, null].map((y) => inWindow(f(y), 2026)), [false, true, true, true, false, false]);
});

// Мини-каталог: старый и новый «Scrubs», два «Carrie», однозначный «Widow's Bay», переименованный «Lestat».
const CATALOG = {
  tv: [
    { id: 1, name: "Widow's Bay", first: 2026, last: 2026 },
    { id: 2, name: 'Scrubs', first: 2001, last: 2010 },
    { id: 3, name: 'Scrubs', first: 2026, last: 2026 },
    { id: 4, name: 'Carrie', first: 2026, last: 2026 },
    { id: 5, name: 'The Carrie Diaries', first: 2013, last: 2014 },
    { id: 6, name: 'Interview with the Vampire', first: 2022, last: 2026, aka: 'the vampire lestat' },
    { id: 7, name: 'War', first: 2026, last: 2026 },
    { id: 8, name: 'War', first: 2025, last: 2026 },
    { id: 9, name: 'Индустрия', original: 'Industry', first: 2020, last: 2026 },
    { id: 20, name: 'Survivor', first: 2000, last: 2026, seasons: 50, pop: 90 },
    { id: 21, name: 'Survivor', first: 2021, last: 2026, seasons: 5, pop: 10 },
    { id: 22, name: 'The Traitors', first: 2023, last: 2026, seasons: 4, pop: 40 },
    { id: 23, name: 'The Traitors', first: 2022, last: 2026, seasons: 4, pop: 70 },
    { id: 24, name: 'Lanterns', first: 2026, last: 2026 },
    { id: 25, name: 'Lanterns', first: null, last: null },
  ],
  movie: [
    { id: 11, name: 'Hope', first: 2026 }, { id: 12, name: 'Hope', first: 2013 }, { id: 13, name: 'Hope', first: 2019 },
  ],
};
function fakeTmdb(log = []) {
  return {
    async search(type, query, language) {
      log.push(`search ${type} ${query} ${language}`);
      const q = titleKey(query);
      return CATALOG[type].filter((r) => titleKey(r.name).includes(q) || q.includes(titleKey(r.name)) || r.aka === q || titleKey(r.original ?? '') === q)
        .map((r) => ({ tmdb_type: type, tmdb_id: r.id, title: r.name, original_title: r.original ?? r.name, year: r.first, original_language: 'en', popularity: 1, poster_path: null }));
    },
    async details(type, id) {
      log.push(`details ${type} ${id}`);
      const r = CATALOG[type].find((x) => x.id === id);
      return { tmdb_type: type, tmdb_id: id, kind: type === 'tv' ? 'series' : 'film', title_original: r.original ?? r.name, title_en: r.name, title_ru: null,
        year: r.first, last_year: r.last ?? r.first, in_production: false, seasons: r.seasons ?? 1, popularity: r.pop ?? 1, original_language: 'en', countries: ['US'], is_anime: false, is_documentary: false, poster_path: null };
    },
  };
}
const series = { category: 'series', ranking_year: 2026 };
const films = { category: 'film', ranking_year: 2026 };

test('однозначное название сопоставляется само', async () => {
  const m = await matchEntry({ raw_title: "Widow’s Bay" }, series, { tmdb: fakeTmdb() });
  assert.equal(m.status, 'auto');
  assert.equal(m.work.tmdb_id, 1);
});

test('старый тёзка вне окна не мешает; новый выбирается сам', async () => {
  const m = await matchEntry({ raw_title: 'Scrubs' }, series, { tmdb: fakeTmdb() });
  assert.equal(m.status, 'auto');
  assert.equal(m.work.tmdb_id, 3);
  const film = await matchEntry({ raw_title: 'Hope' }, films, { tmdb: fakeTmdb() });
  assert.equal(film.status, 'auto');
  assert.equal(film.work.tmdb_id, 11);
});

test('два точных тёзки в окне — модератору, с кандидатами', async () => {
  const m = await matchEntry({ raw_title: 'War' }, series, { tmdb: fakeTmdb() });
  assert.equal(m.status, 'ambiguous');
  assert.equal(m.reason, 'several_exact');
  assert.deepEqual(m.candidates.map((c) => c.tmdb_id), [7, 8]);
});

test('названный сезон отсекает тёзок, у которых столько сезонов нет', async () => {
  const m = await matchEntry({ raw_title: 'Survivor', season_number: 50 }, series, { tmdb: fakeTmdb() });
  assert.deepEqual([m.status, m.work.tmdb_id], ['auto', 20]);
  // Без сезона — модератору, с подсказкой самого популярного.
  const noSeason = await matchEntry({ raw_title: 'Survivor', season_number: null }, series, { tmdb: fakeTmdb() });
  assert.deepEqual([noSeason.status, noSeason.suggested], ['ambiguous', 20]);
  // Сезон подходит обоим — остаётся неоднозначным, подсказка есть, решения нет.
  const traitors = await matchEntry({ raw_title: 'The Traitors', season_number: 4 }, series, { tmdb: fakeTmdb() });
  assert.deepEqual([traitors.status, traitors.suggested], ['ambiguous', 23]);
});

test('заготовка без даты премьеры не считается вышедшей', async () => {
  const m = await matchEntry({ raw_title: 'Lanterns' }, series, { tmdb: fakeTmdb() });
  assert.deepEqual([m.status, m.work.tmdb_id], ['auto', 24]);
});

test('похожее, но не точное название само не подставляется', async () => {
  const carrie = await matchEntry({ raw_title: 'Carrie' }, series, { tmdb: fakeTmdb() });
  assert.equal(carrie.work.tmdb_id, 4); // точное совпадение есть — «The Carrie Diaries» в кандидаты не идёт
  const lestat = await matchEntry({ raw_title: 'The Vampire Lestat' }, series, { tmdb: fakeTmdb() });
  assert.equal(lestat.status, 'ambiguous');
  assert.equal(lestat.reason, 'no_exact');
  assert.equal(lestat.candidates[0].tmdb_id, 6);
});

test('русское название ищется по-русски и сверяется с локализованным', async () => {
  const log = [];
  const m = await matchEntry({ raw_title: 'Индустрия' }, series, { tmdb: fakeTmdb(log) });
  assert.equal(m.status, 'auto');
  assert.match(log[0], /ru-RU$/);
});

test('нет результатов, чужая категория, сбой TMDB — не найдено, без исключения', async () => {
  assert.equal((await matchEntry({ raw_title: 'Zzzz Nothing' }, series, { tmdb: fakeTmdb() })).reason, 'no_results');
  assert.equal((await matchEntry({ raw_title: 'Elden Ring' }, { category: 'game', ranking_year: 2026 }, { tmdb: fakeTmdb() })).reason, 'category');
  const broken = { search: async () => { throw new TmdbError('retryable'); }, details: async () => ({}) };
  assert.deepEqual(await matchEntry({ raw_title: 'X' }, series, { tmdb: broken }), { status: 'unmatched', reason: 'retryable', candidates: [] });
});

test('подтверждённое название берётся из памяти без запроса к TMDB', async () => {
  const log = [];
  const alias = async (category, key, year) => (category === 'series' && key === 'war' && year === 2026 ? { tmdb_id: 8, title_en: 'War' } : null);
  const m = await matchEntry({ raw_title: 'WAR' }, series, { tmdb: fakeTmdb(log), alias });
  assert.deepEqual([m.status, m.via, m.work.tmdb_id], ['auto', 'alias', 8]);
  assert.equal(log.length, 0);
});

test('matchDraft: одна позиция в нескольких списках — один поиск; сводка по статусам', async () => {
  const log = [];
  const mkList = (titles) => ({ category: 'series', ranking_year: 2026, entries: titles.map((raw_title) => ({ raw_title })) });
  const draft = { payload: { lists: [mkList(["Widow's Bay", 'War', 'Scrubs']), mkList(["Widow's Bay", 'Nope Nothing'])] } };
  await matchDraft(draft, { tmdb: fakeTmdb(log) });
  assert.deepEqual(draft.payload.match, { auto: 3, ambiguous: 1, unmatched: 1 });
  assert.equal(log.filter((l) => l.startsWith("search tv Widow's Bay")).length, 1);
  assert.equal(draft.payload.lists[1].entries[0].match.work.tmdb_id, 1);
});

test('конфиг: токен TMDB необязателен, короткий API Key отклоняется с подсказкой', () => {
  const base = { DATABASE_URL: 'postgres://u:p@h/db' };
  assert.equal(loadConfig(base).tmdbToken, null);
  const token = `eyJ${'a'.repeat(120)}.${'b'.repeat(80)}`;
  assert.equal(loadConfig({ ...base, TMDB_TOKEN: token }).tmdbToken, token);
  try { loadConfig({ ...base, TMDB_TOKEN: '0123456789abcdef0123456789abcdef' }); assert.fail(); }
  catch (e) { assert.ok(e instanceof ConfigError); assert.match(e.message, /Read Access Token/); assert.doesNotMatch(e.message, /0123456789abcdef/); }
});

test('сезон в названии: поиск идёт по чистому названию сериала', async () => {
  for (const [raw, clean] of [['For All Mankind Season 5', 'For All Mankind'], ['The Lowdown Season 2', 'The Lowdown'], ['Slow Horses (Season 6)', 'Slow Horses'],
    ['Industry: Season 4', 'Industry'], ['Hacks S5', 'Hacks'], ['Hacks Season Five', 'Hacks'], ['The Comeback Season Three', 'The Comeback'], ['Season One', 'Season One'], ['Фарго, 5 сезон', 'Фарго'], ['Фарго. Сезон 5', 'Фарго'], ['The Bear — Final Season', 'The Bear'],
    ['Season 2', 'Season 2'], ['Open Season', 'Open Season'], ['Station Eleven', 'Station Eleven'], ['Babylon 5', 'Babylon 5']]) assert.equal(stripSeason(raw), clean, raw);
  const queries = [];
  const tmdb = {
    search: async (type, q) => { queries.push(q); return q === 'For All Mankind' ? [{ tmdb_type: 'tv', tmdb_id: 87917, title: 'For All Mankind', original_title: 'For All Mankind', year: 2019 }] : []; },
    details: async () => ({ kind: 'series', tmdb_id: 87917, title: 'For All Mankind', year: 2019, last_year: 2026, in_production: true, seasons: 5, popularity: 50 }),
  };
  const m = await matchEntry({ raw_title: 'For All Mankind Season 5', season_number: 5 }, { category: 'series', ranking_year: 2026 }, { tmdb });
  assert.deepEqual([m.status, m.work.tmdb_id, queries], ['auto', 87917, ['For All Mankind']]);
  // у фильма слово «Season» — часть названия
  const film = [];
  await matchEntry({ raw_title: 'Open Season 2' }, { category: 'film', ranking_year: 2026 }, { tmdb: { search: async (t, q) => { film.push(q); return []; }, details: async () => ({}) } });
  assert.equal(film[0], 'Open Season 2');
});

test('опечатка источника: сдвоенная или лишняя буква даёт подсказку, а не автозачёт', async () => {
  assert.ok(typoVariants('The Other Bennett Sister').includes('The Other Bennet Sister'));
  assert.ok(typoVariants('Werewulf').includes('Werwulf'));
  assert.ok(typoVariants('Werewulf').length <= 16);
  assert.deepEqual(typoVariants('Beef'), []);
  const tmdb = {
    search: async (type, q) => (q === 'Werwulf' ? [{ tmdb_type: 'movie', tmdb_id: 1421903, title: 'Werwulf', original_title: 'Werwulf', year: 2026 }] : []),
    details: async () => ({ kind: 'film', tmdb_type: 'movie', tmdb_id: 1421903, title: 'Werwulf', year: 2026, popularity: 3 }),
  };
  const m = await matchEntry({ raw_title: 'Werewulf' }, { category: 'film', ranking_year: 2026 }, { tmdb });
  assert.deepEqual([m.status, m.reason, m.suggested], ['ambiguous', 'typo', 1421903]);
  const none = await matchEntry({ raw_title: 'Qwertyuiop' }, { category: 'film', ranking_year: 2026 }, { tmdb });
  assert.deepEqual([none.status, none.reason], ['unmatched', 'no_results']);
});
