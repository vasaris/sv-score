-- sv-score · 0005 · какому изданию принадлежит домен
-- Запоминается при подтверждении списка: следующий материал с того же сайта получает группу сам.

create table group_domains (
  host       text primary key check (host = lower(host) and length(host) between 3 and 253),
  group_id   bigint not null references voting_groups (id) on delete cascade,
  updated_at timestamptz not null default now()
);

-- Уже подтверждённые списки: домен их адреса → их группа.
insert into group_domains (host, group_id)
select distinct on (host) host, group_id
  from (select lower(regexp_replace(substring(canonical_url from '^https?://([^/:?#]+)'), '^www\.', '')) as host, group_id, id
          from lists where status = 'approved') s
 where host is not null and length(host) between 3 and 253
 order by host, id desc
on conflict (host) do nothing;
