// Конфиг из переменных окружения. Негодный конфиг — отказ запуска.
// Сообщения называют переменные, но не печатают значения.

export class ConfigError extends Error {
  constructor(problems) {
    super(`invalid configuration: ${problems.join('; ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

/** @param {Record<string, string | undefined>} env */
export function loadConfig(env) {
  const problems = [];

  const portRaw = env.PORT === undefined || env.PORT === '' ? '8080' : env.PORT;
  const port = /^[1-9][0-9]{0,4}$/.test(portRaw) && Number(portRaw) <= 65535 ? Number(portRaw) : null;
  if (port === null) problems.push('PORT: integer 1..65535 required');

  const databaseUrl = env.DATABASE_URL;
  let dbOk = false;
  try {
    const u = new URL(databaseUrl ?? '');
    dbOk = u.protocol === 'postgres:' || u.protocol === 'postgresql:';
  } catch { /* ниже */ }
  if (!dbOk) problems.push('DATABASE_URL: postgres:// URL required');

  // Ключ модели необязателен: без него сервис работает, импорт выключен.
  const apiKeyRaw = env.ANTHROPIC_API_KEY;
  let anthropicApiKey = null;
  if (apiKeyRaw !== undefined && apiKeyRaw !== '') {
    if (/^[\x21-\x7e]{20,300}$/.test(apiKeyRaw)) anthropicApiKey = apiKeyRaw;
    else problems.push('ANTHROPIC_API_KEY: malformed');
  }
  const extractModel = env.EXTRACT_MODEL === undefined || env.EXTRACT_MODEL === '' ? 'claude-sonnet-5-5' : env.EXTRACT_MODEL;
  if (!/^[a-z0-9][a-z0-9.-]{2,63}$/.test(extractModel)) problems.push('EXTRACT_MODEL: malformed');

  // Токен TMDB (API Read Access Token) необязателен: без него тайтлы сопоставляются вручную.
  const tmdbRaw = env.TMDB_TOKEN;
  let tmdbToken = null;
  if (tmdbRaw !== undefined && tmdbRaw !== '') {
    if (/^[A-Za-z0-9._-]{40,600}$/.test(tmdbRaw)) tmdbToken = tmdbRaw;
    else problems.push('TMDB_TOKEN: malformed (нужен API Read Access Token, не короткий API Key)');
  }

  // Секрет входа в закрытую часть. Без него закрытой части нет (404).
  const adminRaw = env.ADMIN_SECRET;
  let adminSecret = null;
  if (adminRaw !== undefined && adminRaw !== '') {
    if (/^[\x21-\x7e]{32,200}$/.test(adminRaw)) adminSecret = adminRaw;
    else problems.push('ADMIN_SECRET: 32..200 printable characters without spaces required');
  }

  if (problems.length > 0) throw new ConfigError(problems);
  return Object.freeze({ port, databaseUrl, anthropicApiKey, extractModel, tmdbToken, adminSecret });
}
