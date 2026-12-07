// HTML → текст с сохранённой структурой списка: заголовки, пункты, номера <ol> (в т. ч. reversed).
// Без зависимостей и без исполнения чего-либо со страницы.

const ENTITIES = Object.freeze({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', middot: '·', bull: '•',
  eacute: 'é', egrave: 'è', ecirc: 'ê', aacute: 'á', agrave: 'à', acirc: 'â', auml: 'ä', aring: 'å',
  oacute: 'ó', ograve: 'ò', ocirc: 'ô', ouml: 'ö', oslash: 'ø', uacute: 'ú', uuml: 'ü', iacute: 'í',
  iuml: 'ï', ntilde: 'ñ', ccedil: 'ç', szlig: 'ß', Eacute: 'É', Ouml: 'Ö', Uuml: 'Ü', Aring: 'Å',
  copy: '©', reg: '®', trade: '™', times: '×', deg: '°',
});

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-zA-Z][a-zA-Z0-9]{1,10});/gi, (all, ref) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      if (!Number.isFinite(code) || code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return ' ';
      return String.fromCodePoint(code);
    }
    return ENTITIES[ref] ?? all;
  });
}

const attr = (tagAttrs, name) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tagAttrs);
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? '') : null;
};

const SKIP = new Set(['head', 'title', 'script', 'style', 'noscript', 'svg', 'template', 'iframe', 'select', 'button', 'form', 'nav', 'footer', 'aside']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'main', 'header', 'figure', 'figcaption', 'blockquote', 'ul', 'ol', 'table', 'tr', 'dl', 'dt', 'dd', 'hr', 'pre', 'address']);

function metaContent(html, key) {
  for (const m of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const name = attr(m[1], 'property') ?? attr(m[1], 'name');
    if (name && name.toLowerCase() === key) {
      const v = attr(m[1], 'content');
      if (v && v.trim()) return v.trim();
    }
  }
  return null;
}

/**
 * @returns {{ text: string, title: string|null, canonical: string|null, published: string|null,
 *             author: string|null, siteName: string|null, lang: string|null, hasNextPage: boolean, truncated: boolean }}
 */
export function htmlToText(html, { maxChars = 80_000 } = {}) {
  const src = html.replace(/<!--[\s\S]*?-->/g, ' ');

  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(src);
  const title = metaContent(src, 'og:title') ?? (titleTag ? decodeEntities(titleTag[1]).replace(/\s+/g, ' ').trim() : null);
  let canonical = null;
  let hasNextPage = false;
  for (const m of src.matchAll(/<link\b([^>]*)>/gi)) {
    const rel = (attr(m[1], 'rel') ?? '').toLowerCase();
    if (rel === 'canonical') canonical = attr(m[1], 'href');
    if (rel === 'next') hasNextPage = true;
  }
  const lang = attr(/<html\b([^>]*)>/i.exec(src)?.[1] ?? '', 'lang');

  const out = [];
  const olStack = [];
  let skipDepth = 0;
  let skipTag = null;
  let last = 0;
  const pushText = (raw) => {
    if (skipDepth > 0 || !raw) return;
    out.push(decodeEntities(raw).replace(/[ \t\r\n\f ]+/g, ' '));
  };
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  for (let m; (m = tagRe.exec(src)); ) {
    pushText(src.slice(last, m.index));
    last = tagRe.lastIndex;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    const attrs = m[3];
    if (skipDepth > 0) {
      if (tag === skipTag) skipDepth += closing ? -1 : (/\/\s*$/.test(attrs) ? 0 : 1);
      continue;
    }
    if (SKIP.has(tag)) {
      if (!closing && !/\/\s*$/.test(attrs)) { skipDepth = 1; skipTag = tag; }
      continue;
    }
    if (tag === 'br') { out.push('\n'); continue; }
    if (/^h[1-6]$/.test(tag)) { out.push(closing ? '\n\n' : `\n\n${'#'.repeat(Number(tag[1]))} `); continue; }
    if (tag === 'ol') {
      if (closing) olStack.pop();
      else {
        const reversed = /\breversed\b/i.test(attrs);
        const start = Number.parseInt(attr(attrs, 'start') ?? '', 10);
        olStack.push({ next: Number.isFinite(start) ? start : null, reversed, pending: [] });
      }
      out.push('\n');
      continue;
    }
    if (tag === 'ul') { if (closing) olStack.pop(); else olStack.push(null); out.push('\n'); continue; }
    if (tag === 'li') {
      if (closing) continue;
      const ol = olStack[olStack.length - 1];
      if (ol) {
        const value = Number.parseInt(attr(attrs, 'value') ?? '', 10);
        if (Number.isFinite(value)) ol.next = value;
        if (ol.next === null && ol.reversed) {
          // Номер обратного списка без start известен только по числу пунктов — помечаем и чиним после.
          const marker = { reversedIndex: ol.pending.length };
          ol.pending.push(marker);
          out.push('\n', marker, ' ');
        } else {
          if (ol.next === null) ol.next = 1;
          out.push(`\n${ol.next}. `);
          ol.next += ol.reversed ? -1 : 1;
        }
      } else out.push('\n• ');
      continue;
    }
    if (tag === 'td' || tag === 'th') { if (!closing) out.push(' | '); continue; }
    if (BLOCK.has(tag)) out.push('\n');
  }
  pushText(src.slice(last));

  // Обратные списки без start: номера считаются от числа пунктов.
  // Маркеры одного списка идут подряд по reversedIndex; длина списка — число маркеров до сброса индекса в 0.
  const markers = out.filter((p) => typeof p === 'object');
  for (let i = 0; i < markers.length; ) {
    let j = i;
    while (j + 1 < markers.length && markers[j + 1].reversedIndex === markers[j].reversedIndex + 1) j += 1;
    const total = j - i + 1;
    for (let k = i; k <= j; k += 1) markers[k].label = `${total - (k - i)}.`;
    i = j + 1;
  }

  let text = out.map((p) => (typeof p === 'object' ? p.label : p)).join('')
    .replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim();
  const truncated = text.length > maxChars;
  if (truncated) text = text.slice(0, maxChars);

  return {
    text,
    title,
    canonical,
    published: metaContent(src, 'article:published_time') ?? metaContent(src, 'date') ?? attr(/<time\b([^>]*)>/i.exec(src)?.[1] ?? '', 'datetime'),
    author: metaContent(src, 'author') ?? metaContent(src, 'article:author'),
    siteName: metaContent(src, 'og:site_name'),
    lang: lang ? lang.toLowerCase().slice(0, 5) : null,
    hasNextPage,
    truncated,
  };
}
