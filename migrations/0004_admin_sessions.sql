-- sv-score · 0004 · сессии закрытой части
-- В базе лежит только sha256 токена сессии; сам токен — в HttpOnly-куке владельца.

create table admin_sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen  timestamptz not null default now()
);

create index admin_sessions_expiry on admin_sessions (expires_at);
