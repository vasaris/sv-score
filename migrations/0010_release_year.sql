-- sv-score · 0010 · год выхода фильма к зрителю
-- Фильм идёт в рейтинг того года, когда впервые стал доступен зрителю где угодно в мире: прокат
-- (в том числе ограниченный), стриминг, телевидение, диски. Фестивальная премьера этим не считается.
-- Дата берётся из TMDB (release_dates без премьерных показов); ручная правка сильнее даты TMDB.

alter table works add column release_date date;
alter table works add column release_country text check (release_country ~ '^[A-Z]{2}$');
alter table works add column release_checked_at timestamptz;
alter table works add column release_year_manual integer check (release_year_manual between 1900 and 2100);
