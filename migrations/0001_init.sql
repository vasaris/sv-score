-- sv-score · 0001 · базовая схема
-- Источник истины — исходные списки (lists → list_revisions → list_entries).
-- Очки не хранятся: они считаются из мест и версии методики и публикуются снимком.

create table if not exists schema_migrations (
  version    text primary key,
  applied_at timestamptz not null default now()
);

-- Независимая единица голосования: издание, независимый критик, опрос.
create table voting_groups (
  id         bigint generated always as identity primary key,
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  name       text not null,
  kind       text not null check (kind in ('outlet', 'critic', 'poll')),
  market     text check (market ~ '^[A-Z]{2}$'),     -- рынок источника, ISO 3166-1 alpha-2
  language   text check (language ~ '^[a-z]{2,3}$'), -- язык публикаций, ISO 639
  in_main    boolean not null default true,          -- допущен в основной зачёт
  notes      text,
  created_at timestamptz not null default now()
);

-- Площадка, где выходят списки (сайт, рассылка, журнал). Принадлежит группе.
create table sources (
  id          bigint generated always as identity primary key,
  group_id    bigint not null references voting_groups (id),
  name        text not null,
  home_url    text not null,
  feed_url    text,
  section_url text,
  crawl_tier  text not null default 'manual'
              check (crawl_tier in ('rss_fast', 'section', 'slow', 'search', 'manual')),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (group_id, home_url)
);

create table authors (
  id         bigint generated always as identity primary key,
  name       text not null,
  group_id   bigint references voting_groups (id), -- собственная группа независимого критика
  created_at timestamptz not null default now()
);

-- Каноническое произведение. Внутренний id — первичный: внешние id правятся без потери голосов.
create table works (
  id                bigint generated always as identity primary key,
  kind              text not null check (kind in ('film', 'series', 'game')),
  title_original    text not null,
  title_en          text,
  title_ru          text,
  year              integer,
  original_language text check (original_language ~ '^[a-z]{2,3}$'),
  multilingual      boolean not null default false,
  countries         text[] not null default '{}',
  is_anime          boolean not null default false,
  is_documentary    boolean not null default false,
  tmdb_type         text check (tmdb_type in ('movie', 'tv')),
  tmdb_id           integer,
  poster_path       text, -- путь TMDB, не копия файла
  merged_into       bigint references works (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check ((tmdb_type is null) = (tmdb_id is null)),
  unique (tmdb_type, tmdb_id)
);

-- Логический бюллетень: один список одной группы для одного рейтинга.
create table lists (
  id               bigint generated always as identity primary key,
  group_id         bigint not null references voting_groups (id),
  source_id        bigint references sources (id),
  author_id        bigint references authors (id),
  kind             text not null check (kind in ('editorial', 'personal')),
  ranking_year     integer not null check (ranking_year between 1900 and 2100),
  category         text not null check (category in ('film', 'series', 'game')),
  list_scope       text not null default 'general'
                   check (list_scope in ('general', 'regional', 'genre', 'international', 'other')),
  title            text not null,
  canonical_url    text not null,
  publication_date date,
  status           text not null default 'pending'
                   check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  current_revision bigint, -- подтверждённая ревизия, идущая в зачёт (FK ниже)
  approved_at      timestamptz,
  created_at       timestamptz not null default now(),
  check ((status = 'approved') = (current_revision is not null and approved_at is not null))
);

-- Одна публикация может нести несколько бюллетеней (личные топы в одной статье, фильмы и сериалы).
create unique index lists_one_ballot
  on lists (canonical_url, category, ranking_year, coalesce(author_id, 0));
create index lists_ranking on lists (ranking_year, category, status);

-- Версия извлечённого списка. Повторная загрузка — новая ревизия, а не новый голос.
create table list_revisions (
  id                 bigint generated always as identity primary key,
  list_id            bigint not null references lists (id) on delete cascade,
  rank_type          text not null check (rank_type in ('ranked', 'unranked', 'mixed')),
  declared_size      integer check (declared_size > 0), -- сколько позиций заявляет сам материал
  content_hash       text not null,                     -- хеш нормализованного текста источника
  extraction_version text not null,                     -- модель + схема + парсер
  checks             jsonb not null default '{}',       -- проверяемые признаки, не «уверенность»
  origin             text not null check (origin in ('manual_url', 'manual_text', 'crawler')),
  created_at         timestamptz not null default now(),
  unique (list_id, content_hash, extraction_version)
);

alter table lists
  add constraint lists_current_revision_fk
  foreign key (current_revision) references list_revisions (id);

create table list_entries (
  id            bigint generated always as identity primary key,
  revision_id   bigint not null references list_revisions (id) on delete cascade,
  position      integer not null check (position > 0), -- порядок в материале, для показа
  entry_type    text not null check (entry_type in ('main', 'hm')),
  rank_from     integer,
  rank_to       integer,
  ranked        boolean not null default true, -- false: место условное (список без порядка)
  raw_title     text not null,                 -- как написано в источнике
  season_number integer check (season_number >= 0),
  work_id       bigint references works (id),  -- null — тайтл ещё не сопоставлен
  match_status  text not null default 'unmatched'
                check (match_status in ('unmatched', 'auto', 'ambiguous', 'confirmed')),
  unique (revision_id, position),
  check (
    (entry_type = 'main' and rank_from >= 1 and rank_to >= rank_from)
    or (entry_type = 'hm' and rank_from is null and rank_to is null)
  )
);

create index list_entries_work on list_entries (work_id);

-- Неизменяемый снимок рейтинга. Публичная часть читает только текущий снимок.
create table ranking_snapshots (
  id              bigint generated always as identity primary key,
  ranking_year    integer not null,
  category        text not null check (category in ('film', 'series', 'game')),
  formula_version text not null,
  groups_count    integer not null,
  lists_count     integer not null,
  payload         jsonb not null,
  created_at      timestamptz not null default now()
);

create table ranking_current (
  ranking_year    integer not null,
  category        text not null,
  formula_version text not null,
  snapshot_id     bigint not null references ranking_snapshots (id),
  updated_at      timestamptz not null default now(),
  primary key (ranking_year, category, formula_version)
);

-- Фоновые задания: обход, загрузка, разбор, сопоставление, пересчёт.
create table jobs (
  id         bigint generated always as identity primary key,
  kind       text not null check (kind in ('crawl', 'fetch', 'extract', 'match', 'recount')),
  payload    jsonb not null default '{}',
  dedupe_key text unique,
  status     text not null default 'queued'
             check (status in ('queued', 'running', 'done', 'failed')),
  attempts   integer not null default 0,
  run_after  timestamptz not null default now(),
  locked_at  timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index jobs_queue on jobs (status, run_after) where status = 'queued';

-- Журнал действий в закрытой части: подтверждение, отмена, правки.
create table audit_log (
  id         bigint generated always as identity primary key,
  action     text not null,
  list_id    bigint references lists (id) on delete set null,
  details    jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- Запись в schema_migrations делает раннер (scripts/migrate.js).
