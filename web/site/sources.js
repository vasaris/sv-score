// Страница источников: все списки из текущих снимков обоих разделов. В DOM попадает только textContent.

const lang = document.documentElement.lang === 'en' ? 'en' : 'ru';
const YEAR = 2026;
const T = lang === 'ru'
  ? { cats: { series: 'Сериалы', film: 'Фильмы', anime: 'Аниме' }, th: ['Издание', 'Список', 'Позиций', 'Тип', 'В зачёте', 'Сверен'], byIndex: 'по указателю', byOriginal: 'с оригиналом', ranked: 'с местами', unranked: 'без мест', mentions: 'упоминания', marks: 'только отметки', yes: 'да', no: 'нет, учтён редакционный список', notCounted: 'не в зачёте: учтён редакционный список',
      none: 'Списков пока нет.', error: 'Не удалось загрузить список источников. Обновите страницу.', total: (l, p) => `Списков: ${l}, изданий: ${p}.` }
  : { cats: { series: 'TV shows', film: 'Films', anime: 'Anime' }, th: ['Publication', 'List', 'Entries', 'Type', 'Counted', 'Checked'], byIndex: 'via index', byOriginal: 'against the original', ranked: 'ranked', unranked: 'unranked', mentions: 'mentions', marks: 'marks only', yes: 'yes', no: 'no, the editorial list is counted', notCounted: 'not counted: the editorial list is',
      none: 'No lists yet.', error: 'Could not load the sources. Reload the page.', total: (l, p) => `${l} lists from ${p} publications.` };

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };

async function get(cat) {
  const res = await fetch(`/api/rankings/${YEAR}/${cat}`, { headers: { accept: 'application/json' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

function section(cat, data) {
  const head = h('h2', {}, `${T.cats[cat]} ${YEAR}`);
  if (!data || data.sources.length === 0) return [head, h('p', { class: 'muted' }, T.none)];
  const rows = data.sources.flatMap((s) => s.lists.map((l) => {
    const href = safeUrl(l.url);
    return h('tr', {},
      h('td', {}, s.name),
      h('td', {}, href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, l.title) : l.title, l.author ? h('span', { class: 'muted' }, ` · ${l.author}`) : null),
      h('td', { class: 'num' }, l.supplement ? l.mentions : l.size), h('td', { class: 'nowrap' }, l.supplement ? T.mentions : l.rank_type === 'unranked' ? T.unranked : T.ranked), h('td', {}, l.supplement ? T.marks : l.counted ? T.yes : T.no), h('td', { class: 'nowrap' }, l.verification === 'index' ? T.byIndex : T.byOriginal),
      h('td', { class: 'src-meta' }, `${l.supplement ? l.mentions : l.size} · ${l.supplement ? T.mentions : l.rank_type === 'unranked' ? T.unranked : T.ranked}${l.supplement ? ` · ${T.marks}` : l.counted ? '' : ` · ${T.notCounted}`}${l.verification === 'index' ? ` · ${T.byIndex}` : ''}`));
  }));
  return [head, h('p', { class: 'muted' }, T.total(data.lists, data.groups)),
    h('div', { class: 'table-scroll' }, h('table', { class: 'sources-table' }, h('thead', {}, h('tr', {}, T.th.map((x) => h('th', {}, x)), h('th', { class: 'src-meta' }))), h('tbody', {}, rows)))];
}

const app = document.getElementById('sources-app');
app.replaceChildren(h('p', { class: 'muted' }, lang === 'ru' ? 'Загружаем списки…' : 'Loading the lists…'));
try {
  const [series, film, anime] = await Promise.all([get('series'), get('film'), get('anime')]);
  app.replaceChildren(...section('series', series), ...section('film', film), ...(anime && anime.groups >= 10 ? section('anime', anime) : []));
} catch {
  app.replaceChildren(h('p', {}, T.error));
}
