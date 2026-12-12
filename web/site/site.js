// Публичный рейтинг. Данные — текущий снимок из /api/rankings; в DOM попадает только textContent.

const lang = document.documentElement.lang === 'en' ? 'en' : 'ru';
const YEAR = 2026;
const POSTER = 'https://image.tmdb.org/t/p/w154';
const METHODS = ['streamingverse-v1.0', 'mentions-v1', 'dftv-2026'];
const SECTIONS = ['series', 'film', 'anime'];
// В разделе аниме срезы свои: сериалы и фильмы стоят в одном рейтинге.
const slicesFor = (cat) => (cat === 'anime' ? ['all', 'tv', 'movie'] : ['all', 'foreign', 'anime', 'doc']);
const inSlice = (w, sl) => sl === 'all' || (sl === 'foreign' && w.language && w.language !== 'en') || (sl === 'anime' && w.anime) || (sl === 'doc' && w.documentary) || (sl === 'tv' && w.kind === 'series') || (sl === 'movie' && w.kind === 'film');
const HUBS = [
  ['books', [['Literary Hub', 'https://lithub.com/the-ultimate-best-books-of-2025-list/', 'lithub'], ['Year-End Lists', 'https://www.yearendlists.com/category/2026-books', 'index']]],
  ['music', [['Album of the Year', 'https://www.albumoftheyear.org/list/summary/2026/', 'summary'], ['Year-End Lists', 'https://www.yearendlists.com/category/2026-albums', 'index']]],
  ['games', [['GOTY Recap', 'https://www.gotyrecap.com/years/2026', 'summary']]],
];
const CATS = ['first', 'top', 'mid', 'low', 'unranked', 'hm'];

const RU = {
  skip: 'К рейтингу', series: 'Сериалы', film: 'Фильмы', anime: 'Аниме', section: 'Раздел', otherLang: 'EN', otherLangLabel: 'Switch to English',
  h1: { series: 'Сериалы года', film: 'Фильмы года', anime: 'Аниме года' }, subtitle: 'Сводный рейтинг по итоговым спискам критиков.',
  coverage: (l, g, early) => `${early ? 'Предварительный рейтинг' : 'Сводный рейтинг'} по ${l} ${form(l, 'списку', 'спискам', 'спискам')} ${g} ${form(g, 'издания', 'изданий', 'изданий')} и критиков.`,
  mostlyEnglish: 'Пока преобладают англоязычные источники.',
  statusWord: { forming: 'Выборка мала', preliminary: 'Предварительно', growing: 'Предварительно' }, inShort: (n) => `${n} в рейтинге`, updatedShort: (d) => `обновлено ${d}`,
  splitTitle: (n) => `Очки списка поделены на ${n}: столько личных списков этого издания в зачёте`, byIndex: 'по указателю', byIndexTitle: 'Список внесён по указателю Year-End Lists, с оригиналом пока не сверен',
  ofTotal: (n) => ` из ${n}`, legendLead: 'Сколько изданий назвали тайтл и как высоко поставили:',
  track: 'Отслеживать в epishelf', trackTitle: 'Открыть карточку в трекере epishelf (Telegram) и добавить к себе',
  about: 'О рейтинге', whoCounted: 'Чьи списки учтены', allSources: 'Все источники', toTop: 'К рейтингу ↑', pubsShort: (n) => `${n} изд.`, mentionsShort: (n) => `упом.: ${n}`, plusMentions: (n) => `+ упом.: ${n}`,
  found: (a, b, n) => `В рейтинге — ${a} из ${b}${n ? ` · Без очков — ${n}` : ''}`,
  mShort: { 'mentions-v1': 'Взв. попадания' }, labelsShort: ['1-е', '2–3', '4–10', '11+', 'Без мест', 'Упом.'], inRanking: (n) => `${plural(n, 'тайтл', 'тайтла', 'тайтлов')} в рейтинге`, excluded: (n) => `вне зачёта: ${n}`, mentionedMore: (n) => `ещё ${n} ${form(n, 'упомянут', 'упомянуты', 'упомянуты')}`,
  updated: (d) => `Обновлено ${d}.`, methodology: 'Методика', sourcesPage: 'Источники', season: (n) => `${n}-й сезон`, since: (y) => `с ${y}`,
  lists: (n) => plural(n, 'список', 'списка', 'списков'), publications: (n) => plural(n, 'издание', 'издания', 'изданий'), titles: (n) => plural(n, 'тайтл', 'тайтла', 'тайтлов'),
  sourceJump: 'источники',
  notice: { forming: 'Выборка пока мала: до 10 изданий места мало что значат.', preliminary: 'Рейтинг предварительный: списков ещё немного, места будут меняться.', growing: 'Выборка растёт: места ещё меняются с каждым новым списком.' },
  method: 'Методика', m: { 'streamingverse-v1.0': 'Score', 'mentions-v1': 'Взвешенные попадания', 'dftv-2026': 'Линейная шкала' },
  slice: 'Срез', s: { all: 'Все', foreign: 'Неанглоязычные', anime: 'Аниме', doc: 'Документальные', tv: 'Сериалы', movie: 'Фильмы' },
  hubsTitle: 'Итоги года в других разделах', hubsSub: 'Книги, музыку и игры мы не считаем: их уже сводят другие. Ссылки ведут на эти сводки и на указатель списков.',
  hubCat: { books: 'Книги', music: 'Музыка', games: 'Игры' }, hubNote: { summary: 'сводка за 2026', index: 'указатель списков 2026', lithub: 'сводка за 2025; новая обычно выходит в конце декабря' },
  searchLabel: 'Поиск', searchPh: { series: 'Название сериала', film: 'Название фильма', anime: 'Название аниме' },
  ranking: 'Рейтинг', results: (a, b) => `Показано ${a} из ${b}`, legend: 'Как издание оценило тайтл',
  labels: ['1-е место', '2–3-е', '4–10-е', '11-е и ниже', 'список без мест', 'упоминание'],
  colTitle: 'Тайтл', colVotes: 'Издания', colScore: { 'streamingverse-v1.0': 'Score', 'mentions-v1': 'Попадания', 'dftv-2026': 'Очки' },
  unit: { 'streamingverse-v1.0': 'очки', 'mentions-v1': 'попадания', 'dftv-2026': 'очки' },
  tie: (p, n, s) => `${p}-е место делят ${plural(n, 'тайтл', 'тайтла', 'тайтлов')}: у каждого ${s}`, tieOne: (p, k) => `Делит ${p}-е место ещё с ${k} ${form(k, 'тайтлом', 'тайтлами', 'тайтлами')}`, rank: 'Место',
  votesHead: (g, l, m) => g === 0 ? `Только упоминания: ${T.publications(m)}` : `${g === l ? `В списках: ${T.publications(g)}` : `В списках: ${T.publications(g)}, ${T.lists(l)}`}${m ? ` · только упоминание: ${m}` : ''}`, copy: 'Скопировать ссылку', copied: 'Ссылка скопирована', copyPrompt: 'Скопируйте ссылку',
  th: ['Издание', 'Позиция', 'Сезон', 'Очки'],
  pos: { hm: 'Упоминание', un: (of) => `Без мест, ${of} поз.`, rank: (r, of) => `${r}-е из ${of}`, tie: (a, b, of) => `${a}–${b}-е из ${of}` },
  mentionsTitle: 'Без очков', mentionsSub: 'Издания поставили эти тайтлы ниже 25-го места в своих списках или дали им почётное упоминание. Очков это не приносит, поэтому места в рейтинге у них нет.',
  sourcesTitle: 'Чьи списки учтены', mentionsOnly: (n) => `упоминания: ${n}`, ranked: (n) => `${n} с местами`, unranked: (n) => `${n} без мест`, notCounted: 'в зачёт идёт редакционный список',
  methodHeading: 'Как устроен рейтинг', correctionsLink: 'Сообщить об ошибке',
  methodText: 'Score суммирует очки за места в списках: первое даёт 10, десятое 1, места с 11-го по 25-е по 0,5. Список без мест делит те же очки поровну. У издания один голос, сколько бы списков оно ни выпустило. Почётные упоминания очков не добавляют; тайтлы только с упоминаниями вынесены отдельно. При равном результате место общее.',
  footerText: 'Некоммерческий проект @streamingverse.', creditLead: 'Списки помогает находить указатель ',
  status: {
    error: ['Не удалось загрузить рейтинг', 'Повторите попытку.', 'Повторить'],
    film: ['Списков фильмов пока нет', 'Рейтинг появится, когда будет добавлен первый список.', 'К сериалам'],
    series: ['Списков сериалов пока нет', 'Рейтинг появится, когда будет добавлен первый список.', null],
    anime: ['Списков аниме пока нет', 'Профильные итоги выходят позже остальных: в конце декабря и в январе. Рейтинг появится с первым списком.', 'К сериалам'],
    empty: ['Ничего не найдено', 'Попробуйте другой запрос или срез.', 'Сбросить фильтры'],
    loading: 'Загрузка рейтинга',
  },
};
const EN = {
  skip: 'Skip to ranking', series: 'TV shows', film: 'Films', anime: 'Anime', section: 'Section', otherLang: 'RU', otherLangLabel: 'Переключить на русский',
  h1: { series: 'TV shows of the year', film: 'Films of the year', anime: 'Anime of the year' }, subtitle: 'An aggregate of critics’ year-end lists.',
  coverage: (l, g, early) => `${early ? 'A preliminary ranking' : 'An aggregate ranking'} from ${l} ${l === 1 ? 'list' : 'lists'} by ${g} ${g === 1 ? 'publication or critic' : 'publications and critics'}.`,
  mostlyEnglish: 'English-language sources dominate so far.',
  statusWord: { forming: 'Early sample', preliminary: 'Preliminary', growing: 'Preliminary' }, inShort: (n) => `${n} ranked`, updatedShort: (d) => `updated ${d}`,
  splitTitle: (n) => `List points divided by ${n}: that many individual lists from this publication are counted`, byIndex: 'via index', byIndexTitle: 'Entered from the Year-End Lists index, not yet checked against the original',
  ofTotal: (n) => ` of ${n}`, legendLead: 'How many publications named the title, and how high:',
  track: 'Track in epishelf', trackTitle: 'Open the title in the epishelf tracker (Telegram) and add it to your list',
  about: 'About', whoCounted: 'Whose lists are counted', allSources: 'All sources', toTop: 'Back to ranking ↑', pubsShort: (n) => `${n} pubs`, mentionsShort: (n) => `mentions: ${n}`, plusMentions: (n) => `+ mentions: ${n}`,
  found: (a, b, n) => `Ranked: ${a} of ${b}${n ? ` · No points: ${n}` : ''}`,
  mShort: { 'mentions-v1': 'Wtd mentions' }, labelsShort: ['1st', '2–3', '4–10', '11+', 'Unranked', 'Mention'], inRanking: (n) => `${n} ${n === 1 ? 'title' : 'titles'} ranked`, excluded: (n) => `out of scope: ${n}`, mentionedMore: (n) => `${n} more mentioned`,
  updated: (d) => `Updated ${d}.`, methodology: 'Methodology', sourcesPage: 'Sources', season: (n) => `Season ${n}`, since: (y) => `since ${y}`,
  lists: (n) => `${n} ${n === 1 ? 'list' : 'lists'}`, publications: (n) => `${n} ${n === 1 ? 'publication' : 'publications'}`, titles: (n) => `${n} ${n === 1 ? 'title' : 'titles'}`,
  sourceJump: 'sources',
  notice: { forming: 'Early sample: rankings are unstable with fewer than 10 publications.', preliminary: 'Preliminary ranking: there are few lists yet and places will move.', growing: 'The sample is growing: places still move with every new list.' },
  method: 'Scoring method', m: { 'streamingverse-v1.0': 'Score', 'mentions-v1': 'Weighted mentions', 'dftv-2026': 'Linear scale' },
  slice: 'Filter', s: { all: 'All', foreign: 'Non-English', anime: 'Anime', doc: 'Documentaries', tv: 'Series', movie: 'Films' },
  hubsTitle: 'Year-end lists elsewhere', hubsSub: 'We do not rank books, music or games: others already aggregate them. The links lead to those aggregates and to a list index.',
  hubCat: { books: 'Books', music: 'Music', games: 'Games' }, hubNote: { summary: '2026 aggregate', index: 'index of 2026 lists', lithub: '2025 aggregate; the new one usually comes out in late December' },
  searchLabel: 'Search', searchPh: { series: 'Search TV shows', film: 'Search films', anime: 'Search anime' },
  ranking: 'Ranking', results: (a, b) => `Showing ${a} of ${b}`, legend: 'How a publication rated the title',
  labels: ['1st place', '2nd–3rd', '4th–10th', '11th and below', 'unranked list', 'mention'],
  colTitle: 'Title', colVotes: 'Publications', colScore: { 'streamingverse-v1.0': 'Score', 'mentions-v1': 'Mentions', 'dftv-2026': 'Points' },
  unit: { 'streamingverse-v1.0': 'pts', 'mentions-v1': 'mentions', 'dftv-2026': 'pts' },
  tie: (p, n, s) => `${n} titles share rank ${p} with ${s} each`, tieOne: (p, k) => `Tied for place ${p} with ${k} more ${k === 1 ? 'title' : 'titles'}`, rank: 'Rank',
  votesHead: (g, l, m) => g === 0 ? `Mentions only: ${T.publications(m)}` : `${g === l ? `On lists: ${T.publications(g)}` : `On lists: ${T.publications(g)}, ${T.lists(l)}`}${m ? ` · mention only: ${m}` : ''}`, copy: 'Copy link', copied: 'Link copied', copyPrompt: 'Copy this link',
  th: ['Publication', 'Placement', 'Season', 'Points'],
  pos: { hm: 'Honorable mention', un: (of) => `Unranked, ${of} titles`, rank: (r, of) => `#${r} of ${of}`, tie: (a, b, of) => `#${a}–${b} of ${of}` },
  mentionsTitle: 'No points', mentionsSub: 'Publications placed these titles below 25th on their own lists or gave them an honorable mention. That earns no points, so they have no place in the ranking.',
  sourcesTitle: 'Included publications', mentionsOnly: (n) => `mentions: ${n}`, ranked: (n) => `${n} ranked`, unranked: (n) => `${n} unranked`, notCounted: "the outlet's editorial list is the one counted",
  methodHeading: 'How the ranking works', correctionsLink: 'Report an error',
  methodText: 'Score sums points for list placements: first earns 10, tenth earns 1, places 11 to 25 earn 0.5 each. An unranked list splits the same points evenly. A publication has one vote, however many lists it publishes. Honorable mentions add no points; mention-only titles are listed separately. Equal results share a rank.',
  footerText: 'A non-commercial project by @streamingverse.', creditLead: 'Lists are found with the help of ',
  status: {
    error: ['Could not load ranking', 'Please try again.', 'Retry'],
    film: ['No film lists yet', 'The ranking will appear after the first list is added.', 'View TV shows'],
    series: ['No TV lists yet', 'The ranking will appear after the first list is added.', null],
    anime: ['No anime lists yet', 'Anime year-end lists come out later than the rest, in late December and January. The ranking will appear with the first list.', 'View TV shows'],
    empty: ['No results', 'Try a different query or filter.', 'Clear filters'],
    loading: 'Loading ranking',
  },
};
const T = lang === 'ru' ? RU : EN;

function form(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
}
function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  return `${n} ${a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many}`;
}
const num = (x) => new Intl.NumberFormat(lang === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: 2 }).format(x);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'checked' || k === 'selected' || k === 'hidden' || k === 'open') el[k] = Boolean(v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };

// ---------- состояние: раздел, методика и срез живут в адресе, открытый тайтл — в якоре ----------

const qs = new URLSearchParams(location.search);
const state = {
  cat: SECTIONS.find((c) => c !== 'series' && (qs.get('c') === c || new RegExp(`/${c}/?$`).test(location.pathname))) ?? 'series',
  method: METHODS.includes(qs.get('m')) ? qs.get('m') : METHODS[0],
  slice: 'all',
  query: '',
  open: new Set(),
  data: null,
};
if (slicesFor(state.cat).includes(qs.get('f'))) state.slice = qs.get('f');
function query() {
  const p = new URLSearchParams();
  if (state.method !== METHODS[0]) p.set('m', state.method);
  if (state.slice !== 'all') p.set('f', state.slice);
  const q = p.toString();
  return q ? `?${q}` : '';
}
function syncUrl() {
  // Раздел живёт в адресе: у фильмов свой путь, чтобы у ссылки было своё превью.
  const tail = state.cat === 'series' ? '' : `${state.cat}/`;
  history.replaceState(null, '', `${lang === 'ru' ? '/' : '/en/'}${tail}${query()}${location.hash}`);
  langLink.href = `${lang === 'ru' ? '/en/' : '/'}${tail}${query()}`;
}

// ---------- голоса ----------

const catOf = (v) => {
  if (v.type === 'hm') return 'hm';
  if (v.rank === null) return 'unranked';
  const r = Array.isArray(v.rank) ? v.rank[0] : v.rank;
  return r === 1 ? 'first' : r <= 3 ? 'top' : r <= 10 ? 'mid' : 'low';
};
const posText = (v) => (v.type === 'hm' ? T.pos.hm : v.rank === null ? T.pos.un(v.of) : Array.isArray(v.rank) ? T.pos.tie(v.rank[0], v.rank[1], v.of) : T.pos.rank(v.rank, v.of));
const mark = (v) => h('span', { class: `mark ${catOf(v)}`, 'aria-hidden': 'true', title: `${v.source} · ${T.labels[CATS.indexOf(catOf(v))]}` });
// Полоса голосов: вся длина — все издания рейтинга, закрашенная часть — те, кто назвал тайтл; цвет — насколько высоко.
const voteBar = (votes, total) => {
  const bar = h('span', { class: 'vote-bar' });
  // Ширина сегмента задаётся через свойство элемента: встроенные стили в разметке запрещены политикой безопасности.
  const add = (cls, n) => { const el = h('span', { class: cls }); el.style.flex = `${n} 0 0`; bar.append(el); };
  for (const c of CATS) { const n = votes.filter((v) => catOf(v) === c).length; if (n) add(`seg ${c}`, n); }
  if (total > votes.length) add('rest', total - votes.length);
  return bar;
};
const voteSummary = (votes) => CATS.map((c, i) => [votes.filter((v) => catOf(v) === c).length, T.labels[i]]).filter((x) => x[0]).map((x) => `${x[1]}: ${x[0]}`).join('; ');

// ---------- каркас ----------

const app = document.getElementById('app');
const h1 = h('h1', { id: 'page-title' });
const counts = h('div', { class: 'counts' });
const aboutPanel = h('div', { class: 'about-panel', id: 'about', hidden: true });
const aboutBtn = h('button', { type: 'button', class: 'about-btn', 'aria-expanded': 'false', 'aria-controls': 'about', onclick: () => {
  aboutPanel.hidden = !aboutPanel.hidden;
  aboutBtn.setAttribute('aria-expanded', String(!aboutPanel.hidden));
} }, T.about);
const tools = h('div', { class: 'tools' });
const results = h('span', { class: 'results', 'aria-live': 'polite' });
const content = h('div', { id: 'ranking', tabindex: '-1', 'aria-live': 'polite' });
const mentions = h('section', { id: 'mentions', class: 'below', hidden: true });
const sources = h('section', { id: 'sources', class: 'below', hidden: true });
const hubs = h('section', { id: 'elsewhere', class: 'below hubs' });
const search = h('input', { type: 'search', id: 'search', autocomplete: 'off', oninput: () => { state.query = search.value.trim().toLocaleLowerCase(); draw(); } });
const methodSel = h('select', { id: 'method', onchange: () => { state.method = methodSel.value; load(); } }, METHODS.map((m) => h('option', { value: m }, matchMedia('(max-width: 700px)').matches && T.mShort[m] ? T.mShort[m] : T.m[m])));
const sliceSel = h('select', { id: 'slice', onchange: () => { state.slice = sliceSel.value; syncUrl(); draw(); } });
const fillSlices = () => { sliceSel.replaceChildren(...slicesFor(state.cat).map((s) => h('option', { value: s }, T.s[s]))); sliceSel.value = state.slice; };
const langLink = h('a', { class: 'lang', hreflang: lang === 'ru' ? 'en' : 'ru', 'aria-label': T.otherLangLabel }, T.otherLang);
const toastEl = h('div', { id: 'toast', role: 'status', hidden: true });
const sectionInputs = {};
let toastTimer;

function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3500);
}

function setSection(cat) {
  state.cat = cat; state.slice = 'all'; state.query = ''; search.value = '';
  fillSlices();
  state.data = null; state.open.clear();
  sectionInputs[cat].checked = true;
  load();
}

const pre = lang === 'ru' ? '' : '/en';

function frame() {
  hubs.replaceChildren(h('h2', {}, T.hubsTitle), h('p', { class: 'subtext' }, T.hubsSub),
    h('div', { class: 'hub-list' }, HUBS.map(([cat, links]) => h('div', { class: 'hub-row' }, h('span', { class: 'hub-cat' }, T.hubCat[cat]),
      h('span', { class: 'hub-links' }, links.map(([name, url, note]) => h('span', { class: 'hub-link' }, h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, name), h('span', { class: 'hub-note' }, ` · ${T.hubNote[note]}`))))))));
  const brand = () => [h('img', { class: 'brand-avatar', src: '/avatar.png', alt: '', width: 28, height: 28 }), h('span', {}, h('span', { class: 'brand-name' }, 'streamingverse'), h('span', { class: 'brand-score' }, '/score'))];
  const sec = (cat) => {
    sectionInputs[cat] = h('input', { type: 'radio', name: 'section', value: cat, checked: state.cat === cat, onchange: () => setSection(cat) });
    return h('label', {}, sectionInputs[cat], T[cat]);
  };
  methodSel.value = state.method;
  fillSlices();
  tools.replaceChildren(
    h('div', { class: 'controls' },
      h('label', { class: 'vh', for: 'method' }, T.method), methodSel,
      h('label', { class: 'vh', for: 'slice' }, T.slice), sliceSel,
      h('div', { class: 'search-wrap' }, h('label', { class: 'vh', for: 'search' }, T.searchLabel), h('span', { class: 'search-icon', 'aria-hidden': 'true' }), search)),
    h('div', { class: 'legend-row' }, results,
      h('div', { class: 'legend', role: 'group', 'aria-label': T.legend }, h('span', { class: 'legend-lead wide-only' }, T.legendLead), CATS.map((c, i) => h('span', { class: 'legend-item' }, h('span', { class: `mark ${c}`, 'aria-hidden': 'true' }), h('span', { class: 'wide-only' }, T.labels[i]), h('span', { class: 'narrow-only' }, T.labelsShort[i]))))));
  app.replaceChildren(
    h('header', { class: 'top' }, h('div', { class: 'shell top-inner' },
      h('a', { class: 'brand', href: lang === 'ru' ? '/' : '/en/', 'aria-label': 'Streamingverse Score' }, brand()),
      h('nav', { class: 'sections', 'aria-label': T.section }, SECTIONS.map(sec)),
      h('div', { class: 'top-links' },
        h('a', { href: `${pre}/methodology/` }, T.methodology), h('a', { href: `${pre}/sources/` }, T.sourcesPage),
        h('a', { class: 'channel', href: 'https://t.me/streamingverse', rel: 'noopener', 'aria-label': 'Telegram @streamingverse' }, 'Telegram'),
        langLink))),
    h('main', { class: 'shell' },
      h('section', { class: 'intro', 'aria-labelledby': 'page-title' }, h('div', { class: 'intro-head' }, h1, aboutBtn), counts, aboutPanel),
      tools,
      content,
      mentions, sources, hubs,
      h('p', { class: 'to-top' }, h('a', { href: '#ranking' }, T.toTop)),
      h('footer', { class: 'footer' },
        h('div', {}, h('h2', {}, T.methodHeading), h('p', {}, T.methodText),
          h('p', { class: 'footer-links' }, h('a', { href: `${pre}/methodology/` }, T.methodology), h('a', { href: `${pre}/sources/` }, T.sourcesPage), h('a', { href: `${pre}/methodology/#corrections` }, T.correctionsLink))),
        h('div', {}, h('a', { class: 'brand', href: 'https://t.me/streamingverse', rel: 'noopener' }, h('span', {}, h('span', { class: 'brand-name' }, 'streamingverse'), h('span', { class: 'brand-score' }, '/score'))),
          h('p', {}, T.footerText), h('p', {}, T.creditLead, h('a', { href: 'https://www.yearendlists.com/', target: '_blank', rel: 'noopener noreferrer' }, 'Year-End Lists'), '.'), h('p', { lang: 'en' }, 'This product uses the TMDB API but is not endorsed or certified by TMDB.'),
          h('a', { href: 'https://www.themoviedb.org/', target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'TMDB' }, h('img', { class: 'tmdb-logo', src: '/tmdb.svg', alt: 'TMDB', width: 42, height: 30, onerror: (e) => e.target.replaceWith('themoviedb.org') }))))),
    toastEl);
}

// ---------- строки ----------

const idOf = (r) => `t${r.work.id}`;

function details(r) {
  const id = idOf(r);
  const w = r.work;
  const series = w.kind ? w.kind === 'series' : state.cat === 'series';
  const alt = [w.title_original && w.title_original !== w.title ? w.title_original : null, lang === 'ru' && w.title_ru && w.title_ru !== w.title && w.title_ru !== w.title_original ? w.title_ru : null].filter(Boolean).join(' · ');
  return [
    alt ? h('p', { class: 'detail-alt narrow-only' }, alt) : null,
    h('div', { class: 'detail-top' }, h('h3', {}, (() => { const main = r.votes.filter((v) => v.type !== 'hm'); const g = new Set(main.map((v) => v.group)); return T.votesHead(g.size, main.length, new Set(r.votes.filter((v) => v.type === 'hm' && !g.has(v.group)).map((v) => v.group)).size); })()),
      h('span', { class: 'detail-actions' },
        // Карточка того же тайтла в трекере epishelf (мини-приложение Telegram): оттуда его добавляют к себе.
        w.tmdb ? h('a', { class: 'copy track', href: `https://t.me/epishelf_bot?startapp=${w.tmdb.type === 'movie' ? 'm' : 'show'}_${w.tmdb.id}`, target: '_blank', rel: 'noopener', title: T.trackTitle }, T.track) : null,
        h('button', { type: 'button', class: 'copy', onclick: () => share(id) }, T.copy))),
    h('div', { class: 'detail-scroll', tabindex: r.votes.length > 10 ? '0' : null },
      h('table', { class: 'ballot-table' },
        h('thead', {}, h('tr', {}, h('th', { class: 'c-mark' }), h('th', { class: 'c-src' }, T.th[0]), h('th', {}, T.th[1]), series ? h('th', { class: 'c-season' }, T.th[2]) : null, h('th', { class: 'c-pts' }, T.th[3]))),
        h('tbody', {}, r.votes.map((v) => {
          const href = safeUrl(v.url);
          return h('tr', {}, h('td', { class: 'c-mark' }, mark(v)),
            h('td', { class: 'c-src' }, href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, v.source) : v.source),
            h('td', {}, posText(v), v.author ? h('span', { class: 'muted' }, ` · ${v.author}`) : null),
            series ? h('td', { class: 'c-season' }, v.season ?? '—') : null,
            h('td', { class: 'c-pts' }, v.points > 0 ? num(v.points) : '—', v.points > 0 && v.split > 1 ? h('span', { class: 'split', title: T.splitTitle(v.split) }, `${num(v.points * v.split)} ÷ ${v.split}`) : null));
        })))),
  ];
}

function row(r, { tied = false, mention = false, index = 0 } = {}) {
  const id = idOf(r);
  const w = r.work;
  const isOpen = state.open.has(id);
  // Одна отметка на издание: у издания с несколькими личными списками берётся самое высокое место.
  const best = new Map();
  for (const v of r.votes) {
    const cur = best.get(v.group);
    if (!cur || CATS.indexOf(catOf(v)) < CATS.indexOf(catOf(cur))) best.set(v.group, v);
  }
  const sorted = [...best.values()].sort((a, b) => CATS.indexOf(catOf(a)) - CATS.indexOf(catOf(b)));
  // «N из M» — издания, включившие тайтл в основной список (это же число решает спор при равных очках).
  // Издания, давшие только почётное упоминание, считаются отдельно: очков они не приносят.
  const inList = new Set(r.votes.filter((v) => v.type !== 'hm').map((v) => v.group));
  const pubs = inList.size;
  const mentionsOnly = new Set(r.votes.filter((v) => v.type === 'hm' && !inList.has(v.group)).map((v) => v.group)).size;
  const unit = T.unit[state.method];
  const original = w.title_original && w.title_original !== w.title ? w.title_original : null;
  const ruTitle = lang === 'ru' && w.language && w.language !== 'en' && w.title_ru && w.title_ru !== w.title && w.title_ru !== original ? w.title_ru : null;
  const seasons = [...new Set(r.votes.map((v) => v.season).filter((x) => Number.isInteger(x) && x > 1))].sort((a, b) => a - b);
  const when = seasons.length === 1 ? T.season(seasons[0]) : w.year && w.year < YEAR && w.kind === 'series' ? T.since(w.year) : w.year;
  const where = w.countries?.length ? w.countries.slice(0, 3).join(', ') : null;
  const meta = [original, ruTitle, when, w.countries?.length ? w.countries.join(', ') : null].filter(Boolean).join(' · ');
  const metaShort = [when, where, pubs ? T.pubsShort(pubs) : T.mentionsShort(mentionsOnly)].filter(Boolean).join(' · ');
  const detail = h('div', { class: 'detail', id: `detail-${id}`, hidden: !isOpen }, isOpen ? details(r) : null);
  const placeholder = () => h('span', { class: 'poster missing', 'aria-hidden': 'true' });
  const poster = w.poster
    ? h('img', { class: 'poster', src: `${POSTER}${w.poster}`, alt: '', loading: 'lazy', decoding: 'async', width: 36, height: 54, onerror: (e) => e.target.replaceWith(placeholder()) })
    : placeholder();
  const btn = h('button', {
    type: 'button', class: 'row-toggle', 'aria-expanded': String(isOpen), 'aria-controls': `detail-${id}`,
    'aria-label': `${mention ? '' : `${T.rank} ${r.place}. `}${w.title}. ${mention ? '' : `${num(r.score)} ${unit}. `}${T.publications(pubs)}. ${voteSummary(r.votes)}`,
    onclick: () => {
      const open = !state.open.has(id);
      if (open) state.open.add(id); else state.open.delete(id);
      btn.setAttribute('aria-expanded', String(open));
      detail.hidden = !open;
      detail.replaceChildren(...(open ? details(r).filter(Boolean) : []));
    },
  },
    h('span', { class: 'rank-no', 'aria-hidden': 'true' }, mention ? '' : r.place),
    poster,
    h('span', { class: 'title-block' }, h('span', { class: 'title-name' }, w.title), meta ? h('span', { class: 'meta wide-only' }, meta) : null, h('span', { class: 'meta narrow-only' }, metaShort)),
    h('span', { class: 'vote-cell', 'aria-hidden': 'true' }, h('span', { class: 'vote-count' }, pubs ? [pubs, h('span', { class: 'vote-of' }, T.ofTotal(state.data?.groups ?? pubs))] : h('span', { class: 'vote-of' }, T.mentionsShort(mentionsOnly)),
      pubs && mentionsOnly ? h('span', { class: 'vote-extra' }, T.plusMentions(mentionsOnly)) : null), voteBar(sorted, state.data?.groups ?? pubs)),
    h('span', { class: 'score-num', 'aria-hidden': 'true' }, mention && r.score === 0 ? '—' : num(r.score)),
    h('span', { class: 'chevron', 'aria-hidden': 'true' }));
  return h('article', { class: `entry${tied ? ' tied' : ''}${mention ? ' mention' : ''}`, id }, btn, detail);
}

const colhead = () => h('div', { class: 'colhead', 'aria-hidden': 'true' }, h('span', {}, '№'), h('span', { class: 'head-title' }, T.colTitle),
  h('span', {}, T.colVotes), h('span', { class: 'head-score' }, T.colScore[state.method]), h('span', {}));

function status(kind) {
  if (kind === 'loading') {
    return h('div', { class: 'ledger skeleton', role: 'status', 'aria-label': T.status.loading },
      Array.from({ length: 4 }, () => h('div', { class: 'skeleton-row' }, h('i'), h('b'), h('span'))));
  }
  const [title, text, action] = T.status[kind];
  const act = { error: load, film: () => { setSection('series'); }, anime: () => { setSection('series'); }, empty: () => { state.slice = 'all'; state.query = ''; search.value = ''; sliceSel.value = 'all'; syncUrl(); draw(); search.focus(); } }[kind];
  return h('div', { class: 'status' }, h('h2', {}, title), h('p', {}, text), action && act ? h('button', { class: 'outline', type: 'button', onclick: act }, action) : null);
}

// ---------- отрисовка данных ----------

function matches(w) {
  return inSlice(w, state.slice) && (!state.query || `${w.title} ${w.title_original ?? ''} ${w.title_ru ?? ''} ${(w.aka ?? []).join(' ')}`.toLocaleLowerCase().includes(state.query));
}

function head(data) {
  h1.replaceChildren(`${T.h1[state.cat]} `, h('span', { class: 'h1-year' }, YEAR));
  document.title = `${T.h1[state.cat]} ${YEAR} | Streamingverse Score`;
  search.placeholder = T.searchPh[state.cat];
  tools.hidden = !data;
  counts.hidden = !data;
  aboutBtn.hidden = !data;
  if (!data) { aboutPanel.hidden = true; aboutBtn.setAttribute('aria-expanded', 'false'); return; }
  const inRanking = data.rows.filter((r) => r.score > 0).length;
  const onlyMentioned = data.rows.length - inRanking;
  const when = new Date(data.generated_at).toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const english = data.sources.filter((s) => s.language === 'en' && s.lists.some((l) => l.counted)).length;
  const word = T.statusWord[data.maturity];
  const strongNum = (label) => { const [n, ...words] = label.split(' '); return [h('strong', {}, n), ` ${words.join(' ')}`]; };
  const dot = () => h('span', { class: 'dot', 'aria-hidden': 'true' }, ' · ');
  counts.replaceChildren(
    h('p', { class: 'counts-main' }, word ? [h('strong', { class: 'status-word' }, word), dot()] : null, strongNum(T.lists(data.lists)), dot(), strongNum(T.publications(data.groups))),
    h('p', { class: 'counts-sub' }, T.inShort(inRanking), onlyMentioned > 0 ? [dot(), h('a', { href: '#mentions' }, T.mentionedMore(onlyMentioned))] : null,
      h('span', { class: 'wide-only' }, dot(), T.updatedShort(when))));
  aboutPanel.replaceChildren(
    h('p', {}, [T.coverage(data.lists, data.groups, data.maturity !== 'broad'), data.groups > 0 && english / data.groups > 0.7 ? T.mostlyEnglish : null, T.notice[data.maturity] ?? null].filter(Boolean).join(' ')),
    h('p', {}, T.updated(when)),
    h('p', { class: 'about-links' }, h('a', { href: `${pre}/methodology/` }, T.methodology), h('a', { href: '#sources' }, T.whoCounted), h('a', { href: `${pre}/sources/` }, T.allSources),
      h('a', { href: 'https://t.me/streamingverse', rel: 'noopener' }, 'Telegram')));
}

function draw() {
  const data = state.data;
  if (!data) return;
  head(data);
  const scored = data.rows.filter((r) => r.score > 0);
  const hmOnly = data.rows.filter((r) => r.score === 0);
  for (const o of sliceSel.options) o.textContent = o.value === 'all' ? T.s.all : `${T.s[o.value]} · ${scored.filter((r) => inSlice(r.work, o.value)).length}`;
  const visible = scored.filter((r) => matches(r.work));
  const ms = hmOnly.filter((r) => matches(r.work));
  const filtering = state.slice !== 'all' || state.query !== '';
  results.textContent = filtering ? T.found(visible.length, scored.length, state.query ? ms.length : 0) : '';
  results.hidden = !filtering;

  // Совпадение есть только среди тайтлов без очков: пустую заглушку не показываем, блок ниже поднимается к поиску.
  if (visible.length === 0 && ms.length > 0) content.replaceChildren();
  else if (visible.length === 0) content.replaceChildren(status('empty'));
  else {
    const size = new Map();
    for (const r of scored) size.set(r.place, (size.get(r.place) ?? 0) + 1);
    const ledger = h('div', { class: 'ledger' }, colhead());
    let last = null;
    visible.forEach((r, i) => {
      const n = size.get(r.place);
      if (r.place !== last && n > 1) {
        const shown = visible.filter((x) => x.place === r.place).length;
        ledger.append(h('div', { class: 'tie-head' }, shown === 1 ? T.tieOne(r.place, n - 1) : T.tie(r.place, n, num(r.score))));
      }
      ledger.append(row(r, { tied: n > 1, index: i }));
      last = r.place;
    });
    content.replaceChildren(ledger);
  }

  mentions.hidden = ms.length === 0;
  mentions.replaceChildren(...(ms.length ? [h('h2', {}, `${T.mentionsTitle} · ${ms.length}`), h('p', { class: 'subtext' }, T.mentionsSub),
    h('div', { class: 'ledger' }, colhead(), ms.map((r, i) => row(r, { mention: true, index: i })))] : []));

  sources.hidden = false;
  sources.replaceChildren(h('div', { class: 'below-head' }, h('h2', {}, `${T.sourcesTitle} · ${data.sources.length}`), h('a', { href: `${pre}/sources/` }, T.allSources)),
    h('div', { class: 'source-list' }, data.sources.flatMap((s) => s.lists.map((l) => {
      const href = safeUrl(l.url);
      return h('div', { class: 'source-row' },
        href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, s.name) : h('span', {}, s.name),
        h('span', {}, l.title, l.author ? ` · ${l.author}` : ''),
        h('span', {}, l.supplement ? T.mentionsOnly(l.mentions) : [l.rank_type === 'unranked' ? T.unranked(l.size) : T.ranked(l.size), l.excluded ? ` · ${T.excluded(l.excluded)}` : '', l.counted ? '' : ` · ${T.notCounted}`, l.verification === 'index' ? h('span', { class: 'via-index', title: T.byIndexTitle }, ` · ${T.byIndex}`) : null]));
    }))));
}

function showStatus(kind) {
  state.data = null;
  head(null);
  results.textContent = ''; results.hidden = true;
  mentions.hidden = true;
  sources.hidden = true;
  content.replaceChildren(status(kind));
}

async function share(id) {
  const u = new URL(location.href);
  u.hash = id;
  try {
    await navigator.clipboard.writeText(u.href);
    toast(T.copied);
  } catch {
    history.replaceState(null, '', u.href);
    toast(u.href);
  }
}

function openFromHash() {
  const id = location.hash.slice(1);
  if (!/^t\d+$/.test(id) || !state.data?.rows.some((r) => idOf(r) === id)) return;
  state.slice = 'all'; state.query = ''; search.value = ''; sliceSel.value = 'all';
  state.open.add(id);
  draw();
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
}

let seq = 0;
async function load() {
  syncUrl();
  const mine = ++seq;
  if (!state.data) { head(null); content.replaceChildren(status('loading')); }
  try {
    const res = await fetch(`/api/rankings/${YEAR}/${state.cat}?method=${encodeURIComponent(state.method)}`, { headers: { accept: 'application/json' } });
    if (mine !== seq) return;
    if (res.status === 404) return showStatus(state.cat);
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    if (mine !== seq) return;
    if (data.rows.length === 0) return showStatus(state.cat);
    state.data = data;
    draw();
  } catch {
    if (mine === seq) showStatus('error');
  }
}

frame();
load().then(openFromHash);
window.addEventListener('hashchange', openFromHash);
