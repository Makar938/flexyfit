import { loadExercises, title, byTitle, byPopular, isPopular, lang, names, summary } from '../catalog.js';
import { put } from '../db.js';
import { el, select, deleteButton } from '../dom.js';
import { MUSCLES, EQUIPMENT } from '../labels.js';
import { filterExercises } from '../logic.js';
import { lacksPicture, openPictures, pictures, thumb } from '../pictures.js';
import { getPref, setPref } from '../prefs.js';
import { renderForm } from './exercise-form.js';

const filter = { query: '', muscle: getPref('muscle', ''), equipment: getPref('equipment', 'main') };
let listScroll = 0;
let showHidden = false;
let showPlain = false;
let expanded = false;

const SHORT = 10;

// Сначала видна только часть списка: первые 10 для мышцы, популярные и свои для всех мышц
function shortList(found) {
  const main = filter.muscle ? [] : found.filter((x) => isPopular(x) || x.custom);
  return main.length >= SHORT ? main : found.slice(0, SHORT);
}

function renderList(root, all) {
  const count = el('p', { className: 'count' });
  const more = el('button', { type: 'button', className: 'more' });
  const list = el('ul', { className: 'list' });
  const expand = el('button', { type: 'button', className: 'more' });
  const add = el('a', { href: '#exercises/new', className: 'button', textContent: '+ Своё упражнение' });
  const plainToggle = el('button', { type: 'button', className: 'more' });
  const hiddenToggle = el('button', { type: 'button', className: 'more' });

  const update = () => {
    const hiddenCount = all.filter((x) => x.hidden).length;
    if (!hiddenCount) showHidden = false;
    hiddenToggle.hidden = hiddenCount === 0;
    hiddenToggle.textContent = showHidden ? '← Вернуться к списку' : `Скрытые: ${hiddenCount}`;
    // в скрытых фильтры не действуют, чтобы ничего не потерялось
    const matched = showHidden ? all.filter((x) => x.hidden) : filterExercises(all, filter);
    // упражнения без рисунка открывает кнопка; свои видны всегда
    const plain = showHidden ? [] : matched.filter((x) => !x.custom && lacksPicture(x.id));
    const found = (showPlain ? matched : matched.filter((x) => !plain.includes(x)))
      .sort(showHidden ? byTitle : byPopular);
    // при поиске и в скрытых видно сразу всё найденное
    const shown = expanded || showHidden || filter.query.trim() ? found : shortList(found);
    const short = shown.length < found.length;
    expand.hidden = !short;
    expand.textContent = `${filter.muscle ? 'Развернуть список: ещё' : 'Показать остальные:'} ${found.length - shown.length}`;
    plainToggle.hidden = short || plain.length === 0;
    plainToggle.textContent = showPlain ? 'Скрыть упражнения без рисунков' : `Показать без рисунков: ${plain.length}`;
    count.textContent = short ? `Показано ${shown.length} из ${found.length}`
      : found.length ? `Найдено: ${found.length}` : 'Ничего не найдено';
    list.replaceChildren(...shown.map((x) => el('li', {},
      el('a', { href: `#exercises/${encodeURIComponent(x.id)}` },
        thumb(x.id),
        el('span', {}, title(x), el('small', { textContent: summary(x) }))))));
    // список не должен молча прятать упражнения вне основного набора
    const hidden = !showHidden && !short && filter.equipment === 'main'
      ? filterExercises(all, { ...filter, equipment: 'all' })
        .filter((x) => showPlain || x.custom || !lacksPicture(x.id)).length - found.length : 0;
    more.hidden = hidden === 0;
    more.textContent = `Ещё ${hidden} вне основного набора: показать`;
  };

  const search = el('input', {
    type: 'search', ariaLabel: 'Поиск', value: filter.query,
  });
  search.addEventListener('input', () => { filter.query = search.value; update(); });
  const muscle = select('Мышца', filter.muscle, [['', 'Все мышцы'], ...Object.entries(MUSCLES)],
    (value) => { expanded = false; filter.muscle = value; setPref('muscle', value); update(); });
  const equipment = select('Оборудование', filter.equipment,
    [['main', 'Основной набор'], ['all', 'Всё'], ...Object.entries(EQUIPMENT)],
    (value) => { expanded = false; filter.equipment = value; setPref('equipment', value); update(); });
  more.addEventListener('click', () => {
    filter.equipment = equipment.value = 'all';
    setPref('equipment', 'all');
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

  root.replaceChildren(
    el('div', { className: 'filters' }, search, muscle, equipment),
    add, count, list, expand, more, plainToggle, hiddenToggle,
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

function renderCard(root, exercise, refresh) {
  const back = el('a', { href: '#exercises', className: 'back', textContent: '← К списку' });
  if (!exercise) {
    root.replaceChildren(back, el('p', { textContent: 'Упражнение не найдено.' }));
    return;
  }
  // второе название помогает искать технику в интернете
  const other = title(exercise) === exercise.name ? exercise.nameRu : exercise.name;
  const parts = [back,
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
