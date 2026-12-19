import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { buildSnapshots, filmYear, seasonYear } from '../src/ranking/recount.js';
import { createApp } from '../src/http/app.js';

const works = [
  { id: 1, kind: 'series', title_original: 'Industry', title_en: 'Industry', title_ru: 'Индустрия', year: 2020, original_language: 'en', countries: ['GB'], is_anime: false, is_documentary: false, tmdb_type: 'tv', tmdb_id: 7, poster_path: '/i.jpg' },
  { id: 2, kind: 'series', title_original: 'La Casa', title_en: 'The House', title_ru: null, year: 2026, original_language: 'es', countries: ['ES'], is_anime: false, is_documentary: false, tmdb_type: 'tv', tmdb_id: 8, poster_path: null },
  { id: 3, kind: 'series', title_original: 'Handmade', title_en: null, title_ru: null, year: null, original_language: null, countries: [], is_anime: false, is_documentary: false, tmdb_type: null, tmdb_id: null, poster_path: null },
];
const groups = [
  { id: 10, slug: 'tv-guide', name: 'TV Guide', kind: 'outlet', market: 'US', language: 'en' },
  { id: 11, slug: 'tvline', name: 'TVLine', kind: 'outlet', market: 'US', language: 'en' },
];
const lists = [
  { id: 100, group_id: 10, kind: 'editorial', title: 'The 10 Best', canonical_url: 'https://tvguide.example/a', publication_date: null, author: null, rank_type: 'ranked' },
  { id: 101, group_id: 11, kind: 'editorial', title: '28 Best', canonical_url: 'https://tvline.example/b', publication_date: null, author: null, rank_type: 'unranked' },
  { id: 102, group_id: 11, kind: 'personal', title: 'Staff pick', canonical_url: 'https://tvline.example/c', publication_date: null, author: 'A. Critic', rank_type: 'ranked' },
];
const entries = [
  { list_id: 100, entry_type: 'main', rank_from: 1, rank_to: 1, ranked: true, season_number: 4, work_id: 1 },
  { list_id: 100, entry_type: 'main', rank_from: 2, rank_to: 2, ranked: true, season_number: null, work_id: 2 },
  { list_id: 100, entry_type: 'hm', rank_from: null, rank_to: null, ranked: true, season_number: null, work_id: 3 },
  { list_id: 101, entry_type: 'main', rank_from: 1, rank_to: 2, ranked: false, season_number: null, work_id: 1 },
  { list_id: 101, entry_type: 'main', rank_from: 1, rank_to: 2, ranked: false, season_number: null, work_id: 3 },
  { list_id: 102, entry_type: 'main', rank_from: 1, rank_to: 1, ranked: true, season_number: null, work_id: 2 },
];

test('снимок: места, очки, голоса со ссылками, состав источников', () => {
  const snaps = buildSnapshots({ lists, entries, works, groups }, { year: 2026, category: 'series', now: new Date('2026-12-07T20:00:00Z') });
  assert.deepEqual(Object.keys(snaps).sort(), ['dftv-2026', 'mentions-v1', 'streamingverse-v1.0']);
  const s = snaps['streamingverse-v1.0'];
  assert.deepEqual([s.year, s.category, s.groups, s.lists, s.publications, s.maturity, s.generated_at], [2026, 'series', 2, 2, 3, 'forming', '2026-12-07T20:00:00.000Z']);
  // Industry: 10 (первое место) + 8,5 (половина бюджета списка из двух без мест) = 18,5
  const [first, second, third] = s.rows;
  assert.deepEqual([first.work.title, first.place, first.score, first.groups, first.first_places, first.avg_rank, first.ranked_lists], ['Industry', 1, 18.5, 2, 1, 1, 1]);
  assert.equal(first.work.title_ru, 'Индустрия');
  assert.deepEqual(first.votes.map((v) => [v.source, v.rank, v.of, v.points, v.season, v.url]), [
    ['TV Guide', 1, 2, 10, 4, 'https://tvguide.example/a'], ['TVLine', null, 2, 8.5, null, 'https://tvline.example/b']]);
  // Личный список сотрудника TVLine в зачёт не идёт: у издания есть редакционный.
  assert.deepEqual([second.work.title, second.score, second.groups], ['Handmade', 8.5, 1]);
  assert.equal(second.hm_groups, 1);
  assert.equal(second.work.tmdb, null);
  assert.deepEqual([third.work.title, third.score, third.work.language], ['The House', 7, 'es']);
  const tvline = s.sources.find((x) => x.slug === 'tvline');
  assert.deepEqual(tvline.lists.map((l) => [l.id, l.counted, l.size]), [[101, true, 2], [102, false, 1]]);
});

test('фильм прошлого года: место в списке сохраняет, очков не получает, соседи не сдвигаются; в сериалах правило не действует', () => {
  const fw = [
    { id: 1, kind: 'film', title_original: 'New One', title_en: 'New One', year: 2026, countries: [], tmdb_type: 'movie', tmdb_id: 1 },
    { id: 2, kind: 'film', title_original: 'Old One', title_en: 'Old One', year: 2025, countries: [], tmdb_type: 'movie', tmdb_id: 2 },
    { id: 3, kind: 'film', title_original: 'Third', title_en: 'Third', year: 2026, countries: [], tmdb_type: 'movie', tmdb_id: 3 },
    { id: 4, kind: 'film', title_original: 'Old Mention', title_en: 'Old Mention', year: 2024, countries: [], tmdb_type: 'movie', tmdb_id: 4 },
  ];
  const fl = [{ id: 200, group_id: 10, kind: 'editorial', title: 'Top 3', canonical_url: 'https://x.example/f', publication_date: null, author: null, rank_type: 'ranked' }];
  const fe = [
    { list_id: 200, entry_type: 'main', rank_from: 1, rank_to: 1, ranked: true, season_number: null, work_id: 1 },
    { list_id: 200, entry_type: 'main', rank_from: 2, rank_to: 2, ranked: true, season_number: null, work_id: 2 },
    { list_id: 200, entry_type: 'main', rank_from: 3, rank_to: 3, ranked: true, season_number: null, work_id: 3 },
    { list_id: 200, entry_type: 'hm', rank_from: null, rank_to: null, ranked: true, season_number: null, work_id: 4 },
  ];
  const film = buildSnapshots({ lists: fl, entries: fe, works: fw, groups }, { year: 2026, category: 'film' })['streamingverse-v1.0'];
  assert.deepEqual(film.rows.map((r) => [r.work.title, r.score]), [['New One', 10], ['Third', 5]]);
  const src = film.sources[0].lists[0];
  assert.deepEqual([src.size, src.excluded, src.mentions], [3, 1, 0]);
  const series = buildSnapshots({ lists: fl, entries: fe, works: fw, groups }, { year: 2026, category: 'series' })['streamingverse-v1.0'];
  assert.deepEqual(series.rows.map((r) => r.work.title), ['New One', 'Old One', 'Third', 'Old Mention']);
});

test('год фильма — выход к зрителю: фестивальная премьера прошлого года не мешает, ручная правка сильнее TMDB', () => {
  const at = new Date('2026-12-19T09:00:00Z');
  assert.equal(filmYear({ year: 2025 }), 2025, 'пока не проверяли — год карточки TMDB');
  assert.equal(filmYear({ year: 2025, release_checked_at: at, release_date: '2026-03-13' }), 2026);
  assert.equal(filmYear({ year: 2025, release_checked_at: at, release_date: new Date('2026-01-01T00:00:00Z') }), 2026);
  assert.equal(filmYear({ year: 2025, release_checked_at: at, release_date: null }), null, 'выхода к зрителю нет — фильм в зачёте');
  assert.equal(filmYear({ year: 2026, release_checked_at: at, release_date: '2026-05-01', release_year_manual: 2025 }), 2025);
  assert.equal(filmYear(undefined), null);

  const fw = [
    { id: 1, kind: 'film', title_original: 'Wasteman', title_en: 'Wasteman', year: 2025, release_checked_at: at, release_date: '2026-03-13', countries: [], tmdb_type: 'movie', tmdb_id: 1 },
    { id: 2, kind: 'film', title_original: 'Hamnet', title_en: 'Hamnet', year: 2025, release_checked_at: at, release_date: '2025-11-26', countries: [], tmdb_type: 'movie', tmdb_id: 2 },
    { id: 3, kind: 'film', title_original: 'Fixed', title_en: 'Fixed', year: 2026, release_checked_at: at, release_date: '2026-02-01', release_year_manual: 2025, countries: [], tmdb_type: 'movie', tmdb_id: 3 },
  ];
  const fl = [{ id: 300, group_id: 10, kind: 'editorial', title: 'Top', canonical_url: 'https://x.example/t', publication_date: null, author: null, rank_type: 'ranked' }];
  const fe = [1, 2, 3].map((id) => ({ list_id: 300, entry_type: 'main', rank_from: id, rank_to: id, ranked: true, season_number: null, work_id: id }));
  const s = buildSnapshots({ lists: fl, entries: fe, works: fw, groups }, { year: 2026, category: 'film' })['streamingverse-v1.0'];
  assert.deepEqual(s.rows.map((r) => [r.work.title, r.score, r.work.year]), [['Wasteman', 10, 2026]]);
  assert.equal(s.sources[0].lists[0].excluded, 2);
});

test('сезон прошлого года вне зачёта; без номера сезона — сезон года рейтинга или последний до него', () => {
  const at = new Date('2026-12-19T09:00:00Z');
  const tehran = { season_checked_at: at, season_air: { 1: '2020-06-22', 2: '2022-05-06', 3: '2024-12-09' }, season_year_manual: {} };
  assert.equal(seasonYear(tehran, 3, 2026), 2024);
  assert.equal(seasonYear(tehran, null, 2026), 2024);
  assert.equal(seasonYear(tehran, 7, 2026), null, 'сезона нет в TMDB — в зачёте');
  assert.equal(seasonYear({ ...tehran, season_air: { ...tehran.season_air, 4: '2027-03-01' } }, null, 2026), 2024, 'будущий сезон не в счёт');
  assert.equal(seasonYear({ ...tehran, season_year_manual: { 3: 2026 } }, 3, 2026), 2026);
  assert.equal(seasonYear({ season_air: { 1: '2020-01-01' } }, 1, 2026), null, 'не проверяли — в зачёте');

  const sw = [
    { id: 1, kind: 'series', title_original: 'Tehran', title_en: 'Tehran', year: 2020, countries: [], tmdb_type: 'tv', tmdb_id: 1, ...tehran },
    { id: 2, kind: 'series', title_original: 'Fauda', title_en: 'Fauda', year: 2015, countries: [], tmdb_type: 'tv', tmdb_id: 2, season_checked_at: at, season_air: { 4: '2022-01-20', 5: '2026-05-18' }, season_year_manual: {} },
    { id: 3, kind: 'series', title_original: 'Old Mini', title_en: 'Old Mini', year: 2023, countries: [], tmdb_type: 'tv', tmdb_id: 3, season_checked_at: at, season_air: { 1: '2023-10-29' }, season_year_manual: {} },
  ];
  const sl = [{ id: 400, group_id: 10, kind: 'editorial', title: 'Top', canonical_url: 'https://x.example/s', publication_date: null, author: null, rank_type: 'ranked' }];
  const se = [
    { list_id: 400, entry_type: 'main', rank_from: 1, rank_to: 1, ranked: true, season_number: 3, work_id: 1 },
    { list_id: 400, entry_type: 'main', rank_from: 2, rank_to: 2, ranked: true, season_number: 5, work_id: 2 },
    { list_id: 400, entry_type: 'hm', rank_from: null, rank_to: null, ranked: true, season_number: null, work_id: 3 },
  ];
  const s = buildSnapshots({ lists: sl, entries: se, works: sw, groups }, { year: 2026, category: 'series' })['streamingverse-v1.0'];
  assert.deepEqual(s.rows.map((r) => [r.work.title, r.score]), [['Fauda', 7]]);
  assert.deepEqual([s.sources[0].lists[0].excluded, s.sources[0].lists[0].mentions], [1, 0]);
});

test('снимок: каждая сумма восстанавливается из голосов; методики считаются на одной выборке', () => {
  const snaps = buildSnapshots({ lists, entries, works, groups }, { year: 2026, category: 'series' });
  for (const s of Object.values(snaps)) {
    assert.equal(s.groups, 2);
    for (const r of s.rows) assert.ok(Math.abs(r.votes.reduce((a, v) => a + v.points, 0) - r.score) < 1e-3, `${s.method} ${r.work.title}`);
  }
  assert.deepEqual(snaps['mentions-v1'].rows.map((r) => [r.place, r.work.title, r.score]), [[1, 'Industry', 2], [2, 'Handmade', 1], [2, 'The House', 1]]);
});

test('пустой зачёт даёт пустой, но корректный снимок', () => {
  const s = buildSnapshots({ lists: [], entries: [], works: [], groups: [] }, { year: 2026, category: 'film' })['streamingverse-v1.0'];
  assert.deepEqual([s.rows.length, s.groups, s.lists, s.maturity, s.sources.length], [0, 0, 0, 'forming', 0]);
});

test('публичные данные: список рейтингов, снимок, ETag, 404, сбой базы', async () => {
  let broken = false;
  const rankings = {
    list: async () => { if (broken) throw new Error('db down postgres://u:secret@h'); return [{ year: 2026, category: 'series', method: 'streamingverse-v1.0', groups: 2 }]; },
    get: async ({ year, category, method }) => (year === 2026 && category === 'series' && method === 'streamingverse-v1.0' ? { id: 42, payload: { method, rows: [{ place: 1 }] } } : null),
  };
  const server = createServer(createApp({ health: async () => ({ ok: true }), rankings }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const list = await fetch(`${base}/api/rankings`);
    assert.equal(list.status, 200);
    assert.equal((await list.json()).rankings[0].groups, 2);
    const snap = await fetch(`${base}/api/rankings/2026/series`);
    assert.deepEqual([snap.status, snap.headers.get('etag'), snap.headers.get('cache-control')], [200, '"s42"', 'public, max-age=60']);
    assert.equal((await snap.json()).rows[0].place, 1);
    assert.equal((await fetch(`${base}/api/rankings/2026/series`, { headers: { 'if-none-match': '"s42"' } })).status, 304);
    for (const p of ['/api/rankings/2026/film', '/api/rankings/2026/series?method=nope', '/api/rankings/2026/series?method=../x', '/api/rankings/26/series', '/api/rankings/2026/game', '/api/rankings/x']) {
      assert.equal((await fetch(base + p)).status, 404, p);
    }
    assert.equal((await fetch(`${base}/api/rankings`, { method: 'POST' })).status, 405);
    broken = true;
    const down = await fetch(`${base}/api/rankings`);
    assert.equal(down.status, 503);
    assert.doesNotMatch(await down.text(), /secret|postgres/);
  } finally { await new Promise((r) => server.close(r)); }
});
