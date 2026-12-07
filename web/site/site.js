// Публичный рейтинг. Данные — текущий снимок из /api/rankings; в DOM попадает только textContent.

const lang = document.documentElement.lang === 'en' ? 'en' : 'ru';
const YEAR = 2026;
const POSTER = 'https://image.tmdb.org/t/p/w154';
const METHODS = ['streamingverse-v1.0', 'mentions-v1', 'dftv-2026'];
const SLICES = ['all', 'foreign', 'anime', 'doc'];
const CATS = ['first', 'top', 'mid', 'low', 'unranked', 'hm'];

const RU = {
  skip: 'К рейтингу', series: 'Сериалы', film: 'Фильмы', section: 'Раздел', otherLang: 'EN', otherLangLabel: 'Switch to English',
  edition: `ИТОГОВЫЕ СПИСКИ / ${YEAR}`, h1: { series: 'Сериалы года', film: 'Фильмы года' }, subtitle: 'Сводный рейтинг по выбору критиков',
  lists: (n) => plural(n, 'список', 'списка', 'списков'), publications: (n) => plural(n, 'издание', 'издания', 'изданий'), titles: (n) => plural(n, 'тайтл', 'тайтла', 'тайтлов'),
  sourceJump: 'Все источники ↘',
  notice: { forming: 'Выборка пока мала: до 10 изданий места мало что значат.', preliminary: 'Рейтинг предварительный: списков ещё немного, места будут меняться.', growing: 'Выборка растёт: верх рейтинга уже устойчив, середина ещё подвижна.' },
  method: 'Методика', m: { 'streamingverse-v1.0': 'Score', 'mentions-v1': 'По числу списков', 'dftv-2026': 'Формула Damn Fine TV' },
  slice: 'Срез', s: { all: 'Все', foreign: 'Неанглоязычные', anime: 'Аниме', doc: 'Документальные' },
  searchLabel: 'Поиск', searchPh: { series: 'Название сериала', film: 'Название фильма' },
  ranking: 'Рейтинг', results: (a, b) => `${a} из ${plural(b, 'тайтла', 'тайтлов', 'тайтлов')}`, legend: 'Как читать голоса',
  labels: ['1-е место', '2–3-е', '4–10-е', '11–25-е и ниже', 'Без мест', 'Упоминание'],
  colTitle: 'Тайтл', colVotes: 'Голоса изданий', colScore: { 'streamingverse-v1.0': 'Score', 'mentions-v1': 'Списки', 'dftv-2026': 'DFTV' },
  unit: { 'streamingverse-v1.0': 'очки', 'mentions-v1': 'списков', 'dftv-2026': 'очки' },
  tie: (n) => `Общее место · ${plural(n, 'тайтл', 'тайтла', 'тайтлов')}`, rank: 'Место',
  votesHead: (n) => `Голоса изданий · ${n}`, copy: 'Ссылка на тайтл ↗', copied: 'Ссылка скопирована', copyPrompt: 'Скопируйте ссылку',
  th: ['Издание', 'Позиция', 'Сезон', 'Очки'],
  pos: { hm: 'Упоминание', un: (of) => `Без мест, ${of} поз.`, rank: (r, of) => `${r}-е из ${of}`, tie: (a, b, of) => `${a}–${b}-е из ${of}` },
  mentionsTitle: 'Только в упоминаниях', mentionsSub: 'Не входят в основной рейтинг.',
  sourcesTitle: 'Чьи списки учтены', ranked: (n) => `${n} с местами`, unranked: (n) => `${n} без мест`, notCounted: 'в зачёт идёт редакционный список',
  methodHeading: 'Как устроен рейтинг',
  methodText: 'Score суммирует очки за места в списках: первое даёт 10, десятое 1, места с 11-го по 25-е по 0,5. Список без мест делит те же очки поровну. У издания один голос, сколько бы списков оно ни выпустило. Почётные упоминания очков не добавляют; тайтлы только с упоминаниями вынесены отдельно. При равном результате место общее.',
  altText: 'По числу списков: количество изданий, включивших тайтл в основной список. Damn Fine TV: N + 1 − r для списков с местами, (N + 1) / 2 для списков без мест и 0,5 за упоминание.',
  footerText: 'Некоммерческий проект @streamingverse.',
  status: {
    error: ['Не удалось загрузить рейтинг', 'Повторите попытку.', 'Повторить'],
    film: ['Списков фильмов пока нет', 'Рейтинг появится, когда будет добавлен первый список.', 'К сериалам'],
    series: ['Списков сериалов пока нет', 'Рейтинг появится, когда будет добавлен первый список.', null],
    empty: ['Ничего не найдено', 'Попробуйте другой запрос или срез.', 'Сбросить фильтры'],
    loading: 'Загрузка рейтинга',
  },
};
const EN = {
  skip: 'Skip to ranking', series: 'TV shows', film: 'Films', section: 'Section', otherLang: 'RU', otherLangLabel: 'Переключить на русский',
  edition: `YEAR-END LISTS / ${YEAR}`, h1: { series: 'TV shows of the year', film: 'Films of the year' }, subtitle: 'An aggregate of critics’ year-end picks',
  lists: (n) => `${n} ${n === 1 ? 'list' : 'lists'}`, publications: (n) => `${n} ${n === 1 ? 'publication' : 'publications'}`, titles: (n) => `${n} ${n === 1 ? 'title' : 'titles'}`,
  sourceJump: 'All sources ↘',
  notice: { forming: 'Early sample: rankings are unstable with fewer than 10 publications.', preliminary: 'Preliminary ranking: there are few lists yet and places will move.', growing: 'The sample is growing: the top is stable, the middle still moves.' },
  method: 'Scoring method', m: { 'streamingverse-v1.0': 'Score', 'mentions-v1': 'By list count', 'dftv-2026': 'Damn Fine TV formula' },
  slice: 'Filter', s: { all: 'All', foreign: 'Non-English', anime: 'Anime', doc: 'Documentaries' },
  searchLabel: 'Search', searchPh: { series: 'Search TV shows', film: 'Search films' },
  ranking: 'Ranking', results: (a, b) => `${a} of ${b} ${b === 1 ? 'title' : 'titles'}`, legend: 'How to read votes',
  labels: ['1st place', '2nd–3rd', '4th–10th', '11th–25th and below', 'Unranked', 'Mention'],
  colTitle: 'Title', colVotes: 'Publication votes', colScore: { 'streamingverse-v1.0': 'Score', 'mentions-v1': 'Lists', 'dftv-2026': 'DFTV' },
  unit: { 'streamingverse-v1.0': 'pts', 'mentions-v1': 'lists', 'dftv-2026': 'pts' },
  tie: (n) => `Shared rank · ${n} titles`, rank: 'Rank',
  votesHead: (n) => `Publication votes · ${n}`, copy: 'Link to title ↗', copied: 'Link copied', copyPrompt: 'Copy this link',
  th: ['Publication', 'Placement', 'Season', 'Points'],
  pos: { hm: 'Honorable mention', un: (of) => `Unranked, ${of} titles`, rank: (r, of) => `#${r} of ${of}`, tie: (a, b, of) => `#${a}–${b} of ${of}` },
  mentionsTitle: 'Honorable mentions only', mentionsSub: 'Excluded from the main ranking.',
  sourcesTitle: 'Included publications', ranked: (n) => `${n} ranked`, unranked: (n) => `${n} unranked`, notCounted: "the outlet's editorial list is the one counted",
  methodHeading: 'How the ranking works',
  methodText: 'Score sums points for list placements: first earns 10, tenth earns 1, places 11 to 25 earn 0.5 each. An unranked list splits the same points evenly. A publication has one vote, however many lists it publishes. Honorable mentions add no points; mention-only titles are listed separately. Equal results share a rank.',
  altText: 'By list count: the number of publications that put the title on their main list. Damn Fine TV: N + 1 − r for ranked lists, (N + 1) / 2 for unranked lists and 0.5 for an honorable mention.',
  footerText: 'A non-commercial project by @streamingverse.',
  status: {
    error: ['Could not load ranking', 'Please try again.', 'Retry'],
    film: ['No film lists yet', 'The ranking will appear after the first list is added.', 'View TV shows'],
    series: ['No TV lists yet', 'The ranking will appear after the first list is added.', null],
    empty: ['No results', 'Try a different query or filter.', 'Clear filters'],
    loading: 'Loading ranking',
  },
};
const T = lang === 'ru' ? RU : EN;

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
  cat: qs.get('c') === 'film' ? 'film' : 'series',
  method: METHODS.includes(qs.get('m')) ? qs.get('m') : METHODS[0],
  slice: SLICES.includes(qs.get('f')) ? qs.get('f') : 'all',
  query: '',
  open: new Set(),
  data: null,
};
function query() {
  const p = new URLSearchParams();
  if (state.cat !== 'series') p.set('c', state.cat);
  if (state.method !== METHODS[0]) p.set('m', state.method);
  if (state.slice !== 'all') p.set('f', state.slice);
  const q = p.toString();
  return q ? `?${q}` : '';
}
function syncUrl() {
  history.replaceState(null, '', `${location.pathname}${query()}${location.hash}`);
  langLink.href = `${lang === 'ru' ? '/en/' : '/'}${query()}`;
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
const voteSummary = (votes) => CATS.map((c, i) => [votes.filter((v) => catOf(v) === c).length, T.labels[i]]).filter((x) => x[0]).map((x) => `${x[1]}: ${x[0]}`).join('; ');

// ---------- каркас ----------

const app = document.getElementById('app');
const h1 = h('h1', { id: 'page-title' });
const counts = h('div', { class: 'snapshot-counts' });
const updated = h('p', { class: 'updated' });
const notice = h('div', { class: 'notice', hidden: true }, h('span', { class: 'notice-indicator', 'aria-hidden': 'true' }, 'i'), h('p', {}));
const results = h('span', { class: 'results', 'aria-live': 'polite' });
const content = h('div', { id: 'rank-content', 'aria-live': 'polite' });
const mentions = h('section', { id: 'mentions', class: 'below', hidden: true });
const sources = h('section', { id: 'sources', class: 'below', hidden: true });
const search = h('input', { type: 'search', id: 'search', autocomplete: 'off', oninput: () => { state.query = search.value.trim().toLocaleLowerCase(); draw(); } });
const methodSel = h('select', { id: 'method', onchange: () => { state.method = methodSel.value; load(); } }, METHODS.map((m) => h('option', { value: m }, T.m[m])));
const sliceSel = h('select', { id: 'slice', onchange: () => { state.slice = sliceSel.value; syncUrl(); draw(); } }, SLICES.map((s) => h('option', { value: s }, T.s[s])));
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
  state.cat = cat; state.slice = 'all'; state.query = ''; search.value = ''; sliceSel.value = 'all';
  state.data = null; state.open.clear();
  sectionInputs[cat].checked = true;
  load();
}

function frame() {
  const brand = () => [h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), h('span', {}, 'streamingverse', h('span', { class: 'brand-score' }, '/score'))];
  const sec = (cat) => {
    sectionInputs[cat] = h('input', { type: 'radio', name: 'section', value: cat, checked: state.cat === cat, onchange: () => setSection(cat) });
    return h('label', {}, sectionInputs[cat], T[cat]);
  };
  methodSel.value = state.method;
  sliceSel.value = state.slice;
  app.replaceChildren(
    h('header', { class: 'top' }, h('div', { class: 'shell top-inner' },
      h('a', { class: 'brand', href: lang === 'ru' ? '/' : '/en/', 'aria-label': 'Streamingverse Score' }, brand()),
      h('nav', { class: 'sections', 'aria-label': T.section }, sec('series'), sec('film')),
      h('div', { class: 'top-links' },
        h('a', { class: 'channel', href: 'https://t.me/streamingverse', rel: 'noopener', 'aria-label': 'Telegram @streamingverse' }, 'Telegram ', h('span', { 'aria-hidden': 'true' }, '↗')),
        langLink))),
    h('main', { class: 'shell' },
      h('section', { class: 'intro', 'aria-labelledby': 'page-title' },
        h('div', { class: 'intro-main' },
          h('p', { class: 'eyebrow' }, h('span', { class: 'live-dot' }), h('span', {}, T.edition)), h1, h('p', { class: 'subtitle' }, T.subtitle)),
        h('div', { class: 'snapshot' }, counts, updated, h('a', { href: '#sources', class: 'source-jump' }, T.sourceJump))),
      notice,
      h('section', { class: 'workspace', 'aria-label': T.ranking },
        h('div', { class: 'controls' },
          h('div', { class: 'control' }, h('label', { for: 'method' }, T.method), methodSel),
          h('div', { class: 'control' }, h('label', { for: 'slice' }, T.slice), sliceSel),
          h('div', { class: 'control search-control' }, h('label', { for: 'search' }, T.searchLabel),
            h('div', { class: 'search-wrap' }, h('span', { class: 'search-icon', 'aria-hidden': 'true' }), search))),
        h('div', { class: 'rank-toolbar' },
          h('h2', { id: 'ranking', tabindex: '-1' }, T.ranking), results,
          h('details', { class: 'legend-details', open: true }, h('summary', {}, T.legend),
            h('div', { class: 'legend' }, CATS.map((c, i) => h('span', { class: 'legend-item' }, h('span', { class: `mark ${c}`, 'aria-hidden': 'true' }), T.labels[i]))))),
        content),
      mentions, sources,
      h('footer', { class: 'footer' },
        h('div', {}, h('h2', {}, T.methodHeading), h('p', {}, T.methodText), h('p', {}, T.altText)),
        h('div', {}, h('a', { class: 'brand footer-brand', href: 'https://t.me/streamingverse', rel: 'noopener' }, 'streamingverse', h('span', { class: 'brand-score' }, '/score')),
          h('p', {}, T.footerText), h('p', { lang: 'en' }, 'This product uses the TMDB API but is not endorsed or certified by TMDB.'),
          h('a', { href: 'https://www.themoviedb.org/', target: '_blank', rel: 'noopener noreferrer' }, 'TMDB ↗')))),
    toastEl);
}

// ---------- строки ----------

const idOf = (r) => `t${r.work.id}`;

function details(r) {
  const id = idOf(r);
  return [
    h('div', { class: 'detail-top' }, h('h3', {}, T.votesHead(r.votes.length)),
      h('button', { type: 'button', class: 'copy', onclick: () => share(id) }, T.copy)),
    h('div', { class: 'detail-scroll', tabindex: r.votes.length > 10 ? '0' : null },
      h('table', { class: 'ballot-table' },
        h('thead', {}, h('tr', {}, h('th', {}, h('span', { 'aria-hidden': 'true' }, '·')), T.th.map((x) => h('th', {}, x)))),
        h('tbody', {}, r.votes.map((v) => {
          const href = safeUrl(v.url);
          return h('tr', {}, h('td', {}, mark(v)),
            h('td', {}, href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, v.source, '\u00a0', h('span', { 'aria-hidden': 'true' }, '↗')) : v.source),
            h('td', {}, posText(v), v.author ? h('span', { class: 'muted' }, ` · ${v.author}`) : null),
            h('td', {}, v.season ?? '—'), h('td', {}, v.points > 0 ? num(v.points) : '—'));
        })))),
  ];
}

function row(r, { tied = false, mention = false, index = 0 } = {}) {
  const id = idOf(r);
  const w = r.work;
  const isOpen = state.open.has(id);
  const sorted = [...r.votes].sort((a, b) => CATS.indexOf(catOf(a)) - CATS.indexOf(catOf(b)));
  const pubs = new Set(r.votes.map((v) => v.group)).size;
  const unit = T.unit[state.method];
  const meta = [w.year, w.countries?.length ? w.countries.join(', ') : null].filter(Boolean).join(' · ');
  const original = w.title_original && w.title_original !== w.title ? w.title_original : null;
  const ruTitle = lang === 'ru' && w.language && w.language !== 'en' && w.title_ru && w.title_ru !== w.title && w.title_ru !== original ? w.title_ru : null;
  const detail = h('div', { class: 'detail', id: `detail-${id}`, hidden: !isOpen }, isOpen ? details(r) : null);
  const placeholder = () => h('span', { class: `poster ${w.poster ? `p${(index % 6) + 1}` : 'missing'}`, 'aria-hidden': 'true' }, w.poster ? '' : '—');
  const poster = w.poster
    ? h('img', { class: 'poster', src: `${POSTER}${w.poster}`, alt: '', loading: 'lazy', decoding: 'async', width: 48, height: 72, onerror: (e) => e.target.replaceWith(placeholder()) })
    : placeholder();
  const btn = h('button', {
    type: 'button', class: `row-toggle${r.votes.length > 20 ? ' dense' : ''}`, 'aria-expanded': String(isOpen), 'aria-controls': `detail-${id}`,
    'aria-label': `${mention ? '' : `${T.rank} ${r.place}. `}${w.title}. ${mention ? '' : `${num(r.score)} ${unit}. `}${T.publications(pubs)}. ${voteSummary(r.votes)}`,
    onclick: () => {
      const open = !state.open.has(id);
      if (open) state.open.add(id); else state.open.delete(id);
      btn.setAttribute('aria-expanded', String(open));
      detail.hidden = !open;
      detail.replaceChildren(...(open ? details(r) : []));
    },
  },
    h('span', { class: 'rank-no', 'aria-hidden': 'true' }, mention ? '—' : r.place),
    poster,
    h('span', { class: 'title-block' }, h('span', { class: 'title-name' }, w.title),
      original ? h('span', { class: 'original' }, original) : null, ruTitle ? h('span', { class: 'original' }, ruTitle) : null,
      meta ? h('span', { class: 'meta' }, meta) : null),
    h('span', { class: 'vote-cell' }, h('span', { class: 'votes', 'aria-hidden': 'true' }, sorted.map(mark)), h('span', { class: 'vote-caption' }, T.publications(pubs))),
    h('span', { class: 'score-cell' }, h('span', { class: 'score-num' }, mention && r.score === 0 ? '—' : num(r.score)), h('span', { class: 'score-unit' }, unit)),
    h('span', { class: 'chevron', 'aria-hidden': 'true' }));
  return h('article', { class: `entry${tied ? ' tied' : ''}`, id }, btn, detail);
}

const colhead = () => h('div', { class: 'colhead', 'aria-hidden': 'true' }, h('span', {}, '№'), h('span', { class: 'head-title' }, T.colTitle),
  h('span', {}, T.colVotes), h('span', { class: 'head-score' }, T.colScore[state.method]), h('span', {}));

function status(kind) {
  if (kind === 'loading') {
    return h('div', { class: 'ledger skeleton', role: 'status', 'aria-label': T.status.loading },
      Array.from({ length: 4 }, () => h('div', { class: 'skeleton-row' }, h('i'), h('b'), h('span'))));
  }
  const [title, text, action] = T.status[kind];
  const act = { error: load, film: () => { setSection('series'); }, empty: () => { state.slice = 'all'; state.query = ''; search.value = ''; sliceSel.value = 'all'; syncUrl(); draw(); search.focus(); } }[kind];
  return h('div', { class: 'status' }, h('h2', {}, title), h('p', {}, text), action && act ? h('button', { class: 'outline', type: 'button', onclick: act }, action) : null);
}

// ---------- отрисовка данных ----------

function matches(w) {
  const bySlice = state.slice === 'all' || (state.slice === 'foreign' && w.language && w.language !== 'en') || (state.slice === 'anime' && w.anime) || (state.slice === 'doc' && w.documentary);
  return bySlice && (!state.query || `${w.title} ${w.title_original ?? ''} ${w.title_ru ?? ''}`.toLocaleLowerCase().includes(state.query));
}

function head(data) {
  h1.replaceChildren(T.h1[state.cat], h('span', { class: 'period' }, '.'));
  document.title = `${T.h1[state.cat]} ${YEAR} | Streamingverse Score`;
  search.placeholder = T.searchPh[state.cat];
  const cell = (n, label) => { const [, ...words] = label.split(' '); return h('div', {}, h('strong', {}, n), h('span', {}, words.join(' '))); };
  const scoredCount = data ? data.rows.length : 0;
  counts.replaceChildren(cell(data?.lists ?? 0, T.lists(data?.lists ?? 0)), cell(data?.groups ?? 0, T.publications(data?.groups ?? 0)), cell(scoredCount, T.titles(scoredCount)));
  updated.textContent = data ? new Date(data.generated_at).toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) : '';
  const note = data ? T.notice[data.maturity] : null;
  notice.hidden = !note;
  notice.lastChild.textContent = note ?? '';
}

function draw() {
  const data = state.data;
  if (!data) return;
  head(data);
  const scored = data.rows.filter((r) => r.score > 0);
  const hmOnly = data.rows.filter((r) => r.score === 0);
  const visible = scored.filter((r) => matches(r.work));
  results.textContent = T.results(visible.length, scored.length);

  if (visible.length === 0) content.replaceChildren(status('empty'));
  else {
    const size = new Map();
    for (const r of scored) size.set(r.place, (size.get(r.place) ?? 0) + 1);
    const ledger = h('div', { class: 'ledger' }, colhead());
    let last = null;
    visible.forEach((r, i) => {
      const n = size.get(r.place);
      if (r.place !== last && n > 1) {
        ledger.append(h('div', { class: 'tie-head' }, h('strong', {}, r.place), h('span', {}, T.tie(n)), h('span', { class: 'tie-score' }, `${num(r.score)} ${T.unit[state.method]}`)));
      }
      ledger.append(row(r, { tied: n > 1, index: i }));
      last = r.place;
    });
    content.replaceChildren(ledger);
  }

  const ms = hmOnly.filter((r) => matches(r.work));
  mentions.hidden = ms.length === 0;
  mentions.replaceChildren(...(ms.length ? [h('h2', {}, `${T.mentionsTitle} · ${ms.length}`), h('p', { class: 'subtext' }, T.mentionsSub),
    h('div', { class: 'ledger' }, colhead(), ms.map((r, i) => row(r, { mention: true, index: i })))] : []));

  sources.hidden = false;
  sources.replaceChildren(h('h2', {}, `${T.sourcesTitle} · ${data.sources.length}`),
    h('div', { class: 'source-list' }, data.sources.flatMap((s) => s.lists.map((l) => {
      const href = safeUrl(l.url);
      return h('div', { class: 'source-row' },
        href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, s.name, '\u00a0↗') : h('span', {}, s.name),
        h('span', {}, l.title, l.author ? ` · ${l.author}` : ''),
        h('span', {}, l.rank_type === 'unranked' ? T.unranked(l.size) : T.ranked(l.size), l.counted ? '' : ` · ${T.notCounted}`));
    }))));
}

function showStatus(kind) {
  state.data = null;
  head(null);
  results.textContent = '';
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
