-- С чем сверен список: с исходной публикацией (original) или только с указателем yearendlists.com (index).
alter table lists add column verification text not null default 'original' check (verification in ('original', 'index'));

-- Состояние на 12.12.2026: эти списки внесены по указателю, оригинал закрыт подпиской, печатный или не открывался.
update lists l set verification = 'index'
  from voting_groups g
 where g.id = l.group_id and l.ranking_year = 2026 and (
       g.name ilike 'Cahiers%' or g.name ilike 'Les Inrock%' or g.name = 'The Economist' or g.name ilike '%Wall Street%' or g.name = 'WSJ'
    or g.name ilike 'RogerEbert%' or g.name ilike 'TribLIVE%' or g.name = 'Artforum' or g.name = 'Film Comment'
    or (l.category = 'film' and (g.name = 'The New York Times' or g.name ilike 'Slant%' or g.name = 'Vulture'))
    or (l.category = 'series' and g.name = 'The New York Times'));
