// Статика читается в память при старте: набор файлов фиксирован, путь из запроса до диска не доходит.

import { readdirSync, readFileSync } from 'node:fs';
import { join, extname } from 'node:path';

const TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
});

/** @returns {Map<string, { type: string, body: Buffer }>} */
export function loadStatic(dir, prefix) {
  const files = new Map();
  const walk = (d, rel) => {
    for (const ent of readdirSync(d, { withFileTypes: true })) {
      if (ent.name.startsWith('.')) continue;
      const p = join(d, ent.name);
      if (ent.isDirectory()) walk(p, `${rel}/${ent.name}`);
      else if (ent.isFile() && TYPES[extname(ent.name)]) files.set(`${prefix}${rel}/${ent.name}`, { type: TYPES[extname(ent.name)], body: readFileSync(p) });
    }
  };
  walk(dir, '');
  return files;
}
