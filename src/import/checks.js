// Проверяемые признаки извлечения — вместо «уверенности» модели. Каждый признак: ok и пояснение.
// Список со всеми ok модератор может подтверждать бегло; любой не-ok — смотреть глазами.

export function foldText(s) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'").replace(/[“”«»„]/g, '"').replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ').trim();
}

/**
 * @param {ReturnType<import('./normalize.js').normalizeList>} list
 * @param {{ text: string, truncated?: boolean, hasNextPage?: boolean }} page
 * @param {{ complete: boolean }} extraction
 */
export function checkList(list, page, extraction) {
  const checks = {};
  const set = (name, ok, detail = null) => { checks[name] = detail === null ? { ok } : { ok, detail }; };
  const main = list.entries.filter((e) => e.entry_type === 'main');
  // Сравнение без знаков препинания: страница пишет ‘Adults’ Season 2, позиция — Adults Season 2.
  const loose = (x) => foldText(x).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const hay = loose(page.text);

  const hmOnly = main.length === 0 && list.entries.length >= 3;
  set('has_entries', main.length >= 3 || hmOnly, hmOnly ? 'только упоминания: приложение к материалу' : `позиций: ${main.length}`);

  if (list.declared_size === null) set('declared_size', true, 'материал размер не заявляет');
  else {
    // «Топ-10» с ничьёй содержит больше десяти названий: тогда сходиться должно число занятых мест.
    const places = new Set(main.map((e) => e.source_rank));
    const tied = main.length > list.declared_size && !places.has(null) && places.size === list.declared_size;
    set('declared_size', main.length === list.declared_size || tied,
      tied ? `заявлено ${list.declared_size}, названий ${main.length}: есть общие места` : `заявлено ${list.declared_size}, извлечено ${main.length}`);
  }

  const missing = main.concat(list.entries.filter((e) => e.entry_type === 'hm'))
    .filter((e) => !hay.includes(loose(e.raw_title))).map((e) => e.raw_title);
  set('titles_in_source', missing.length === 0, missing.length ? `нет в тексте: ${missing.slice(0, 5).join('; ')}` : null);

  const seen = new Map();
  for (const e of main) {
    const key = `${foldText(e.raw_title)}|${e.season_number ?? ''}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const dups = [...seen].filter(([, n]) => n > 1).map(([k]) => k.split('|')[0]);
  set('no_duplicates', dups.length === 0, dups.length ? `повторы: ${dups.slice(0, 5).join('; ')}` : null);

  // Нумерация источника: при ничьей следующее место либо пропускается (1,2,2,4), либо нет (1,2,2,3),
  // либо ничья подписана своим нижним местом (…,8,10,10 — два сериала делят девятое и десятое).
  const ranks = main.map((e) => e.source_rank).filter((r) => r !== null).sort((a, b) => a - b);
  if (ranks.length === 0) set('rank_sequence', true, 'мест нет');
  else {
    const uniq = [...new Set(ranks)];
    const dense = uniq.every((r, i) => r === i + 1);
    let competition = true;
    let expect = 1;
    for (const r of uniq) {
      if (r !== expect) { competition = false; break; }
      expect += ranks.filter((x) => x === r).length;
    }
    let lower = true;
    expect = 1;
    for (const r of uniq) {
      const k = ranks.filter((x) => x === r).length;
      if (r !== expect + k - 1) { lower = false; break; }
      expect += k;
    }
    set('rank_sequence', dense || competition || lower, dense || competition || lower ? null : `места: ${uniq.slice(0, 30).join(', ')}`);
  }

  set('rank_type_consistent', list.rank_type === list.declared_rank_type,
    list.rank_type === list.declared_rank_type ? null : `модель: ${list.declared_rank_type}, по местам: ${list.rank_type}`);
  set('category_known', list.category !== 'other', list.category === 'other' ? 'категория не фильм, не сериал и не аниме' : null);
  set('year_known', list.ranking_year !== null, list.ranking_year === null ? 'год рейтинга не найден' : null);
  set('author_known', list.kind === 'editorial' || list.author !== null, 'личный список без автора');
  if (checks.author_known.ok) delete checks.author_known.detail;
  set('page_complete', extraction.complete && !page.truncated && !page.hasNextPage,
    !extraction.complete ? 'модель считает текст неполным' : page.truncated ? 'текст обрезан по длине' : page.hasNextPage ? 'у страницы есть продолжение' : null);
  if (checks.page_complete.ok) delete checks.page_complete.detail;

  return { checks, allOk: Object.values(checks).every((c) => c.ok) };
}
