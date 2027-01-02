import { loadExercises, title, lang, names } from '../catalog.js';
import { getAll, put } from '../db.js';
import { el, deleteButton, icon } from '../dom.js';
import { EQUIPMENT } from '../labels.js';
import { bestSets, exerciseSessions, kgText, oneRepMax, setText, toNumber } from '../logic.js';
import { exerciseBrowser, listState } from '../picker.js';
import { pictures } from '../pictures.js';
import { renderForm } from './exercise-form.js';
import { setTable, when } from './history.js';

// фильтр и сортировка живут, пока приложение открыто: после закрытия всё сброшено
const state = listState();
let listScroll = 0;
// название для нового упражнения, которое не нашлось в поиске
let newName = '';

function renderList(root, all) {
  const { search, filterButton, menu, update, results } = exerciseBrowser(all, state, {
    startWide: false, withHidden: true, toTop: () => scrollTo(0, 0),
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

// Лучшие результаты и все тренировки с этим упражнением
function exerciseHistory(exercise, workouts) {
  const sessions = exerciseSessions(workouts, exercise.id);
  if (!sessions.length) return [el('p', { textContent: 'Вы ещё не делали это упражнение. После первой тренировки здесь появятся результаты.' })];
  const best = bestSets(workouts).get(exercise.id);
  const date = ({ startedAt }) => new Date(startedAt).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' });
  const record = (label, kg, { set, workout }) => el('section', { className: 'block' },
    el('small', { textContent: label }),
    el('b', { textContent: `${kgText(kg)} кг` }),
    el('small', { textContent: setText(set) }), el('small', { textContent: date(workout) }));
  return [
    best ? el('div', { className: 'records' },
      record('Максимальный вес', toNumber(best.heaviest.set.weight), best.heaviest),
      record('Расчётный максимум на 1 повторение', oneRepMax(best.max.set), best.max))
      : el('p', { textContent: 'Вес не записан, поэтому максимум посчитать нельзя.' }),
    el('h3', { className: 'sessions-title', textContent: `Тренировки: ${sessions.length}` }),
    el('ol', { className: 'items sessions' }, ...sessions.map(({ workout, items }) => el('li', {},
      el('a', { href: `#history/${encodeURIComponent(workout.id)}/exercise/${encodeURIComponent(exercise.id)}` },
        el('b', { textContent: workout.name || 'Тренировка' }), el('small', { textContent: when(workout.startedAt) })),
      ...items.flatMap((x) => [
        setTable(x.sets, best?.max.set), x.note ? el('small', { textContent: `Заметка: ${x.note}` }) : '']))))];
}

// workouts: все тренировки, если открыта история упражнения
function renderCard(root, exercise, refresh, workouts) {
  const back = el('a', { href: '#exercises', className: 'back', textContent: '← К списку' });
  if (!exercise) {
    root.replaceChildren(back, el('p', { textContent: 'Упражнение не найдено.' }));
    return;
  }
  const tab = (text, action, on) => {
    const node = el('button', { type: 'button', textContent: text, ariaPressed: String(on) });
    // replace: «назад» сразу возвращает к списку, а не листает вкладки
    node.addEventListener('click', () => { if (!on) location.replace(`#exercises/${encodeURIComponent(exercise.id)}${action}`); });
    return node;
  };
  const tabs = el('div', { className: 'weeks' }, tab('Описание', '', !workouts), tab('История', '/history', Boolean(workouts)));
  const parts = workouts
    ? [back, tabs, el('div', { className: 'lead' }, el('h2', { textContent: title(exercise) })), ...exerciseHistory(exercise, workouts)]
    : [back, tabs, ...exerciseInfo(exercise)];
  if (exercise.custom && !workouts) parts.push(ownActions(exercise, refresh));
  root.replaceChildren(...parts);
  scrollTo(0, 0);
}

// Возвращает функцию, которую надо вызвать при уходе со списка
export async function showExercises(root, id, action, isCurrent) {
  root.replaceChildren(el('p', { textContent: 'Загрузка…' }));
  let all;
  let workouts;
  try {
    [all, workouts] = await Promise.all([loadExercises(), action === 'history' ? getAll('workouts') : undefined]);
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
    renderCard(root, exercise, () => showExercises(root, id, '', isCurrent), workouts);
    return undefined;
  }
  renderList(root, all);
  return () => { listScroll = scrollY; };
}
