// Раздел «Аниме» открывается, когда в нём набирается достаточно изданий. До этого вкладка и упоминания скрыты.
const YEAR = 2026;
const MIN_GROUPS = 10;
try {
  const res = await fetch('/api/rankings', { headers: { accept: 'application/json' } });
  const { rankings } = res.ok ? await res.json() : { rankings: [] };
  const anime = rankings.find((r) => r.year === YEAR && r.category === 'anime' && r.method === 'streamingverse-v1.0');
  if (anime && anime.groups >= MIN_GROUPS) for (const el of document.querySelectorAll('[data-anime]')) el.hidden = false;
} catch { /* раздел остаётся скрытым */ }
