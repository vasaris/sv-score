// Загрузка внешней страницы. Адрес приходит от человека или из чужой ленты — он недоверенный:
// только http(s) на стандартных портах, без userinfo, без внутренних и локальных адресов
// (проверяется адрес, к которому реально идёт подключение, на каждом шаге редиректа).

import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

export class FetchError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.name = 'FetchError';
    this.code = code;
  }
}

const blocked = new net.BlockList();
for (const [addr, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) blocked.addSubnet(addr, bits, 'ipv4');
for (const [addr, bits] of [
  ['::', 127], ['64:ff9b::', 96], ['100::', 64], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) blocked.addSubnet(addr, bits, 'ipv6');

export function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return !blocked.check(mapped[1], 'ipv4');
    return !blocked.check(address, 'ipv6');
  }
  return false;
}

/** Разбор и первичная проверка адреса. Бросает FetchError('bad_url'). */
export function checkUrl(raw, { extraPorts = [] } = {}) {
  let u;
  try { u = new URL(raw); } catch { throw new FetchError('bad_url', 'адрес не разобран'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new FetchError('bad_url', 'только http и https');
  if (u.username || u.password) throw new FetchError('bad_url', 'адрес с логином не принимается');
  if (u.port && u.port !== '80' && u.port !== '443' && !extraPorts.includes(Number(u.port))) throw new FetchError('bad_url', 'нестандартный порт');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !isPublicAddress(host)) throw new FetchError('blocked_address', 'внутренний адрес');
  if (/(^|\.)(localhost|local|internal|lan|home|intranet)$/i.test(host)) throw new FetchError('blocked_address', 'внутреннее имя');
  u.hash = '';
  return u;
}

export function guardedLookup(hostname, options, cb) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return cb(err);
    const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: options.family }];
    const bad = list.find((a) => !isPublicAddress(a.address));
    if (bad || list.length === 0) return cb(new FetchError('blocked_address', 'имя ведёт на внутренний адрес'));
    if (options.all) return cb(null, list);
    return cb(null, list[0].address, list[0].family);
  });
}

const DEFAULTS = Object.freeze({
  timeoutMs: 15_000,
  maxBytes: 3 * 1024 * 1024,
  maxRedirects: 5,
  userAgent: 'SV-Score/0.1 (+https://lists.epishelf.com)',
});

function requestOnce(u, opts) {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, {
      method: 'GET',
      lookup: opts.lookup ?? guardedLookup,
      timeout: opts.timeoutMs,
      headers: {
        'User-Agent': opts.userAgent,
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8',
        'Accept-Language': 'en,ru;q=0.8,*;q=0.5',
        'Accept-Encoding': 'identity',
      },
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        return resolve({ redirect: res.headers.location });
      }
      if (status !== 200) {
        res.resume();
        return reject(new FetchError('http_status', `ответ ${status}`));
      }
      const type = String(res.headers['content-type'] ?? '').toLowerCase();
      if (!/^(text\/html|application\/xhtml\+xml|text\/plain)/.test(type)) {
        res.destroy();
        return reject(new FetchError('bad_content_type', 'не HTML и не текст'));
      }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > opts.maxBytes) {
          res.destroy();
          return reject(new FetchError('too_large', 'страница больше лимита'));
        }
        chunks.push(c);
      });
      res.on('end', () => resolve({ body: Buffer.concat(chunks), contentType: type }));
      res.on('error', () => reject(new FetchError('network', 'обрыв при чтении')));
    });
    req.on('timeout', () => req.destroy(new FetchError('timeout', 'таймаут')));
    req.on('error', (err) => reject(err instanceof FetchError ? err : new FetchError('network', 'сеть недоступна или имя не найдено')));
    req.end();
  });
}

function decodeBody(body, contentType) {
  const m = /charset=["']?([\w-]+)/i.exec(contentType) ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(body.subarray(0, 2048).toString('latin1'));
  let label = (m?.[1] ?? 'utf-8').toLowerCase();
  try { return new TextDecoder(label).decode(body); } catch { return new TextDecoder('utf-8').decode(body); }
}

/** @returns {Promise<{ url: string, html: string, contentType: string }>} */
export async function fetchPage(rawUrl, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  let u = checkUrl(rawUrl, opts);
  for (let hop = 0; hop <= opts.maxRedirects; hop += 1) {
    const r = await requestOnce(u, opts);
    if (r.redirect === undefined) return { url: u.href, html: decodeBody(r.body, r.contentType), contentType: r.contentType };
    let next;
    try { next = new URL(r.redirect, u); } catch { throw new FetchError('bad_redirect', 'редирект не разобран'); }
    u = checkUrl(next.href, opts);
  }
  throw new FetchError('too_many_redirects', 'слишком много редиректов');
}
