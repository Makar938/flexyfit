import { loadExercises, title, lang, names } from '../catalog.js';
import { put } from '../db.js';
import { el, deleteButton, icon } from '../dom.js';
import { MUSCLES, EQUIPMENT } from '../labels.js';
import { exerciseBrowser, listState } from '../picker.js';
import { pictures } from '../pictures.js';
import { getPref } from '../prefs.js';
import { renderForm } from './exercise-form.js';

// выбранные мышцы и инвентарь запоминаются на устройстве
const saved = (key, names) => getPref(key, '').split(',').filter((x) => Object.hasOwn(names, x));
const state = listState({ muscles: saved('muscles', MUSCLES), equipment: saved('tools', EQUIPMENT), sort: getPref('sort', 'popular') });
let listScroll = 0;
// название для нового упражнения, которое не нашлось в поиске
let newName = '';

function renderList(root, all) {
  const { search, filterButton, menu, update, results } = exerciseBrowser(all, state, {
    saved: true, withHidden: true, toTop: () => scrollTo(0, 0),
    onCreate: (name) => { newName = name; location.hash = '#exercises/new'; },
  });
  search.hidden = !state.query;
  const searchButton = icon('Поиск', 'M17 10.5a6.5 6.5 0 1 1-13 0a6.5 6.5 0 0 1 13 0M15.5 15.5 20 20');
  searchButton.addEventListener('click', () => {
    search.hidden = !search.hidden;
    if (search.hidden) {
      search.value = state.query = '';
      update();
    } else {
      scrollTo(0, 0);
      search.focus();
    }
  });
  const addButton = icon('Добавить упражнение', 'M12 5v14M5 12h14');
  addButton.addEventListener('click', () => { location.hash = '#exercises/new'; });
  root.replaceChildren(
    el('div', { className: 'tools' }, addButton, searchButton, filterButton), menu, search, ...results,
  );
  scrollTo(0, listScroll);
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
    deleteButton(async () => {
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
    const russian = exercise.custom || (lang() === 'ru' && exercise.instructionsRu?.length > 0);
    parts.push(el('section', { className: 'block' },
      el('h3', { textContent: 'Как выполнять' }),
      lang() === 'ru' && !russian ? el('p', { textContent: 'Описание пока на английском.' }) : '',
      el('ol', { className: 'steps', lang: russian ? 'ru' : 'en' },
        ...(exercise.instructionsRu && russian ? exercise.instructionsRu : exercise.instructions).map((text) =>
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
    renderForm(root, exercise, all, { name: newName });
    newName = '';
    return undefined;
  }
  if (id) {
    renderCard(root, exercise, () => showExercises(root, id, '', isCurrent));
    return undefined;
  }
  renderList(root, all);
  return () => { listScroll = scrollY; };
}
