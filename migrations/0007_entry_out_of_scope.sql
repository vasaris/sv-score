-- Позиция «вне зачёта»: строка исходного списка, которая не является фильмом или сериалом
-- (спортивная трансляция, инсталляция, ролик). Она занимает своё место и входит в размер списка,
-- но очков не получает и к произведению не привязана.
alter table list_entries drop constraint list_entries_entry_type_check;
alter table list_entries add constraint list_entries_entry_type_check check (entry_type in ('main', 'hm', 'out'));
alter table list_entries drop constraint list_entries_check;
alter table list_entries add constraint list_entries_check check (
  (entry_type in ('main', 'out') and rank_from >= 1 and rank_to >= rank_from)
  or (entry_type = 'hm' and rank_from is null and rank_to is null)
);

-- Правки сведений о тайтлах по результатам внешней проверки 12.12.2026: язык оригинала и признак аниме
-- в TMDB не совпадают с фестивальными каталогами и материалами правообладателей.
update works set original_language = 'ru' where kind = 'film' and title_en in ('Minotaur', 'Two Prosecutors');
update works set original_language = 'es' where kind = 'series' and title_en = 'The House of the Spirits';
update works set is_anime = true where kind = 'series' and title_en like 'Cyberpunk: Edgerunners%';
