-- sv-score · 0003 · подтверждённые названия
-- Название, которое модератор однажды привязал к произведению в рейтинге года, дальше
-- сопоставляется само: один и тот же тайтл встречается в десятках списков.

create table title_aliases (
  id           bigint generated always as identity primary key,
  category     text not null check (category in ('film', 'series', 'game')),
  ranking_year integer not null,
  title_key    text not null check (title_key <> ''),
  work_id      bigint not null references works (id) on delete cascade,
  created_at   timestamptz not null default now(),
  unique (category, ranking_year, title_key)
);

-- Последний год выхода: у сериала — год последнего эфира. Нужен для окна рейтинга.
alter table works add column last_year integer;
