// Светофор черновика: можно ли подтвердить его не открывая.
// green  — все проверки пройдены, каждая позиция сопоставлена однозначно, группа известна;
// yellow — есть позиции, подставленные по подсказке, или список разобран как «без мест»: нужен взгляд;
// red    — есть пустые позиции, проваленные проверки или нечем подтверждать.

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
}

/**
 * @param {{ payload: object, canonical_url: string }} draft
 * @param {{ id: number, name: string }|null} group  группа, найденная по домену или названию сайта
 */
export function triage(draft, group) {
  const p = draft.payload ?? {};
  const lists = Array.isArray(p.lists) ? p.lists : [];
  const red = [];
  let yellow = 0;
  let unranked = 0;
  let empty = 0;
  if (lists.length === 0) red.push('списков не найдено');
  if (p.complete === false) red.push('текст страницы неполный');
  if (!p.match) red.push('позиции не сопоставлялись');
  for (const l of lists) {
    if (l.category !== 'film' && l.category !== 'series') red.push('категория не определена');
    if (!Number.isInteger(l.ranking_year)) red.push('год не определён');
    if (l.kind === 'personal' && !(typeof l.author === 'string' && l.author.trim())) red.push('у личного списка нет автора');
    const failed = Object.values(l.checks ?? {}).filter((c) => c && c.ok === false).length;
    if (failed > 0) red.push(`проверок не пройдено: ${failed}`);
    // Номера мест на странице могут не попасть в текст (так было у IndieWire): список без мест всегда сверяется глазами.
    if (l.rank_type === 'unranked') unranked += 1;
    for (const e of l.entries ?? []) {
      const m = e.match;
      if (m?.status === 'auto' && m.work) continue;
      if (m?.status === 'ambiguous' && m.suggested) yellow += 1;
      else empty += 1;
    }
  }
  if (empty > 0) red.push(`без произведения: ${empty}`);
  const reasons = [...new Set(red)];
  if (reasons.length === 0 && yellow === 0 && !group) reasons.push('новое издание: нужна группа');
  const notes = [];
  if (yellow > 0) notes.push(`подставлено по подсказке: ${yellow}`);
  if (unranked > 0) notes.push('список без мест: сверьте порядок с первоисточником');
  const level = reasons.length > 0 ? 'red' : notes.length > 0 ? 'yellow' : 'green';
  return { level, yellow, empty, reasons, notes, group_id: group ? Number(group.id) : null, group_name: group?.name ?? null };
}

/** Решение по зелёному черновику — то же, что отправил бы модератор, не меняя ни одного поля. */
export function decisionsFromDraft(draft, groupId) {
  return { lists: draft.payload.lists.map((l) => ({
    group_id: Number(groupId), kind: l.kind, category: l.category, ranking_year: l.ranking_year, list_scope: 'general',
    title: l.title, author: l.author ?? '', order: l.rank_type === 'unranked' ? 'unranked' : 'ranked', checks: l.checks ?? {},
    entries: l.entries.map((e) => {
      const w = e.match.work;
      return { raw_title: e.raw_title, entry_type: e.entry_type, rank: l.rank_type === 'unranked' ? null : e.source_rank ?? null,
        season_number: e.season_number ?? null,
        work: w.work_id ? { work_id: Number(w.work_id) } : { tmdb_type: w.tmdb_type, tmdb_id: w.tmdb_id } };
    }),
  })) };
}
