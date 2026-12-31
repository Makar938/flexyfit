import { loadExercises, title, byTitle, byPopular, isPopular, lang, names, summary } from '../catalog.js';
import { put } from '../db.js';
import { el, deleteButton } from '../dom.js';
import { MUSCLES, EQUIPMENT } from '../labels.js';
import { filterExercises, sortExercises } from '../logic.js';
import { lacksPicture, openPictures, pictures, thumb } from '../pictures.js';
import { getPref, setPref } from '../prefs.js';
import { renderForm } from './exercise-form.js';

// выбранные мышцы и инвентарь запоминаются на устройстве
const saved = (key, names) => getPref(key, '').split(',').filter((x) => Object.hasOwn(names, x));
const filter = { query: '', muscles: saved('muscles', MUSCLES), equipment: saved('tools', EQUIPMENT) };
// без выбранного инвентаря виден основной набор, пока не попросят остальное
let wide = false;
const picked = () => filter.muscles.length + filter.equipment.length > 0;
function matching(all, everything = wide) {
  const search = (equipment) => filterExercises(all, { query: filter.query, muscle: filter.muscles, equipment });
  if (filter.equipment.length) return search(filter.equipment);
  const main = everything ? [] : search('main');
  // для шеи, например, в основном наборе ничего нет
  return main.length ? main : search('all');
}
const SORTS = [['popular', 'По популярности'], ['name', 'По алфавиту'], ['equipment', 'По инвентарю']];
let sort = getPref('sort', 'popular');
let listScroll = 0;
let showHidden = false;
let showPlain = false;
let expanded = false;

const SHORT = 10;

// Сначала видна только часть списка: первые 10 для выбранного в фильтре, иначе популярные и свои
function shortList(found) {
  const main = picked() ? [] : found.filter((x) => isPopular(x) || x.custom);
  return main.length >= SHORT ? main : found.slice(0, SHORT);
}

function renderList(root, all) {
  const count = el('p', { className: 'count' });
  const more = el('button', { type: 'button', className: 'more' });
  const list = el('ul', { className: 'list' });
  const row = (x) => el('li', {},
    el('a', { href: `#exercises/${encodeURIComponent(x.id)}` },
      thumb(x.id),
      el('span', {}, title(x), el('small', { textContent: summary(x) }))));
  const expand = el('button', { type: 'button', className: 'more' });
  const plainToggle = el('button', { type: 'button', className: 'more' });
  const hiddenToggle = el('button', { type: 'button', className: 'more' });

  const update = () => {
    const hiddenCount = all.filter((x) => x.hidden).length;
    if (!hiddenCount) showHidden = false;
    hiddenToggle.hidden = hiddenCount === 0;
    hiddenToggle.textContent = showHidden ? '← Вернуться к списку' : `Скрытые: ${hiddenCount}`;
    // в скрытых фильтры не действуют, чтобы ничего не потерялось
    const matched = showHidden ? all.filter((x) => x.hidden) : matching(all);
    // упражнения без рисунка открывает кнопка; свои видны всегда
    const plain = showHidden ? [] : matched.filter((x) => !x.custom && lacksPicture(x.id));
    const found = (showPlain ? matched : matched.filter((x) => !plain.includes(x)))
      .sort(showHidden ? byTitle : byPopular);
    // при поиске и в скрытых видно сразу всё найденное
    const shown = expanded || showHidden || filter.query.trim() ? found : shortList(found);
    const ordered = showHidden ? shown : sortExercises(shown, sort, { byTitle, byPopular, equipment: Object.keys(EQUIPMENT) });
    const short = shown.length < found.length;
    expand.hidden = !short;
    expand.textContent = `${picked() ? 'Развернуть список: ещё' : 'Показать остальные:'} ${found.length - shown.length}`;
    plainToggle.hidden = short || plain.length === 0;
    plainToggle.textContent = showPlain ? 'Скрыть упражнения без рисунков' : `Показать без рисунков: ${plain.length}`;
    const chosen = showHidden ? [] : [
      filter.muscles.map((key) => MUSCLES[key]).join(', '),
      filter.equipment.map((key) => EQUIPMENT[key]).join(', '),
      sort !== 'popular' && SORTS.find(([key]) => key === sort)?.[1].toLowerCase(),
    ].filter(Boolean);
    // выбранное в меню видно и когда меню закрыто
    filterButton.classList.toggle('active', chosen.length > 0);
    for (const mark of marks) mark();
    ready.textContent = found.length ? `Показать: ${found.length}` : 'Ничего не найдено';
    count.textContent = short ? `Показано ${shown.length} из ${found.length}`
      : found.length ? `Найдено: ${found.length}` : 'Ничего не найдено';
    if (chosen.length) count.textContent += ` · ${chosen.join(' · ')}`;
    list.replaceChildren(...ordered.flatMap((x, i) => {
      const group = !showHidden && sort === 'equipment' && x.equipment !== ordered[i - 1]?.equipment;
      return group ? [el('li', { className: 'group', textContent: EQUIPMENT[x.equipment] ?? 'Без инвентаря' }), row(x)] : [row(x)];
    }));
    // список не должен молча прятать упражнения вне основного набора
    const hidden = !showHidden && !short && !wide && !filter.equipment.length
      ? matching(all, true)
        .filter((x) => showPlain || x.custom || !lacksPicture(x.id)).length - found.length : 0;
    more.hidden = hidden === 0;
    more.textContent = `Ещё ${hidden} вне основного набора: показать`;
  };

  const search = el('input', {
    type: 'search', ariaLabel: 'Поиск', value: filter.query, hidden: !filter.query,
  });
  search.addEventListener('input', () => { filter.query = search.value; update(); });
  const icon = (label, path) => {
    const node = el('button', { type: 'button', className: 'icon', ariaLabel: label });
    node.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
    return node;
  };
  const searchButton = icon('Поиск', 'M17 10.5a6.5 6.5 0 1 1-13 0a6.5 6.5 0 0 1 13 0M15.5 15.5 20 20');
  searchButton.addEventListener('click', () => {
    search.hidden = !search.hidden;
    if (search.hidden) {
      search.value = filter.query = '';
      update();
    } else {
      scrollTo(0, 0);
      search.focus();
    }
  });
  const menu = el('div', { className: 'menu filter', popover: 'auto' });
  const addButton = icon('Добавить упражнение', 'M12 5v14M5 12h14');
  addButton.addEventListener('click', () => { location.hash = '#exercises/new'; });
  const filterButton = icon('Фильтр и сортировка', 'M4 6h16M7 12h10M10 18h4');
  filterButton.addEventListener('click', () => menu.togglePopover());
  // плитки одной категории: каждая знает, как показать, что она выбрана
  const marks = [];
  const tiles = (heading, options, isOn, choose) => el('section', {},
    el('h3', { textContent: heading }),
    el('div', { className: 'tiles' }, ...options.map(([key, text]) => {
      const node = el('button', { type: 'button', textContent: text });
      marks.push(() => { node.ariaPressed = String(isOn(key)); });
      node.addEventListener('click', () => { choose(key); update(); });
      return node;
    })));
  // можно выбрать несколько; повторное нажатие снимает выбор
  const several = (field, pref) => (key) => {
    const list = filter[field];
    filter[field] = list.includes(key) ? list.filter((x) => x !== key) : [...list, key];
    setPref(pref, filter[field].join(','));
    expanded = false;
    wide = false;
  };
  const reset = el('button', { type: 'button', textContent: 'Сбросить' });
  reset.addEventListener('click', () => {
    expanded = false;
    wide = false;
    sort = 'popular';
    filter.muscles = [];
    filter.equipment = [];
    for (const [key, value] of [['sort', sort], ['muscles', ''], ['tools', '']]) setPref(key, value);
    update();
  });
  const ready = el('button', { type: 'button', className: 'primary' });
  ready.addEventListener('click', () => { menu.hidePopover(); scrollTo(0, 0); });
  more.addEventListener('click', () => {
    wide = true;
    update();
  });

  expand.addEventListener('click', () => {
    expanded = true;
    update();
  });
  plainToggle.addEventListener('click', () => {
    showPlain = !showPlain;
    update();
  });
  hiddenToggle.addEventListener('click', () => {
    showHidden = !showHidden;
    update();
  });

  menu.append(
    tiles('Focus Area', Object.entries(MUSCLES), (key) => filter.muscles.includes(key), several('muscles', 'muscles')),
    tiles('Equipment', Object.entries(EQUIPMENT), (key) => filter.equipment.includes(key), several('equipment', 'tools')),
    tiles('Сортировка', SORTS, (key) => key === sort, (key) => { sort = key; setPref('sort', key); }),
    el('div', { className: 'bottom' }, reset, ready));
  root.replaceChildren(
    el('div', { className: 'tools' }, addButton, searchButton, filterButton), menu,
    search, count, list, expand, more, plainToggle, hiddenToggle,
  );
  update();
  scrollTo(0, listScroll);
  if (!lacksPicture('')) openPictures().then(() => { if (list.isConnected) update(); });
}

function ownActions(exercise, refresh) {
  const toggle = el('button', {
    type: 'button', textContent: exercise.hidden ? 'Вернуть в список' : 'Скрыть из списка',
  });
  toggle.addEventListener('click', async () => {
    toggle.disabled = true;
    const { custom, category, instructions, instructionsRu, nameRu, ...record } = exercise;
    try {
      await put('exercises', { ...record, hidden: !exercise.hidden, updatedAt: new Date().toISOString() });
    } catch {
      toggle.disabled = false;
      toggle.textContent = 'Не удалось сохранить. Ещё раз';
      return;
    }
    refresh();
  });
  return el('div', { className: 'form' },
    el('a', { href: `#exercises/${encodeURIComponent(exercise.id)}/edit`, className: 'button', textContent: 'Изменить' }),
    toggle,
    ...deleteButton('Удалить это упражнение? Вернуть его будет нельзя.', async () => {
      await put('exercises', { id: exercise.id, deleted: true, updatedAt: new Date().toISOString() });
      location.replace('#exercises');
    }));
}

// Название, рисунки и техника: для карточки и для окна во время тренировки
export function exerciseInfo(exercise) {
  // второе название помогает искать технику в интернете
  const other = title(exercise) === exercise.name ? exercise.nameRu : exercise.name;
  const parts = [
    el('div', { className: 'lead' }, el('h2', { textContent: title(exercise) }), other ? el('p', { textContent: other }) : ''),
    pictures(exercise.id)];
  const facts = [
    ['Работают', exercise.primaryMuscles.map((x) => names([x])), 'tag target'],
    ['Помогают', exercise.secondaryMuscles.map((x) => names([x])), 'tag'],
    ['Оборудование', [EQUIPMENT[exercise.equipment], exercise.custom ? 'Своё упражнение' : ''].filter(Boolean), 'tag'],
  ].filter(([, list]) => list.length);
  if (facts.length) {
    parts.push(el('section', { className: 'block' }, el('dl', { className: 'facts' }, ...facts.map(([name, list, className]) =>
      el('div', {}, el('dt', { textContent: name }),
        el('dd', {}, ...list.map((textContent) => el('span', { className, textContent }))))))));
  }
  if (exercise.instructions.length) {
    const russian = lang() === 'ru' && exercise.instructionsRu?.length > 0;
    parts.push(el('section', { className: 'block' },
      el('h3', { textContent: 'Как выполнять' }),
      lang() === 'ru' && !russian ? el('p', { textContent: 'Описание пока на английском.' }) : '',
      el('ol', { className: 'steps', lang: russian ? 'ru' : 'en' },
        ...(russian ? exercise.instructionsRu : exercise.instructions).map((text) =>
          el('li', {}, el('span', { textContent: text }))))));
  }
  return parts;
}

function renderCard(root, exercise, refresh) {
  const back = el('a', { href: '#exercises', className: 'back', textContent: '← К списку' });
  if (!exercise) {
    root.replaceChildren(back, el('p', { textContent: 'Упражнение не найдено.' }));
    return;
  }
  const parts = [back, ...exerciseInfo(exercise)];
  if (exercise.custom) parts.push(ownActions(exercise, refresh));
  root.replaceChildren(...parts);
  scrollTo(0, 0);
}

// Возвращает функцию, которую надо вызвать при уходе со списка
export async function showExercises(root, id, action, isCurrent) {
  root.replaceChildren(el('p', { textContent: 'Загрузка…' }));
  let all;
  try {
    all = await loadExercises();
  } catch {
    if (isCurrent()) root.replaceChildren(el('p', { textContent: 'Не удалось загрузить список. Откройте раздел ещё раз.' }));
    return undefined;
  }
  if (!isCurrent()) return undefined;
  const exercise = all.find((x) => x.id === id);
  if (id === 'new' || (action === 'edit' && exercise?.custom)) {
    renderForm(root, exercise, all);
    return undefined;
  }
  if (id) {
    renderCard(root, exercise, () => showExercises(root, id, '', isCurrent));
    return undefined;
  }
  renderList(root, all);
  return () => { listScroll = scrollY; };
}
