// Вход в закрытую часть: один секрет владельца (переменная ADMIN_SECRET) → сессия в куке.
// Секрет сравнивается за постоянное время; в базе — только хеш токена сессии.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = '__Host-svs';
const SESSION_DAYS = 14;

const sha256 = (s) => createHash('sha256').update(s).digest();
export const hashToken = (token) => sha256(token).toString('hex');

export function secretMatches(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string' || expected.length === 0) return false;
  return timingSafeEqual(sha256(given), sha256(expected));
}

/** Ограничитель попыток входа: общий на сервис (секрет длинный, перебор бессмыслен — это от шума). */
export function createLoginLimiter({ max = 10, windowMs = 15 * 60_000, now = () => Date.now() } = {}) {
  let fails = [];
  return {
    blocked() {
      const t = now();
      fails = fails.filter((x) => t - x < windowMs);
      return fails.length >= max;
    },
    fail() { fails.push(now()); },
    reset() { fails = []; },
  };
}

export function parseCookies(header) {
  const out = {};
  if (typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (!(k in out)) out[k] = part.slice(i + 1).trim();
  }
  return out;
}

export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`;
}
export const clearCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function createSessions(sql) {
  return {
    async create() {
      const token = randomBytes(32).toString('base64url');
      await sql`delete from admin_sessions where expires_at < now()`;
      await sql`insert into admin_sessions (token_hash, expires_at)
                values (${hashToken(token)}, now() + ${`${SESSION_DAYS} days`}::interval)`;
      return token;
    },
    async verify(token) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
      const rows = await sql`update admin_sessions set last_seen = now()
                              where token_hash = ${hashToken(token)} and expires_at > now() returning 1 as ok`;
      return rows.length === 1;
    },
    async destroy(token) {
      if (typeof token === 'string') await sql`delete from admin_sessions where token_hash = ${hashToken(token)}`;
    },
  };
}
