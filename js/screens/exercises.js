import { getAll, put } from '../db.js';
import { el, select } from '../dom.js';
import { MUSCLES, EQUIPMENT } from '../labels.js';
import { filterExercises, ownExercises } from '../logic.js';
import { getPref, setPref } from '../prefs.js';
import { renderForm } from './exercise-form.js';

const filter = { query: '', muscle: getPref('muscle', ''), equipment: getPref('equipment', 'main') };
let loading;
let listScroll = 0;
let showHidden = false;

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

function load() {
  loading ??= Promise.all([json('data/exercises.json'), json('data/names-ru.json')])
    .then(([list, namesRu]) => list.map((x) => ({ ...x, nameRu: namesRu[x.id] })))
    .catch((error) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

const lang = () => getPref('lang', 'ru');
const title = (x) => (lang() === 'ru' && x.nameRu) || x.name;

const names = (keys) => keys.map((key) => MUSCLES[key] ?? key).join(', ');
const summary = (x) => [names(x.primaryMuscles), EQUIPMENT[x.equipment], x.custom ? 'своё' : '']
  .filter(Boolean).join(' · ');

function renderList(root, all) {
  const count = el('p', { className: 'count' });
  const more = el('button', { type: 'button', className: 'more' });
  const list = el('ul', { className: 'list' });
  const add = el('a', { href: '#exercises/new', className: 'button', textContent: '+ Своё упражнение' });
  const hiddenToggle = el('button', { type: 'button', className: 'more' });

  const update = () => {
    const hiddenCount = all.filter((x) => x.hidden).length;
    if (!hiddenCount) showHidden = false;
    hiddenToggle.hidden = hiddenCount === 0;
    hiddenToggle.textContent = showHidden ? '← Вернуться к списку' : `Скрытые: ${hiddenCount}`;
    // в скрытых фильтры не действуют, чтобы ничего не потерялось
    const found = (showHidden ? all.filter((x) => x.hidden) : filterExercises(all, filter))
      .sort((a, b) => title(a).localeCompare(title(b), lang(), { ignorePunctuation: true }));
    count.textContent = found.length ? `Найдено: ${found.length}` : 'Ничего не найдено';
    list.replaceChildren(...found.map((x) => el('li', {},
      el('a', { href: `#exercises/${encodeURIComponent(x.id)}` },
        el('span', { textContent: title(x) }),
        el('small', { textContent: summary(x) })))));
    // поиск не должен молча прятать упражнения вне основного набора
    const hidden = !showHidden && filter.equipment === 'main' && filter.query.trim()
      ? filterExercises(all, { ...filter, equipment: 'all' }).length - found.length : 0;
    more.hidden = hidden === 0;
    more.textContent = `Ещё ${hidden} вне основного набора: показать`;
  };

  const search = el('input', {
    type: 'search', placeholder: 'Поиск по названию', ariaLabel: 'Поиск', value: filter.query,
  });
  search.addEventListener('input', () => { filter.query = search.value; update(); });
  const muscle = select('Мышца', filter.muscle, [['', 'Все мышцы'], ...Object.entries(MUSCLES)],
    (value) => { filter.muscle = value; setPref('muscle', value); update(); });
  const equipment = select('Оборудование', filter.equipment,
    [['main', 'Основной набор'], ['all', 'Всё'], ...Object.entries(EQUIPMENT)],
    (value) => { filter.equipment = value; setPref('equipment', value); update(); });
  more.addEventListener('click', () => {
    filter.equipment = equipment.value = 'all';
    setPref('equipment', 'all');
    update();
  });

  hiddenToggle.addEventListener('click', () => {
    showHidden = !showHidden;
    update();
  });

  root.replaceChildren(
    el('div', { className: 'filters' }, search, muscle, equipment),
    add, count, more, list, hiddenToggle,
  );
  update();
  scrollTo(0, listScroll);
}

function ownActions(exercise, refresh) {
  const toggle = el('button', {
    type: 'button', textContent: exercise.hidden ? 'Вернуть в список' : 'Скрыть из списка',
  });
  toggle.addEventListener('click', async () => {
    toggle.disabled = true;
    const { custom, category, instructions, nameRu, ...record } = exercise;
    try {
      await put('exercises', { ...record, hidden: !exercise.hidden, updatedAt: new Date().toISOString() });
    } catch {
      toggle.disabled = false;
      toggle.textContent = 'Не удалось сохранить. Ещё раз';
      return;
    }
    refresh();
  });
  // удаление в два нажатия: второе подтверждает
  const remove = el('button', { type: 'button', className: 'danger', textContent: 'Удалить' });
  const cancel = el('button', { type: 'button', textContent: 'Не удалять', hidden: true });
  const warning = el('p', { className: 'error', role: 'alert' });
  let confirming = false;
  const setConfirming = (value) => {
    confirming = value;
    remove.textContent = value ? 'Да, удалить навсегда' : 'Удалить';
    cancel.hidden = !value;
    warning.textContent = value ? 'Удалить это упражнение? Вернуть его будет нельзя.' : '';
  };
  cancel.addEventListener('click', () => setConfirming(false));
  remove.addEventListener('click', async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    remove.disabled = true;
    try {
      await put('exercises', { id: exercise.id, deleted: true, updatedAt: new Date().toISOString() });
    } catch {
      remove.disabled = false;
      warning.textContent = 'Не удалось удалить. Попробуйте ещё раз.';
      return;
    }
    location.replace('#exercises');
  });

  return el('div', { className: 'form' },
    el('a', { href: `#exercises/${encodeURIComponent(exercise.id)}/edit`, className: 'button', textContent: 'Изменить' }),
    toggle, warning, remove, cancel);
}

function renderCard(root, exercise, refresh) {
  const back = el('a', { href: '#exercises', className: 'back', textContent: '← К списку' });
  if (!exercise) {
    root.replaceChildren(back, el('p', { textContent: 'Упражнение не найдено.' }));
    return;
  }
  // второе название помогает искать технику в интернете
  const other = title(exercise) === exercise.name ? exercise.nameRu : exercise.name;
  const parts = [back, el('h2', { textContent: title(exercise) })];
  if (other) parts.push(el('p', { textContent: other }));
  parts.push(el('p', { textContent: summary(exercise) }));
  if (exercise.secondaryMuscles.length) {
    parts.push(el('p', { textContent: `Помогают: ${names(exercise.secondaryMuscles)}` }));
  }
  if (exercise.instructions.length) {
    parts.push(
      el('h3', { textContent: 'Техника (на английском)' }),
      el('ol', { lang: 'en' }, ...exercise.instructions.map((text) => el('li', { textContent: text }))));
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
    const [library, own] = await Promise.all([load(), getAll('exercises')]);
    all = [...library, ...ownExercises(own)];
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
