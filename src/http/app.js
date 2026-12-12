// HTTP-слой на node:http, без фреймворка. Пока — проверка здоровья и заглушка главной.

const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'self'; img-src 'self' https://image.tmdb.org; script-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
});

const PLACEHOLDER = `<!doctype html>
<html lang="ru">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Streamingverse Score</title>
<h1>Streamingverse Score</h1>
<p>Итоги года по версии критиков. Скоро здесь.</p>
</html>
`;

function send(res, status, type, body, extra = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': type,
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    ...extra,
  });
  res.end(res.req.method === 'HEAD' ? undefined : buf);
}

/**
 * @param {{ health: () => Promise<{ok: boolean, migrations?: number}>,
 *           adminApi?: (req, res, path: string, send: Function) => Promise<boolean>,
 *           adminStatic?: Map<string, { type: string, body: Buffer }>,
 *           siteStatic?: Map<string, { type: string, body: Buffer }>,
 *           rankings?: { list: () => Promise<object[]>, get: (key: object) => Promise<{id: any, payload: object}|null> } }} deps
 */
export function createApp({ health, adminApi = null, adminStatic = null, rankings = null, siteStatic = null }) {
  return async function app(req, res) {
    let path;
    try {
      path = new URL(req.url, 'http://x').pathname;
    } catch {
      return send(res, 400, 'text/plain; charset=utf-8', 'Bad Request\n');
    }
    const read = req.method === 'GET' || req.method === 'HEAD';

    if (path === '/health') {
      if (!read) return send(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed\n', { Allow: 'GET, HEAD' });
      let state;
      try { state = await health(); } catch { state = { ok: false }; }
      return send(res, state.ok ? 200 : 503, 'application/json; charset=utf-8', `${JSON.stringify(state)}\n`);
    }
    // Публичные данные рейтинга: только текущие снимки, только чтение.
    if (rankings && path.startsWith('/api/rankings')) {
      if (!read) return send(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed\n', { Allow: 'GET, HEAD' });
      const pub = { 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*' };
      try {
        if (path === '/api/rankings') {
          return send(res, 200, 'application/json; charset=utf-8', `${JSON.stringify({ rankings: await rankings.list() })}\n`, pub);
        }
        const m = /^\/api\/rankings\/(\d{4})\/(film|series|anime)$/.exec(path);
        if (m) {
          const method = new URL(req.url, 'http://x').searchParams.get('method') ?? 'streamingverse-v1.0';
          const snap = /^[a-z0-9.-]{1,40}$/.test(method) ? await rankings.get({ year: Number(m[1]), category: m[2], method }) : null;
          if (!snap) return send(res, 404, 'application/json; charset=utf-8', '{"error":"not_found"}\n');
          const etag = `"s${snap.id}"`;
          if (req.headers['if-none-match'] === etag) return send(res, 304, 'application/json; charset=utf-8', '', { ...pub, ETag: etag });
          return send(res, 200, 'application/json; charset=utf-8', `${JSON.stringify(snap.payload)}\n`, { ...pub, ETag: etag });
        }
      } catch {
        return send(res, 503, 'application/json; charset=utf-8', '{"error":"unavailable"}\n');
      }
      return send(res, 404, 'application/json; charset=utf-8', '{"error":"not_found"}\n');
    }
    if (adminApi && path.startsWith('/admin/api/')) {
      if (await adminApi(req, res, path, send)) return undefined;
    }
    if (adminStatic && (path === '/admin' || path.startsWith('/admin/'))) {
      if (path === '/admin') return send(res, 302, 'text/plain; charset=utf-8', '', { Location: '/admin/' });
      const file = adminStatic.get(path === '/admin/' ? '/admin/index.html' : path);
      if (!file) return send(res, 404, 'text/plain; charset=utf-8', 'Not Found\n');
      if (!read) return send(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed\n', { Allow: 'GET, HEAD' });
      return send(res, 200, file.type, file.body, { 'X-Robots-Tag': 'noindex, nofollow' });
    }
    if (siteStatic) {
      if (['/en', '/film', '/en/film', '/anime', '/en/anime', '/more', '/en/more'].includes(path)) return send(res, 302, 'text/plain; charset=utf-8', '', { Location: `${path}/` });
      const file = siteStatic.get(path.endsWith('/') ? `${path}index.html` : path);
      if (file) {
        if (!read) return send(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed\n', { Allow: 'GET, HEAD' });
        const cache = path.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : file.type.startsWith('text/html') ? 'no-cache' : 'public, max-age=300';
        // Абсолютные адреса для превью в мессенджерах: подставляется адрес, по которому пришёл запрос.
        let body = file.body;
        if (file.type.startsWith('text/html')) {
          const host = String(req.headers.host ?? '');
          const origin = /^[a-z0-9.-]{1,253}(:\d{1,5})?$/i.test(host) ? `https://${host}` : '';
          body = body.toString('utf8').replaceAll('__ORIGIN__', origin);
        }
        return send(res, 200, file.type, body, { 'Cache-Control': cache });
      }
    } else if (path === '/') {
      if (!read) return send(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed\n', { Allow: 'GET, HEAD' });
      return send(res, 200, 'text/html; charset=utf-8', PLACEHOLDER);
    }
    return send(res, 404, 'text/plain; charset=utf-8', 'Not Found\n');
  };
}
