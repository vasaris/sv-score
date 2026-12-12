// Сведение списков в рейтинг.
//
// Вход — уже отобранные списки одного рейтинга (год, категория, охват) в их текущих
// подтверждённых ревизиях. Единица голоса — независимая группа (voting group), а не публикация:
//   * у группы есть редакционный список — в зачёт идут только редакционные;
//   * только личные списки сотрудников — их вклад усредняется до одного голоса;
//   * усреднение — по всем зачтённым спискам группы, включая те, где тайтла нет (ноль);
//   * блок из одних упоминаний (без основных позиций) — приложение к материалу: он ставит отметку
//     «упоминание» от группы, но не участвует ни в усреднении, ни в правиле про редакционный список.

import { METHODS, DEFAULT_METHOD, rangePoints } from './methods.js';

const EPS = 1e-9;

/**
 * @typedef {{ workId: string|null, type: 'main'|'hm'|'out', rankFrom?: number, rankTo?: number, ranked?: boolean }} Entry
 *   main: rankFrom..rankTo — занятые места (одно место, ничья или весь список без порядка);
 *   ranked=false — место условное (список без мест), в «среднее место» не идёт.
 * @typedef {{ id: string, groupId: string, kind: 'editorial'|'personal', entries: Entry[] }} List
 */

/** Какие списки группы идут в зачёт. */
export function countedLists(groupLists) {
  const core = groupLists.filter((l) => !isSupplement(l));
  const editorial = core.filter((l) => l.kind === 'editorial');
  return editorial.length > 0 ? editorial : core;
}

/** Приложение к материалу: список, в котором есть только упоминания. */
export const isSupplement = (l) => !l.entries.some((e) => e.type === 'main');

/** Очки и признаки одного списка по тайтлам. Два сезона одного сериала в списке — берётся лучший. */
export function scoreList(list, method) {
  const main = list.entries.filter((e) => e.type === 'main');
  // Позиции «вне зачёта» очков не получают, но входят в размер списка: вес остальных не меняется.
  const size = main.length + list.entries.filter((e) => e.type === 'out').length;
  /** @type {Map<string, {points:number, main:boolean, hm:boolean, first:boolean, rank:number|null}>} */
  const out = new Map();
  const touch = (id) => {
    if (!out.has(id)) out.set(id, { points: 0, main: false, hm: false, first: false, rank: null });
    return out.get(id);
  };
  for (const e of main) {
    const pts = rangePoints(method, e.rankFrom, e.rankTo, size);
    const ranked = e.ranked !== false;
    const mid = (e.rankFrom + e.rankTo) / 2;
    const w = touch(e.workId);
    if (!w.main || pts > w.points + EPS) {
      w.points = pts;
      w.rank = ranked ? mid : null;
      w.first = ranked && e.rankFrom === 1;
    }
    w.main = true;
  }
  for (const e of list.entries) {
    if (e.type !== 'hm') continue;
    const w = touch(e.workId);
    if (w.main) continue; // основной список важнее упоминания в том же материале
    w.hm = true;
    w.points = Math.max(w.points, method.hmPoints);
  }
  return out;
}

/**
 * @param {List[]} lists
 * @param {{ method?: string }} [opts]
 */
export function aggregate(lists, opts = {}) {
  const methodId = opts.method ?? DEFAULT_METHOD;
  const method = METHODS[methodId];
  if (!method) throw new Error(`unknown method: ${methodId}`);

  /** @type {Map<string, List[]>} */
  const byGroup = new Map();
  for (const l of lists) {
    if (!byGroup.has(l.groupId)) byGroup.set(l.groupId, []);
    byGroup.get(l.groupId).push(l);
  }

  /** @type {Map<string, any>} */
  const works = new Map();
  const work = (id) => {
    if (!works.has(id)) {
      works.set(id, {
        workId: id, score: 0, groups: 0, lists: 0, firstPlaces: 0,
        hmGroups: 0, rankSum: 0, rankedLists: 0, votes: [],
      });
    }
    return works.get(id);
  };

  let countedListsTotal = 0;
  for (const [groupId, groupLists] of byGroup) {
    const counted = countedLists(groupLists);
    const share = counted.length > 0 ? 1 / counted.length : 0;
    countedListsTotal += counted.length;
    const seenMain = new Set();
    const seenHm = new Set();
    for (const l of counted) {
      for (const [workId, s] of scoreList(l, method)) {
        const w = work(workId);
        w.score += s.points * share;
        if (s.main) {
          w.lists += 1;
          seenMain.add(workId);
          if (s.first) w.firstPlaces += share;
          if (s.rank !== null) { w.rankSum += s.rank; w.rankedLists += 1; }
        } else if (s.hm) {
          seenHm.add(workId);
        }
        w.votes.push({ groupId, listId: l.id, points: s.points * share, rank: s.rank, main: s.main, hm: s.hm });
      }
    }
    // Упоминания из приложений: одна отметка от группы, если тайтла нет ни в одном её зачтённом списке.
    for (const l of groupLists.filter(isSupplement)) {
      for (const e of l.entries) {
        if (seenMain.has(e.workId) || seenHm.has(e.workId)) continue;
        seenHm.add(e.workId);
        const w = work(e.workId);
        w.score += method.hmPoints;
        w.votes.push({ groupId, listId: l.id, points: method.hmPoints, rank: null, main: false, hm: true });
      }
    }
    for (const id of seenMain) work(id).groups += 1;
    for (const id of seenHm) if (!seenMain.has(id)) work(id).hmGroups += 1;
  }

  // Издание, от которого есть только приложение с упоминаниями, голосом не считается.
  const groupsTotal = [...byGroup.values()].filter((gl) => countedLists(gl).length > 0).length;
  const rows = [...works.values()].map((w) => ({
    workId: w.workId,
    score: w.score,
    groups: w.groups,
    lists: w.lists,
    firstPlaces: w.firstPlaces,
    hmGroups: w.hmGroups,
    avgRank: w.rankedLists > 0 ? w.rankSum / w.rankedLists : null,
    rankedLists: w.rankedLists,
    mentionShare: groupsTotal > 0 ? w.groups / groupsTotal : 0,
    votes: w.votes,
  }));

  const cmp = (a, b) =>
    (Math.abs(b.score - a.score) > EPS ? b.score - a.score : 0) ||
    b.groups - a.groups ||
    (Math.abs(b.firstPlaces - a.firstPlaces) > EPS ? b.firstPlaces - a.firstPlaces : 0);
  rows.sort((a, b) => cmp(a, b) || (a.workId < b.workId ? -1 : a.workId > b.workId ? 1 : 0));

  // Полное равенство по трём признакам — одно место на всех, следующее пропускается.
  for (let i = 0; i < rows.length; i += 1) {
    rows[i].place = i > 0 && cmp(rows[i - 1], rows[i]) === 0 ? rows[i - 1].place : i + 1;
  }

  return { method: methodId, groups: groupsTotal, lists: countedListsTotal, publications: lists.length, rows };
}

/** Статус зрелости выборки по числу независимых групп (редакционные пороги, не статистика). */
export function maturity(groups) {
  if (groups < 10) return 'forming';
  if (groups < 30) return 'preliminary';
  if (groups < 60) return 'growing';
  return 'broad';
}
