-- sv-score · 0006 · как издание нумерует список, если номера не попадают в текст страницы
-- Запоминается, когда модератор проставил места кнопкой и подтвердил список.

alter table group_domains
  add column numbering text check (numbering in ('down', 'countdown'));

-- IndieWire: обратный отсчёт, номера рисуются оформлением (выяснено 08.12.2026 на списке фильмов).
update group_domains set numbering = 'countdown' where host = 'indiewire.com';
