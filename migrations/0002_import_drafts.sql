-- sv-score · 0002 · черновики импорта
-- Результат извлечения до решения модератора: к какой группе отнести, что поправить, брать ли в зачёт.
-- После подтверждения из черновика создаются lists → list_revisions → list_entries.

create table import_drafts (
  id                 bigint generated always as identity primary key,
  origin             text not null check (origin in ('manual_url', 'manual_text', 'crawler')),
  source_url         text not null,
  canonical_url      text not null,
  content_hash       text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  extraction_version text not null,
  lists_count        integer not null check (lists_count >= 0),
  all_ok             boolean not null,
  payload            jsonb not null,
  status             text not null default 'new' check (status in ('new', 'resolved', 'rejected')),
  created_at         timestamptz not null default now(),
  resolved_at        timestamptz,
  unique (canonical_url, content_hash, extraction_version),
  check ((status = 'new') = (resolved_at is null))
);

create index import_drafts_queue on import_drafts (created_at) where status = 'new';

-- Из какого черновика пришла ревизия списка.
alter table list_revisions add column draft_id bigint references import_drafts (id);
