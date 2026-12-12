import { test } from 'node:test';
import assert from 'node:assert/strict';
import { METHODS, rangePoints, listBudget } from '../src/scoring/methods.js';
import { aggregate, maturity, countedLists } from '../src/scoring/aggregate.js';

const SV = METHODS['streamingverse-v1.0'];
const DFTV = METHODS['dftv-2026'];
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

const ranked = (id, groupId, workIds, kind = 'editorial') => ({
  id, groupId, kind,
  entries: workIds.map((workId, i) => ({ workId, type: 'main', rankFrom: i + 1, rankTo: i + 1 })),
});
const unranked = (id, groupId, workIds, kind = 'editorial') => ({
  id, groupId, kind,
  entries: workIds.map((workId) => ({ workId, type: 'main', rankFrom: 1, rankTo: workIds.length, ranked: false })),
});
const seq = (n, p = 'w') => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);

test('первое место стоит одинаково в топ-10 и топ-100', () => {
  near(rangePoints(SV, 1, 1, 10), 10);
  near(rangePoints(SV, 1, 1, 100), 10);
});

test('бюджет списка: 37,25 / 44,75 / 44,75', () => {
  near(listBudget(SV, 5), 29);
  near(listBudget(SV, 10), 37.25);
  near(listBudget(SV, 25), 44.75);
  near(listBudget(SV, 100), 44.75);
});

test('места 11–25 дают 0,5; ниже 25-го — ноль', () => {
  near(rangePoints(SV, 11, 11, 100), 0.5);
  near(rangePoints(SV, 25, 25, 100), 0.5);
  near(rangePoints(SV, 26, 26, 100), 0);
});

test('список без мест сохраняет бюджет ранжированного той же длины', () => {
  for (const n of [5, 10, 25, 50, 100]) {
    const r = aggregate([unranked('l', 'g', seq(n))]);
    near(r.rows.reduce((s, x) => s + x.score, 0), listBudget(SV, n));
  }
  near(aggregate([unranked('l', 'g', seq(10))]).rows[0].score, 3.725);
  near(aggregate([unranked('l', 'g', seq(100))]).rows[0].score, 0.4475);
});

test('ничья не увеличивает сумму очков: два вторых места — по 6', () => {
  const list = {
    id: 'l', groupId: 'g', kind: 'editorial',
    entries: [
      { workId: 'a', type: 'main', rankFrom: 1, rankTo: 1 },
      { workId: 'b', type: 'main', rankFrom: 2, rankTo: 3 },
      { workId: 'c', type: 'main', rankFrom: 2, rankTo: 3 },
      { workId: 'd', type: 'main', rankFrom: 4, rankTo: 4 },
    ],
  };
  const r = aggregate([list]);
  const by = Object.fromEntries(r.rows.map((x) => [x.workId, x.score]));
  near(by.b, 6); near(by.c, 6); near(by.d, 4);
  near(r.rows.reduce((s, x) => s + x.score, 0), listBudget(SV, 4));
});

test('редакционный список и личные топы того же издания не считаются дважды', () => {
  const lists = [
    ranked('ed', 'outlet', ['a', 'b']),
    ranked('p1', 'outlet', ['b', 'a'], 'personal'),
    ranked('p2', 'outlet', ['b', 'a'], 'personal'),
  ];
  const r = aggregate(lists);
  assert.equal(r.groups, 1);
  assert.equal(r.lists, 1);
  assert.equal(r.publications, 3);
  near(r.rows.find((x) => x.workId === 'a').score, 10);
  near(r.rows.find((x) => x.workId === 'b').score, 7);
});

test('только личные списки: усреднение до одного голоса, отсутствие — ноль', () => {
  const lists = [
    ranked('p1', 'outlet', ['a', 'b'], 'personal'),
    ranked('p2', 'outlet', ['a', 'c'], 'personal'),
  ];
  const r = aggregate(lists);
  const by = Object.fromEntries(r.rows.map((x) => [x.workId, x]));
  near(by.a.score, 10);
  near(by.b.score, 3.5); // (7 + 0) / 2
  near(by.a.firstPlaces, 1);
  assert.equal(by.a.groups, 1);
  assert.equal(by.a.lists, 2);
});

test('honorable mention: вне очков основной методики, отдельным счётчиком', () => {
  const list = ranked('l', 'g', ['a']);
  list.entries.push({ workId: 'h', type: 'hm' });
  const r = aggregate([list]);
  const h = r.rows.find((x) => x.workId === 'h');
  near(h.score, 0);
  assert.equal(h.groups, 0);
  assert.equal(h.hmGroups, 1);
  near(aggregate([list], { method: 'dftv-2026' }).rows.find((x) => x.workId === 'h').score, 0.5);
});

test('два сезона одного сериала в одном списке — в зачёт лучший', () => {
  const r = aggregate([ranked('l', 'g', ['show', 'x', 'show'])]);
  const s = r.rows.find((x) => x.workId === 'show');
  near(s.score, 10);
  assert.equal(s.lists, 1);
});

test('среднее место — только по спискам с местами', () => {
  const r = aggregate([ranked('l1', 'g1', ['x', 'a']), unranked('l2', 'g2', ['a', 'y'])]);
  const a = r.rows.find((x) => x.workId === 'a');
  assert.equal(a.rankedLists, 1);
  near(a.avgRank, 2);
});

test('сортировка: очки → группы → первые места; полное равенство делит место', () => {
  const r = aggregate([ranked('l1', 'g1', ['a', 'b']), ranked('l2', 'g2', ['b', 'a'])]);
  assert.deepEqual(r.rows.map((x) => x.place), [1, 1]);
  const r2 = aggregate([ranked('l1', 'g1', ['a', 'b', 'c'])]);
  assert.deepEqual(r2.rows.map((x) => [x.workId, x.place]), [['a', 1], ['b', 2], ['c', 3]]);
});

test('формула референса: N+1−r и (N+1)/2 без мест', () => {
  near(rangePoints(DFTV, 1, 1, 10), 10);
  near(rangePoints(DFTV, 10, 10, 10), 1);
  near(rangePoints(DFTV, 1, 10, 10), 5.5);
  near(listBudget(DFTV, 100) / listBudget(DFTV, 10), 5050 / 55);
});

test('самые упоминаемые: счёт по независимым группам', () => {
  const lists = [ranked('l1', 'g1', ['a', 'b']), ranked('l2', 'g2', ['b']), unranked('l3', 'g3', ['b', 'c'])];
  const r = aggregate(lists, { method: 'mentions-v1' });
  assert.equal(r.rows[0].workId, 'b');
  near(r.rows[0].score, 3);
  near(r.rows[0].mentionShare, 1);
});

test('каждую оценку можно восстановить из голосов', () => {
  const lists = [ranked('l1', 'g1', seq(10)), unranked('l2', 'g2', seq(25)), ranked('p1', 'g3', seq(5), 'personal'), ranked('p2', 'g3', ['w2', 'w1'], 'personal')];
  for (const row of aggregate(lists).rows) {
    near(row.votes.reduce((s, v) => s + v.points, 0), row.score);
  }
});

test('некорректный диапазон мест — ошибка, а не тихий ноль', () => {
  assert.throws(() => rangePoints(SV, 0, 1, 10), RangeError);
  assert.throws(() => rangePoints(SV, 3, 2, 10), RangeError);
  assert.throws(() => rangePoints(SV, 1, 11, 10), RangeError);
});

test('зрелость выборки', () => {
  assert.deepEqual([9, 10, 29, 30, 59, 60].map(maturity), ['forming', 'preliminary', 'preliminary', 'growing', 'growing', 'broad']);
});

test('блок из одних упоминаний — приложение: отметка от группы, без влияния на голос и усреднение', () => {
  const critic = (id, a, b) => ({ id, groupId: 'v', kind: 'personal', entries: [{ workId: a, type: 'main', rankFrom: 1, rankTo: 1 }, { workId: b, type: 'main', rankFrom: 2, rankTo: 2 }] });
  const base = [critic('c1', 'A', 'B'), critic('c2', 'A', 'C')];
  const extra = { id: 'x', groupId: 'v', kind: 'editorial', entries: [{ workId: 'A', type: 'hm' }, { workId: 'D', type: 'hm' }] };
  const plain = aggregate(base);
  const withExtra = aggregate([...base, extra]);
  const row = (agg, id) => agg.rows.find((r) => r.workId === id);
  for (const id of ['A', 'B', 'C']) assert.equal(row(withExtra, id).score, row(plain, id).score, id);
  assert.deepEqual([row(withExtra, 'A').score, row(withExtra, 'B').score], [10, 3.5]);
  assert.deepEqual([row(withExtra, 'D').score, row(withExtra, 'D').hmGroups, row(withExtra, 'D').groups, row(withExtra, 'A').hmGroups], [0, 1, 0, 0]);
  assert.deepEqual([withExtra.groups, withExtra.lists, withExtra.publications], [1, 2, 3]);
  assert.deepEqual(countedLists([...base, extra]).map((l) => l.id), ['c1', 'c2']);
  assert.equal(row(aggregate([...base, extra], { method: 'dftv-2026' }), 'D').score, 0.5);
});

test('издание с одним лишь блоком упоминаний не увеличивает число голосов', () => {
  const full = { id: 'a', groupId: 'g1', kind: 'editorial', entries: [{ workId: 'A', type: 'main', rankFrom: 1, rankTo: 1 }] };
  const only = { id: 'b', groupId: 'g2', kind: 'personal', entries: [{ workId: 'B', type: 'hm' }] };
  const agg = aggregate([full, only]);
  assert.deepEqual([agg.groups, agg.lists, agg.rows.find((r) => r.workId === 'B').hmGroups, agg.rows.find((r) => r.workId === 'A').mentionShare], [1, 1, 1, 1]);
});

test('позиция «вне зачёта» сохраняет размер списка и места соседей, очков не получает', () => {
  // Список без мест из 11 строк, одна из которых трансляция: десять сериалов делят бюджет одиннадцати.
  const eleven = { id: 'l1', groupId: 'g1', kind: 'editorial', entries: [
    ...seq(10).map((workId) => ({ workId, type: 'main', rankFrom: 1, rankTo: 11, ranked: false })),
    { workId: null, type: 'out', rankFrom: 1, rankTo: 11, ranked: false },
  ] };
  const a = aggregate([eleven]);
  near(a.rows[0].score, listBudget(SV, 11) / 11);
  assert.equal(a.rows.length, 10);
  assert.ok(a.rows.every((r) => r.workId !== null));
  // Ранжированный список: шестое место занято инсталляцией, седьмое остаётся седьмым.
  const gap = { id: 'l2', groupId: 'g2', kind: 'personal', entries: [
    ...seq(5).map((workId, i) => ({ workId, type: 'main', rankFrom: i + 1, rankTo: i + 1 })),
    { workId: null, type: 'out', rankFrom: 6, rankTo: 6 },
    { workId: 'w7', type: 'main', rankFrom: 7, rankTo: 7 },
  ] };
  const b = aggregate([gap]);
  near(b.rows.find((r) => r.workId === 'w7').score, 2);
});
