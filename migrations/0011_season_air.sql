-- sv-score · 0011 · даты выхода сезонов
-- Сезон сериала идёт в рейтинг того года, когда впервые вышел к зрителю (онлайн или в эфире, где угодно
-- в мире). Даты сезонов берутся из TMDB: { "номер сезона": "ГГГГ-ММ-ДД" }. Ручная правка — по сезону:
-- { "номер сезона": год }, ключ "0" — для позиций без номера сезона.

alter table works add column season_air jsonb;
alter table works add column season_checked_at timestamptz;
alter table works add column season_year_manual jsonb not null default '{}';
