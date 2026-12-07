import postgres from 'postgres';

/** Пул соединений. Имена и типы — как в базе, без преобразований. */
export function connect(databaseUrl, opts = {}) {
  return postgres(databaseUrl, {
    max: 5,
    idle_timeout: 30,
    connect_timeout: 5,
    onnotice: () => {},
    connection: { application_name: 'sv-score', statement_timeout: 15000 },
    ...opts,
  });
}
