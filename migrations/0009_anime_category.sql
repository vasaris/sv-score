-- sv-score · 0009 · раздел «Аниме»
-- Отдельный рейтинг по профильным итоговым спискам аниме. В одном списке бывают и сериалы,
-- и фильмы, поэтому произведения остаются своего вида (series / film), а раздел задаёт список.

alter table lists drop constraint lists_category_check;
alter table lists add constraint lists_category_check check (category in ('film', 'series', 'game', 'anime'));

alter table ranking_snapshots drop constraint ranking_snapshots_category_check;
alter table ranking_snapshots add constraint ranking_snapshots_category_check check (category in ('film', 'series', 'game', 'anime'));

alter table title_aliases drop constraint title_aliases_category_check;
alter table title_aliases add constraint title_aliases_category_check check (category in ('film', 'series', 'game', 'anime'));
