// Закрытая часть: очередь импорта и списки в зачёте. Без фреймворка; данные в DOM — только textContent.

const app = document.getElementById('app');

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = Boolean(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

class ApiError extends Error {
  constructor(status, body) {
    super(body?.message ?? `ошибка ${status}`);
    this.status = status;
    this.code = body?.error ?? null;
  }
}

async function api(method, path, body) {
  const res = await fetch(`/admin/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* не JSON */ }
  if (!res.ok || !data?.ok) {
    if (res.status === 401 && path !== '/login') { showLogin(); }
    throw new ApiError(res.status, data);
  }
  return data;
}

const state = { tab: 'queue', session: null, groups: [] };
const msg = (kind, text) => h('div', { class: `msg ${kind}`, role: kind === 'bad' ? 'alert' : 'status' }, text);
const fmtDate = (s) => new Date(s).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; } };
const extLink = (u, text) => { const href = safeUrl(u); return href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text ?? href) : h('span', {}, text ?? u); };

// ---------- вход ----------

function showLogin(error) {
  const input = h('input', { type: 'password', name: 'secret', autocomplete: 'current-password', required: true, 'aria-label': 'Секрет' });
  const btn = h('button', { class: 'primary', type: 'submit' }, 'Войти');
  const form = h('form', { class: 'card login', onsubmit: async (e) => {
    e.preventDefault();
    btn.disabled = true;
    try { await api('POST', '/login', { secret: input.value }); await start(); }
    catch (err) { showLogin(err.message); }
  } },
    h('h1', {}, 'Streamingverse Score'),
    h('p', { class: 'muted' }, 'Закрытая часть: очередь списков.'),
    error ? msg('bad', error) : null,
    h('div', { class: 'row' }, h('label', { class: 'grow' }, 'Секрет', input), btn));
  app.replaceChildren(form);
  input.focus();
}

// ---------- каркас ----------

function shell(...content) {
  const tab = (id, label) => h('button', { class: `tab${state.tab === id ? ' on' : ''}`, onclick: () => { state.tab = id; render(); } }, label);
  app.replaceChildren(
    h('div', { class: 'bar' },
      h('h1', {}, 'Streamingverse Score'),
      tab('queue', 'Очередь'), tab('lists', 'В зачёте'),
      h('span', { class: 'grow' }),
      h('button', { onclick: async () => { try { await api('POST', '/logout'); } catch { /* уже вышли */ } showLogin(); } }, 'Выйти')),
    ...content.flat().filter((c) => c !== null && c !== undefined && c !== false));
}

async function render() {
  clearTimeout(pollTimer);
  try {
    if (state.tab === 'lists') return await renderLists();
    return await renderQueue();
  } catch (err) {
    if (err.status !== 401) shell(msg('bad', err.message));
  }
}

// ---------- очередь ----------

const LEVELS = { green: 'можно в зачёт', yellow: 'проверить подсказки', red: 'нужно открыть' };
let pollTimer = null;

async function renderQueue(note) {
  clearTimeout(pollTimer);
  const { drafts, batch } = await api('GET', '/drafts');
  const urls = h('textarea', { class: 'urls', rows: 3, required: true, placeholder: 'https://…\nМожно несколько адресов, по одному в строке.', 'aria-label': 'Адреса материалов' });
  const text = h('textarea', { placeholder: 'Текст материала целиком: для страниц с подпиской, галерей и всего, что не загрузилось по адресу.' });
  const textWrap = h('div', { hidden: true }, h('p', { class: 'small muted' }, 'Текст можно вставить только для одного адреса. Адрес всё равно нужен: он станет ссылкой на первоисточник.'), text);
  const btn = h('button', { class: 'primary', type: 'submit', disabled: !state.session.import_enabled || batch.running }, 'Разобрать');
  const status = h('div');
  const form = h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault();
    const list = [...new Set(urls.value.split(/\s+/).map((x) => x.trim()).filter(Boolean))];
    if (list.length === 0) return;
    btn.disabled = true;
    try {
      if (list.length > 1) {
        if (!textWrap.hidden && text.value.trim()) throw new Error('Текст можно вставить только для одного адреса.');
        await api('POST', '/drafts/batch', { urls: list });
        await renderQueue();
        return;
      }
      status.replaceChildren(msg('warn', 'Загружаю страницу и разбираю список. Обычно это 20–60 секунд.'));
      const r = await api('POST', '/drafts', { url: list[0], text: textWrap.hidden ? undefined : text.value });
      await renderDraft(r.id, r.duplicate ? 'Этот материал уже был разобран: открыт существующий черновик.' : null);
    } catch (err) {
      btn.disabled = false;
      status.replaceChildren(msg('bad', err.message),
        err.code?.startsWith('fetch_') ? h('p', { class: 'small' }, 'Если страница за подпиской или не отдаётся роботам, вставьте текст материала вручную.') : null);
      if (err.code?.startsWith('fetch_')) textWrap.hidden = false;
    }
  } },
    h('h2', {}, 'Новые списки'),
    h('div', { class: 'row' }, h('label', { class: 'grow' }, 'Адреса материалов', urls), btn,
      h('button', { type: 'button', onclick: () => { textWrap.hidden = !textWrap.hidden; } }, 'Вставить текст')),
    textWrap, status,
    state.session.import_enabled ? null : msg('warn', 'Импорт выключен: в переменных сервиса нет ANTHROPIC_API_KEY.'),
    state.session.tmdb_enabled ? null : msg('warn', 'TMDB не настроен: произведения придётся добавлять вручную.'));

  // пачка: пока идёт — обновляем очередь; когда закончилась — показываем, что не разобралось
  let batchBox = null;
  if (batch.running) {
    batchBox = msg('warn', `Разбираю пачку: готово ${batch.done} из ${batch.total}. Страница обновляется сама, черновики появляются ниже.`);
    const tick = () => { pollTimer = setTimeout(() => {
      if (!urls.isConnected) return;
      if (urls.value.trim() || !textWrap.hidden) { tick(); return; }
      renderQueue().catch(() => {});
    }, 5000); };
    tick();
  } else if (batch.failed.length > 0) {
    batchBox = h('div', { class: 'msg bad' }, `Из последней пачки не разобралось: ${batch.failed.length} из ${batch.total}.`,
      h('ul', {}, batch.failed.map((f) => h('li', {}, extLink(f.url), ` — ${f.message}`))));
  }

  const order = { green: 0, yellow: 1, red: 2 };
  const sorted = [...drafts].sort((a, b) => order[a.triage.level] - order[b.triage.level]);
  const green = sorted.filter((d) => d.triage.level === 'green');
  const approveClean = async (d) => api('POST', `/drafts/${d.id}/approve-clean`, {});

  const items = sorted.map((d) => {
    const t = d.triage;
    const why = t.level === 'red' ? t.reasons.join('; ') : t.level === 'yellow' ? t.notes.join('; ') : `все позиции сопоставлены, группа: ${t.group_name}`;
    const quick = t.level === 'green' ? h('button', { class: 'primary', onclick: async () => {
      quick.disabled = true;
      try { const r = await approveClean(d); await renderQueue(`«${d.page_title ?? d.canonical_url}»: в зачёт ушло списков: ${r.lists.length}.`); }
      catch (err) { await renderQueue().catch(() => {}); shellNote(err.message); }
    } }, 'В зачёт') : null;
    return h('div', { class: `card draft ${t.level}` },
      h('span', { class: `light ${t.level}`, role: 'img', 'aria-label': LEVELS[t.level] }),
      h('div', { class: 'grow' },
        h('button', { class: 'link draft-item', onclick: () => renderDraft(d.id) }, h('b', {}, d.page_title ?? d.canonical_url)),
        h('div', { class: 'small muted' }, `${d.site_name ?? new URL(d.canonical_url).hostname} · списков: ${d.lists_count} · ${fmtDate(d.created_at)}`),
        h('div', { class: 'small' }, h('b', {}, LEVELS[t.level]), `: ${why}`)),
      quick ?? h('button', { onclick: () => renderDraft(d.id) }, 'Открыть'));
  });

  const allBtn = green.length > 1 ? h('button', { onclick: async () => {
    allBtn.disabled = true;
    let ok = 0; const failed = [];
    for (const d of green) { try { await approveClean(d); ok += 1; } catch (err) { failed.push(`${d.page_title ?? d.canonical_url}: ${err.message}`); } }
    await renderQueue(`Подтверждено черновиков: ${ok}.${failed.length ? ` Не прошли: ${failed.join(' | ')}` : ''}`);
  } }, `Все зелёные в зачёт (${green.length})`) : null;

  shell(note ? msg('ok', note) : null, form, batchBox,
    h('div', { class: 'row' }, h('h2', {}, `Ждут решения: ${drafts.length}`), allBtn),
    drafts.length ? items : h('p', { class: 'muted' }, 'Очередь пуста.'));
}
function shellNote(text) { app.querySelector('.bar')?.after(msg('bad', text)); }

// ---------- черновик ----------

const CHECK_LABELS = {
  has_entries: 'мало позиций', declared_size: 'число позиций не сходится с заявленным', titles_in_source: 'названия не найдены в тексте',
  no_duplicates: 'повторы', rank_sequence: 'дыры в нумерации', rank_type_consistent: 'тип списка под вопросом',
  category_known: 'категория не определена', year_known: 'год не определён', author_known: 'нет автора', page_complete: 'страница неполная',
};

function workLabel(w) {
  const title = w.title_en ?? w.title_original ?? w.title ?? '?';
  const bits = [w.year ?? '?', w.original_language ?? null, w.seasons ? `сезонов: ${w.seasons}` : null, w.in_window === false ? 'вне окна' : null].filter(Boolean);
  return `${title} (${bits.join(', ')})${w.tmdb_id ? ` · tmdb ${w.tmdb_type}/${w.tmdb_id}` : ''}`;
}
const workKey = (w) => (w.work_id ? `id:${w.work_id}` : `${w.tmdb_type}:${w.tmdb_id}`);

function entryModel(e) {
  const m = e.match ?? { status: 'unmatched', candidates: [] };
  const options = new Map();
  const add = (w) => { if (w && (w.work_id || w.tmdb_id)) options.set(workKey(w), w); };
  if (m.work) add(m.work);
  for (const c of m.candidates ?? []) add(c);
  let chosen = null;
  if (m.status === 'auto' && m.work) chosen = workKey(m.work);
  else if (m.status === 'ambiguous' && m.suggested) {
    const s = (m.candidates ?? []).find((c) => c.tmdb_id === m.suggested);
    if (s) chosen = workKey(s);
  }
  return { raw_title: e.raw_title, entry_type: e.entry_type, rank: e.source_rank ?? null, season_number: e.season_number ?? null,
    status: m.status, reason: m.reason ?? null, options, chosen, removed: false };
}

async function renderDraft(id, note) {
  clearTimeout(pollTimer);
  const [{ draft, triage }, { groups }] = await Promise.all([api('GET', `/drafts/${id}`), api('GET', '/groups')]);
  state.groups = groups;
  const p = draft.payload;
  const host = (() => { try { return new URL(draft.canonical_url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const site = (p.page?.site_name ?? '').toLowerCase();

  // --- группа: одна на материал ---
  const guess = groups.find((g) => String(g.id) === String(triage?.group_id)) ?? groups.find((g) => site && g.name.toLowerCase() === site) ?? null;
  const groupSel = h('select', { 'aria-label': 'Группа' });
  const fillGroups = (selected) => {
    groupSel.replaceChildren(h('option', { value: '' }, '— выберите —'),
      ...state.groups.map((g) => h('option', { value: g.id, selected: String(g.id) === String(selected) }, `${g.name} · ${g.kind}${g.market ? ` · ${g.market}` : ''}`)));
  };
  fillGroups(guess?.id ?? '');
  const gName = h('input', { value: p.page?.site_name ?? host, 'aria-label': 'Название группы' });
  const gKind = h('select', {}, h('option', { value: 'outlet' }, 'издание'), h('option', { value: 'critic' }, 'независимый критик'), h('option', { value: 'poll' }, 'опрос'));
  const gMarket = h('input', { placeholder: 'US', maxlength: 2, size: 3 });
  const gLang = h('input', { placeholder: 'en', maxlength: 3, size: 3, value: (p.page?.lang ?? '').slice(0, 2) });
  const gStatus = h('span', { class: 'small' });
  const groupForm = h('div', { class: 'row', hidden: true },
    h('label', { class: 'grow' }, 'Название', gName), h('label', {}, 'Тип', gKind), h('label', {}, 'Рынок', gMarket), h('label', {}, 'Язык', gLang),
    h('button', { type: 'button', onclick: async () => {
      try {
        const { group } = await api('POST', '/groups', { name: gName.value, kind: gKind.value, market: gMarket.value.trim().toUpperCase() || null, language: gLang.value.trim().toLowerCase() || null });
        state.groups = [...state.groups, group].sort((a, b) => a.name.localeCompare(b.name));
        fillGroups(group.id);
        groupForm.hidden = true;
        gStatus.textContent = '';
      } catch (err) { gStatus.textContent = err.message; }
    } }, 'Создать'), gStatus);

  // --- списки ---
  const lists = p.lists.map((l) => {
    const model = {
      include: ['film', 'series', 'anime'].includes(l.category),
      title: l.title, category: ['film', 'anime'].includes(l.category) ? l.category : 'series', ranking_year: l.ranking_year ?? new Date().getFullYear(),
      kind: l.kind, author: l.author ?? '', list_scope: 'general', order: l.rank_type === 'unranked' ? 'unranked' : 'ranked',
      checks: l.checks ?? {}, entries: l.entries.map(entryModel), numbering: l.numbered_by_rule ?? null,
    };
    const failed = Object.entries(model.checks).filter(([, c]) => !c.ok);
    const body = h('tbody');
    const counter = h('span', { class: 'small muted' });

    const drawRow = (e) => {
      const tr = h('tr');
      const sel = h('select', { 'aria-label': 'Произведение' });
      const fill = () => {
        sel.replaceChildren(
          h('option', { value: '' }, '— не выбрано —'),
          ...[...e.options].map(([k, w]) => h('option', { value: k, selected: e.chosen === k }, workLabel(w))),
          h('option', { value: 'manual', selected: e.chosen === 'manual' }, 'вручную, без TMDB'));
        tr.className = e.removed ? 'off' : !e.chosen ? 'miss' : e.status !== 'auto' && !e.touched ? 'flag' : '';
        refresh();
      };
      sel.addEventListener('change', () => { e.chosen = sel.value || null; e.touched = true; fill(); });

      const q = h('input', { value: e.raw_title, 'aria-label': 'Запрос к TMDB' });
      const res = h('div', { class: 'res' });
      const searchBox = h('div', { class: 'search', hidden: true }, q,
        h('button', { type: 'button', onclick: async () => {
          res.replaceChildren(h('span', { class: 'small muted' }, 'Ищу…'));
          try {
            // В списке аниме встречаются и сериалы, и фильмы: ищем оба типа, сериалы первыми.
            const types = model.category === 'anime' ? ['tv', 'movie'] : [model.category === 'series' ? 'tv' : 'movie'];
            const results = [];
            for (const t of types) {
              try { results.push(...(await api('GET', `/tmdb/search?type=${t}&y=${model.ranking_year}&q=${encodeURIComponent(q.value)}`)).results); }
              catch (err) { if (types.length === 1) throw err; }
            }
            res.replaceChildren(...(results.length ? results.map((w) => h('button', { type: 'button', class: 'link', onclick: () => {
              e.options.set(workKey(w), w); e.chosen = workKey(w); e.touched = true; searchBox.hidden = true; fill();
            } }, workLabel(w))) : [h('span', { class: 'small muted' }, 'Ничего не найдено. Можно вставить номер карточки TMDB или ссылку на неё.')]));
          } catch (err) { res.replaceChildren(h('span', { class: 'small' }, err.message)); }
        } }, 'Найти'), res);

      const rank = h('input', { type: 'number', min: 1, max: 1000, value: e.rank ?? '', 'aria-label': 'Место', onchange: () => { e.rank = rank.value === '' ? null : Number(rank.value); } });
      e.rankInput = rank;
      const type = h('select', { 'aria-label': 'Тип позиции', onchange: () => { e.entry_type = type.value; refresh(); } },
        h('option', { value: 'main', selected: e.entry_type === 'main' }, 'основная'), h('option', { value: 'hm', selected: e.entry_type === 'hm' }, 'упоминание'),
        h('option', { value: 'out', selected: e.entry_type === 'out', title: 'Не фильм и не сериал: место и размер списка сохраняются, очков нет' }, 'вне зачёта'));
      const title = h('input', { value: e.raw_title, 'aria-label': 'Название', onchange: () => { e.raw_title = title.value; if (!q.value) q.value = title.value; } });
      const season = h('input', { type: 'number', min: 0, max: 99, value: e.season_number ?? '', 'aria-label': 'Сезон', onchange: () => { e.season_number = season.value === '' ? null : Number(season.value); } });
      const rm = h('button', { type: 'button', class: 'danger', onclick: () => { e.removed = !e.removed; rm.textContent = e.removed ? 'вернуть' : 'убрать'; fill(); } }, 'убрать');

      tr.append(h('td', { class: 'n' }, rank), h('td', {}, type), h('td', { class: 't' }, title), h('td', { class: 's h' }, season),
        h('td', { class: 'w' }, sel, ' ', state.session.tmdb_enabled ? h('button', { type: 'button', class: 'link small', onclick: () => { searchBox.hidden = !searchBox.hidden; } }, 'искать') : null, searchBox),
        h('td', {}, rm));
      fill();
      return tr;
    };

    function refresh() {
      const live = model.entries.filter((e) => !e.removed);
      const missing = live.filter((e) => !e.chosen && e.entry_type !== 'out').length;
      const look = live.filter((e) => e.chosen && e.status !== 'auto' && !e.touched && e.entry_type !== 'out').length;
      counter.textContent = `позиций: ${live.filter((e) => e.entry_type === 'main').length} + упоминаний: ${live.filter((e) => e.entry_type === 'hm').length}`
        + (live.some((e) => e.entry_type === 'out') ? ` + вне зачёта: ${live.filter((e) => e.entry_type === 'out').length}` : '')
        + (missing ? ` · без произведения: ${missing}` : '') + (look ? ` · подставлено по подсказке, проверьте: ${look}` : '');
    }
    body.append(...model.entries.map(drawRow));
    // Позиция, которую разбор пропустил: добавляется пустой строкой, название и произведение — руками.
    const addRow = h('button', { type: 'button', onclick: () => {
      const e = entryModel({ raw_title: '', entry_type: 'main', source_rank: null, season_number: null, match: { status: 'unmatched', candidates: [] } });
      model.entries.push(e);
      const tr = drawRow(e);
      body.append(tr);
      tr.querySelector('td.n input').focus();
    } }, 'Добавить позицию');

    const field = (label, el, grow) => h('label', { class: grow ? 'grow' : '' }, label, el);
    const bind = (el, key, cast = (v) => v) => { el.addEventListener('change', () => { model[key] = cast(el.value); }); return el; };
    const opt = (v, t, cur) => h('option', { value: v, selected: v === cur }, t);
    const orderSel = bind(h('select', {}, opt('ranked', 'с местами', model.order), opt('unranked', 'без мест', model.order)), 'order');
    // Номера есть на странице, но в разбор не попали: места проставляются по порядку строк.
    const number = (countdown) => {
      const main = model.entries.filter((e) => !e.removed && e.entry_type !== 'hm');
      main.forEach((e, i) => { e.rank = countdown ? main.length - i : i + 1; e.rankInput.value = e.rank; });
      model.order = 'ranked'; orderSel.value = 'ranked'; model.numbering = countdown ? 'countdown' : 'down';
    };
    const card = h('section', { class: `card${model.include ? '' : ' off'}` });
    const include = h('input', { type: 'checkbox', checked: model.include, onchange: () => { model.include = include.checked; card.classList.toggle('off', !model.include); } });
    card.append(
      h('div', { class: 'row' },
        h('label', {}, 'В зачёт', include),
        field('Название списка', bind(h('input', { value: model.title }), 'title'), true),
        field('Категория', bind(h('select', {}, opt('series', 'сериалы', model.category), opt('film', 'фильмы', model.category), opt('anime', 'аниме', model.category)), 'category')),
        field('Год', bind(h('input', { type: 'number', min: 1990, max: 2100, value: model.ranking_year }), 'ranking_year', Number))),
      h('div', { class: 'row' },
        field('Чей список', bind(h('select', {}, opt('editorial', 'редакции', model.kind), opt('personal', 'личный', model.kind)), 'kind')),
        field('Автор (для личного)', bind(h('input', { value: model.author }), 'author'), true),
        field('Порядок', orderSel),
        field('Охват', bind(h('select', {}, opt('general', 'общий', 'general'), opt('international', 'международное', ''), opt('genre', 'жанровый', ''), opt('regional', 'региональный', ''), opt('other', 'другое', '')), 'list_scope'))),
      h('div', { class: 'checks' },
        failed.length === 0 ? h('span', { class: 'badge ok' }, 'проверки пройдены')
          : failed.map(([name, c]) => h('span', { class: 'badge bad', title: c.detail ?? '' }, `${CHECK_LABELS[name] ?? name}${c.detail ? `: ${c.detail}` : ''}`)),
        l.numbered_by_rule ? h('span', { class: 'badge warn' }, `места проставлены по правилу издания: ${l.numbered_by_rule === 'countdown' ? 'обратный отсчёт' : 'сверху вниз'}`) : null,
        !['film', 'series', 'anime'].includes(l.category) ? h('span', { class: 'badge warn' }, `категория из разбора: ${l.category}`) : null,
        counter),
      h('div', { class: 'row numbering' }, h('span', { class: 'small muted' }, 'Проставить места по порядку строк:'),
        h('button', { type: 'button', onclick: () => number(false) }, 'сверху вниз, 1…N'),
        h('button', { type: 'button', onclick: () => number(true) }, 'обратный отсчёт, N…1')),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Место'), h('th', {}, 'Тип'), h('th', {}, 'Название в источнике'), h('th', { class: 'h' }, 'Сезон'), h('th', {}, 'Произведение'), h('th', {}, ''))), body),
      h('p', {}, addRow));
    return { model, card };
  });

  // --- действия ---
  const status = h('div');
  const approve = h('button', { class: 'primary', onclick: async () => {
    status.replaceChildren();
    if (!groupSel.value) { status.replaceChildren(msg('bad', 'Выберите или создайте группу.')); return; }
    const chosen = lists.filter((x) => x.model.include);
    if (chosen.length === 0) { status.replaceChildren(msg('bad', 'Не отмечен ни один список.')); return; }
    const body = { lists: chosen.map(({ model }) => ({
      group_id: Number(groupSel.value), kind: model.kind, category: model.category, ranking_year: model.ranking_year,
      list_scope: model.list_scope, title: model.title, author: model.author, order: model.order, checks: model.checks, numbering: model.numbering ?? null,
      entries: model.entries.filter((e) => !e.removed).map((e) => {
        const w = e.chosen === 'manual' ? { manual: true } : e.chosen ? e.options.get(e.chosen) : null;
        return { raw_title: e.raw_title, entry_type: e.entry_type, rank: model.order === 'ranked' ? e.rank : null, season_number: e.season_number,
          work: !w ? null : w.manual ? { manual: true } : w.work_id ? { work_id: Number(w.work_id) } : { tmdb_type: w.tmdb_type, tmdb_id: w.tmdb_id } };
      }),
    })) };
    approve.disabled = true;
    try {
      const r = await api('POST', `/drafts/${id}/approve`, body);
      state.tab = 'queue';
      await renderQueue(`В зачёт ушло списков: ${r.lists.length}.${r.recount_failed ? ' Рейтинг пересчитать не удалось: нажмите «Пересчитать» на вкладке «В зачёте».' : ' Рейтинг пересчитан.'}`);
    } catch (err) { approve.disabled = false; status.replaceChildren(msg('bad', err.message)); }
  } }, 'В зачёт');
  const reject = h('button', { class: 'danger', onclick: async () => {
    reject.disabled = true;
    try { await api('POST', `/drafts/${id}/reject`); await renderQueue('Черновик отклонён.'); }
    catch (err) { reject.disabled = false; status.replaceChildren(msg('bad', err.message)); }
  } }, 'Отклонить');

  shell(
    h('p', {}, h('button', { class: 'link', onclick: () => renderQueue() }, '← к очереди')),
    note ? msg('warn', note) : null,
    draft.status !== 'new' ? msg('warn', 'Этот черновик уже разобран. Изменения не сохранятся.') : null,
    h('div', { class: 'card' },
      h('h2', {}, p.page?.title ?? 'Без заголовка'),
      h('p', {}, extLink(draft.canonical_url, 'Открыть первоисточник'), h('span', { class: 'small muted' }, ` · ${host}${p.page?.published ? ` · ${String(p.page.published).slice(0, 10)}` : ''}${draft.origin === 'manual_text' ? ' · текст вставлен вручную' : ''}`)),
      p.notes ? msg('warn', `Заметка модели: ${p.notes}`) : null,
      p.complete === false ? msg('bad', 'Модель считает, что текст неполный. Сверьте с первоисточником.') : null,
      h('div', { class: 'row' }, h('label', { class: 'grow' }, 'Группа (чей это голос)', groupSel),
        h('button', { type: 'button', onclick: () => { groupForm.hidden = !groupForm.hidden; } }, 'Новая группа')),
      groupForm),
    p.lists.length === 0 ? msg('warn', 'Списков в материале не найдено.') : lists.map((x) => x.card),
    h('div', { class: 'actions' }, draft.status === 'new' ? [approve, reject] : null, status));
  // Сразу к первой строке, которая требует решения.
  const first = app.querySelector('tr.miss, tr.flag');
  if (first) first.scrollIntoView({ block: 'center' }); else window.scrollTo(0, 0);
}

// ---------- списки в зачёте ----------

const STATUS_LABELS = { approved: 'в зачёте', withdrawn: 'снят', pending: 'ожидает', rejected: 'отклонён' };

async function renderLists(note) {
  const { lists } = await api('GET', '/lists');
  const rows = lists.map((l) => {
    const act = (label, path, done, cls) => { const b = h('button', { class: cls, onclick: async () => {
      b.disabled = true;
      try { await api('POST', `/lists/${l.id}/${path}`); await renderLists(done); }
      catch (err) { b.disabled = false; shell(msg('bad', err.message)); }
    } }, label); return b; };
    const btn = l.status === 'approved' ? act('Снять', 'withdraw', 'Список снят с зачёта. Его позиции сохранены, вернуть можно здесь же.', 'danger')
      : l.status === 'withdrawn' ? act('Вернуть', 'restore', 'Список возвращён в зачёт.', '') : null;
    return h('tr', {},
      h('td', {}, extLink(l.canonical_url, l.title), h('div', { class: 'small muted' }, `${l.group_name}${l.author ? ` · ${l.author}` : ''}`)),
      h('td', {}, { series: 'сериалы', film: 'фильмы', anime: 'аниме' }[l.category] ?? l.category), h('td', {}, l.ranking_year), h('td', { class: 'h' }, l.kind === 'editorial' ? 'редакции' : 'личный'),
      h('td', { class: 'h' }, l.entries), h('td', {}, STATUS_LABELS[l.status] ?? l.status),
      h('td', {}, (() => { const s = h('select', { 'aria-label': 'С чем сверен', onchange: async () => {
        try { await api('POST', `/lists/${l.id}/verification`, { value: s.value }); } catch (err) { shell(msg('bad', err.message)); }
      } }, h('option', { value: 'original', selected: l.verification !== 'index' }, 'с оригиналом'), h('option', { value: 'index', selected: l.verification === 'index' }, 'по указателю')); return s; })()),
      h('td', {}, btn));
  });
  const active = lists.filter((l) => l.status === 'approved').length;
  const recountBtn = h('button', { onclick: async () => {
    recountBtn.disabled = true;
    try { const r = await api('POST', '/recount'); await renderLists(r.recount_failed ? `Пересчитано рейтингов: ${r.recounted}, с ошибкой: ${r.recount_failed}.` : `Пересчитано рейтингов: ${r.recounted}.`); }
    catch (err) { recountBtn.disabled = false; shell(msg('bad', err.message)); }
  } }, 'Пересчитать');
  shell(note ? msg('ok', note) : null,
    h('div', { class: 'row' }, h('h2', {}, `В зачёте: ${active} из ${lists.length}`), recountBtn),
    lists.length === 0 ? h('p', { class: 'muted' }, 'Пока ни одного списка.')
      : h('div', { class: 'card' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Список'), h('th', {}, 'Категория'), h('th', {}, 'Год'), h('th', { class: 'h' }, 'Чей'), h('th', { class: 'h' }, 'Позиций'), h('th', {}, 'Статус'), h('th', {}, 'Сверка'), h('th', {}, ''))), h('tbody', {}, rows))));
}

// ---------- старт ----------

async function start() {
  try { state.session = await api('GET', '/session'); } catch { return; }
  await render();
}
start();
