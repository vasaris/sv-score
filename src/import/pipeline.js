// Конвейер импорта: адрес или вставленный текст → текст страницы → модель → нормализация → проверки.
// На выходе — черновик для очереди модерации. В зачёт без подтверждения ничего не идёт.

import { createHash } from 'node:crypto';
import { fetchPage, checkUrl } from './fetch.js';
import { htmlToText } from './html.js';
import { extractLists, EXTRACTION_SCHEMA_VERSION } from './extract.js';
import { normalizeList } from './normalize.js';
import { checkList } from './checks.js';

function canonicalOf(pageUrl, canonical) {
  if (!canonical) return pageUrl;
  try {
    const c = checkUrl(new URL(canonical, pageUrl).href);
    // Каноническая ссылка на другой сайт — признак перепечатки; решает модератор, адрес не подменяем.
    return c.hostname === new URL(pageUrl).hostname ? c.href : pageUrl;
  } catch { return pageUrl; }
}

/**
 * @param {{ url: string, text?: string }} input  text — вставленный вручную текст материала (пейволл, галерея)
 * @param {{ apiKey: string, model: string, fetchPageImpl?: typeof fetchPage, extractImpl?: typeof extractLists }} deps
 */
export async function buildDraft(input, deps) {
  const fetchPageImpl = deps.fetchPageImpl ?? fetchPage;
  const extractImpl = deps.extractImpl ?? extractLists;
  const sourceUrl = checkUrl(input.url).href;

  let page;
  let origin;
  if (typeof input.text === 'string' && input.text.trim().length > 0) {
    origin = 'manual_text';
    const text = input.text.replace(/\r\n?/g, '\n').trim();
    page = { url: sourceUrl, text: text.slice(0, 80_000), truncated: text.length > 80_000, title: null, canonical: null,
      published: null, author: null, siteName: null, lang: null, hasNextPage: false };
  } else {
    origin = 'manual_url';
    const fetched = await fetchPageImpl(sourceUrl);
    page = { url: fetched.url, ...htmlToText(fetched.html) };
  }

  const { result, usage, model } = await extractImpl({ apiKey: deps.apiKey, model: deps.model, page });

  const lists = result.lists.map((raw) => {
    const list = normalizeList(raw);
    const { checks, allOk } = checkList(list, page, result);
    return { ...list, checks, all_ok: allOk };
  });

  return {
    origin,
    source_url: sourceUrl,
    canonical_url: canonicalOf(page.url, page.canonical),
    content_hash: createHash('sha256').update(page.text).digest('hex'),
    extraction_version: `${EXTRACTION_SCHEMA_VERSION}:${model}`,
    all_ok: lists.length > 0 && lists.every((l) => l.all_ok),
    payload: {
      page: { title: page.title, site_name: page.siteName, author: page.author, published: page.published,
        lang: page.lang, chars: page.text.length },
      complete: result.complete,
      notes: typeof result.notes === 'string' ? result.notes.slice(0, 2000) : null,
      usage,
      lists,
    },
  };
}

/**
 * Сохранить черновик. Тот же текст той же версией извлечения — не новый черновик.
 * Исключения: отклонённый черновик и подтверждённый, все списки которого сняты с зачёта, —
 * повторный разбор заменяет его и возвращает в очередь.
 */
export async function saveDraft(sql, draft) {
  const rows = await sql`
    insert into import_drafts (origin, source_url, canonical_url, content_hash, extraction_version, lists_count, all_ok, payload)
    values (${draft.origin}, ${draft.source_url}, ${draft.canonical_url}, ${draft.content_hash},
            ${draft.extraction_version}, ${draft.payload.lists.length}, ${draft.all_ok}, ${sql.json(draft.payload)})
    on conflict (canonical_url, content_hash, extraction_version) do update
      set payload = excluded.payload, lists_count = excluded.lists_count, all_ok = excluded.all_ok,
          origin = excluded.origin, source_url = excluded.source_url, status = 'new', resolved_at = null, created_at = now()
      where import_drafts.status = 'rejected'
         or (import_drafts.status = 'resolved' and not exists (
               select 1 from list_revisions r join lists l on l.id = r.list_id
                where r.draft_id = import_drafts.id and l.status = 'approved'))
    returning id`;
  if (rows.length > 0) return { id: rows[0].id, duplicate: false };
  const [existing] = await sql`
    select id from import_drafts
     where canonical_url = ${draft.canonical_url} and content_hash = ${draft.content_hash}
       and extraction_version = ${draft.extraction_version}`;
  return { id: existing.id, duplicate: true };
}
