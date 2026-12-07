// Пробный импорт из терминала: разобрать список и показать, что получилось. В базу не пишет.
//   ANTHROPIC_API_KEY=… node scripts/import-url.js <адрес> [файл с текстом материала]
// Ключ задаётся переменной окружения, в аргументы не передаётся.

import { readFileSync } from 'node:fs';
import { buildDraft } from '../src/import/pipeline.js';

const [url, textFile] = process.argv.slice(2);
const apiKey = process.env.ANTHROPIC_API_KEY;
const model = process.env.EXTRACT_MODEL || 'claude-sonnet-5-5';
if (!url || !apiKey) {
  console.error('usage: ANTHROPIC_API_KEY=… node scripts/import-url.js <url> [text-file]');
  process.exit(2);
}

try {
  const draft = await buildDraft({ url, text: textFile ? readFileSync(textFile, 'utf8') : undefined }, { apiKey, model });
  const p = draft.payload;
  console.log(`источник: ${draft.canonical_url}`);
  console.log(`страница: ${p.page.title ?? '—'} · ${p.page.site_name ?? '—'} · знаков ${p.page.chars}`);
  console.log(`модель: ${draft.extraction_version} · токены ${p.usage.input_tokens} / ${p.usage.output_tokens}`);
  if (p.notes) console.log(`заметка модели: ${p.notes}`);
  console.log(`списков: ${p.lists.length} · все проверки пройдены: ${draft.all_ok ? 'да' : 'НЕТ'}`);
  for (const l of p.lists) {
    console.log(`\n== ${l.title}`);
    console.log(`   ${l.category} · ${l.ranking_year ?? 'год ?'} · ${l.kind}${l.author ? ` · ${l.author}` : ''} · ${l.rank_type} · заявлено ${l.declared_size ?? '—'}`);
    for (const e of l.entries) {
      const place = e.entry_type === 'hm' ? ' hm' : e.ranked ? String(e.rank_from === e.rank_to ? e.rank_from : `${e.rank_from}-${e.rank_to}`).padStart(3) : '  ·';
      console.log(`   ${place}  ${e.raw_title}${e.season_number !== null ? ` [сезон ${e.season_number}]` : ''}`);
    }
    for (const [name, c] of Object.entries(l.checks)) {
      if (!c.ok) console.log(`   ✗ ${name}${c.detail ? `: ${c.detail}` : ''}`);
    }
  }
} catch (err) {
  console.error(`импорт не удался (${err?.name ?? 'Error'} ${err?.code ?? ''}): ${err?.name === 'FetchError' || err?.name === 'ExtractError' ? err.message : 'внутренняя ошибка'}`);
  if (err?.apiMessage) console.error(`сообщение API: ${err.apiMessage}`);
  process.exit(1);
}
