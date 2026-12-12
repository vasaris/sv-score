// Приведение извлечённого списка к виду для подсчёта: каждому основному пункту — диапазон мест.
//   ranked   — группы с одинаковым rank делят подряд идущие места (ничья);
//   unranked — все пункты делят места 1..N;
//   mixed    — сначала пункты с местами, оставшиеся делят хвост.
// Позиция «вне зачёта» (out) занимает место наравне с основными: размер списка и места соседей не меняются.
// Нумерация источника сохраняется в source_rank; пропуски в ней ловят проверки, а не это место.

export function normalizeList(list) {
  const main = [];
  const hm = [];
  list.entries.forEach((e, i) => {
    const row = {
      position: i + 1,
      entry_type: e.entry_type,
      raw_title: e.raw_title.replace(/\s+/g, ' ').trim(),
      season_number: Number.isInteger(e.season_number) ? e.season_number : null,
      source_rank: Number.isInteger(e.rank) ? e.rank : null,
      rank_from: null,
      rank_to: null,
      ranked: false,
    };
    (e.entry_type === 'hm' ? hm : main).push(row);
  });

  const size = main.length;
  const withRank = list.rank_type === 'unranked' ? [] : main.filter((e) => e.source_rank !== null);
  const withoutRank = main.filter((e) => !withRank.includes(e));

  const groups = new Map();
  for (const e of withRank) {
    if (!groups.has(e.source_rank)) groups.set(e.source_rank, []);
    groups.get(e.source_rank).push(e);
  }
  let next = 1;
  for (const rank of [...groups.keys()].sort((a, b) => a - b)) {
    const g = groups.get(rank);
    for (const e of g) { e.rank_from = next; e.rank_to = next + g.length - 1; e.ranked = true; }
    next += g.length;
  }
  for (const e of withoutRank) { e.rank_from = next; e.rank_to = size; e.ranked = false; }

  const rankType = withRank.length === 0 ? 'unranked' : withoutRank.length === 0 ? 'ranked' : 'mixed';
  return {
    title: list.title.replace(/\s+/g, ' ').trim(),
    category: list.category,
    ranking_year: Number.isInteger(list.ranking_year) ? list.ranking_year : null,
    kind: list.kind,
    author: typeof list.author === 'string' && list.author.trim() ? list.author.replace(/\s+/g, ' ').trim() : null,
    rank_type: rankType,
    declared_rank_type: list.rank_type,
    declared_size: Number.isInteger(list.declared_size) ? list.declared_size : null,
    entries: [...main, ...hm].sort((a, b) => a.position - b.position),
  };
}
