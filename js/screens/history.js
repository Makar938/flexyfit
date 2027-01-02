import { loadExercises, title } from '../catalog.js';
import { getAll, put } from '../db.js';
import { el, confirmButton } from '../dom.js';
import {
  setsError, durationMinutes, toNumber, addSet, supersetClass, tidySupersets, MAX_SETS, bestSets, finishedWorkouts, kgText, oneRepMax,
} from '../logic.js';

const day = (iso) => new Date(iso).toLocaleDateString('ru', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
const time = (iso) => new Date(iso).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
export const when = (iso) => `${day(iso)}, начало в ${time(iso)}`;
const setsCount = (workout) => workout.exercises.reduce((sum, x) => sum + x.sets.length, 0);
const link = (href, textContent, className = 'button') => el('a', { href, textContent, className });
const button = (textContent, onClick, props = {}) => {
  const node = el('button', { type: 'button', textContent, ...props });
  node.addEventListener('click', onClick);
  return node;
};

export const stats = (x) => el('span', { className: 'stats' }, ...[
  [durationMinutes(x), 'мин'], [x.exercises.length, 'упр.'], [setsCount(x), 'подх.'],
].map(([number, text]) => el('span', {}, el('b', { textContent: number }), ` ${text}`)));

// Подходы таблицей с расчётным максимумом. best: лучший подход за всю историю, у него надпись BEST
export function setTable(sets, best) {
  let number = 0;
  const cell = (tag, textContent, props = {}) => el(tag, { textContent, ...props });
  return el('table', { className: 'sets' },
    el('thead', {}, el('tr', {}, ...['Подход', 'Повт.', 'Вес, кг', 'Максимум, кг'].map((text) => cell('th', text, { scope: 'col' })))),
    el('tbody', {}, ...sets.map((set) => {
      const max = oneRepMax(set);
      const weight = toNumber(set.weight);
      const last = cell('td', max === null ? '—' : kgText(max));
      if (set === best) last.append(el('span', { className: 'best', textContent: 'BEST' }));
      return el('tr', { className: set.warmup ? 'warmup' : '' },
        cell('td', set.warmup ? 'Разм.' : ++number), cell('td', set.reps ?? '—'),
        cell('td', weight === null ? '—' : String(weight).replace('.', ',')), last);
    })));
}

function renderList(root, workouts) {
  if (!workouts.length) {
    root.replaceChildren(el('p', { textContent: 'Здесь будут завершённые тренировки.' }));
    return;
  }
  root.replaceChildren(el('ul', { className: 'list' }, ...workouts.map((x) => el('li', {},
    el('a', { href: `#history/${x.id}` },
      el('span', {}, x.name || 'Тренировка', el('small', { textContent: when(x.startedAt) }), stats(x)))))));
}

// from: id упражнения, из истории которого открыли тренировку
function renderDetails(root, workout, name, best, from) {
  // подтверждение прямо в кнопке; касание в другом месте его отменяет
  const remove = confirmButton('Удалить', () => 'Уверены? Вернуть будет нельзя', async () => {
    remove.disabled = true;
    await put('workouts', { id: workout.id, deleted: true, updatedAt: new Date().toISOString() });
    location.hash = '#history';
  }, { className: 'danger' });
  remove.addEventListener('blur', () => remove.reset());
  root.replaceChildren(
    from ? link(`#exercises/${encodeURIComponent(from)}/history`, '← К упражнению', 'back') : link('#history', '← К списку', 'back'),
    el('div', { className: 'form history' },
      el('h2', { textContent: workout.name || 'Тренировка' }),
      el('p', { textContent: when(workout.startedAt) }),
      stats(workout),
      el('ol', { className: 'items' }, ...workout.exercises.map((x, index) =>
        el('li', { className: supersetClass(workout.exercises, index) },
          el('b', { textContent: name(x) }),
          setTable(x.sets, best.get(x.exerciseId)?.max.set),
          x.note ? el('small', { textContent: `Заметка: ${x.note}` }) : ''))),
      workout.note ? el('p', { textContent: `Заметка: ${workout.note}` }) : '',
      link(`#history/${workout.id}/edit`, 'Изменить'),
      remove));
}

// Правки копятся в копии и записываются только по кнопке «Сохранить»
function renderEdit(root, workout, name) {
  const draft = structuredClone(workout);
  const list = el('ol', { className: 'items' });
  const error = el('p', { className: 'error', role: 'alert' });

  const field = (set, key, label, mode) => {
    const input = el('input', {
      value: String(set[key] ?? '').replace('.', ','), autocomplete: 'off', placeholder: '—',
      inputMode: mode, ariaLabel: label,
    });
    input.addEventListener('input', () => { set[key] = input.value; error.textContent = ''; });
    input.addEventListener('focus', () => input.select());
    return input;
  };

  const item = (exercise, index) => {
    let number = 0;
    return el('li', {},
      el('b', { textContent: name(exercise) }),
      el('div', { className: 'set edit titles' },
        el('small', { textContent: 'Подход' }), el('small', { textContent: 'Вес, кг' }), el('small', { textContent: 'Повторения' })),
      ...exercise.sets.map((set, at) => {
        const label = set.warmup ? 'Р' : String(++number);
        return el('div', { className: 'set edit' },
          el('span', { textContent: label }),
          field(set, 'weight', `Вес, подход ${label}`, 'decimal'),
          field(set, 'reps', `Повторения, подход ${label}`, 'numeric'),
          button('✕', () => { exercise.sets.splice(at, 1); draw(); }, { ariaLabel: `Удалить подход ${label}` }));
      }),
      button('Добавить подход', () => {
        exercise.sets = addSet(exercise.sets, false);
        exercise.sets.at(-1).done = true;
        draw();
      }, { className: 'add-set', disabled: exercise.sets.length >= MAX_SETS }),
      button('Убрать упражнение', () => { draft.exercises.splice(index, 1); draw(); }, { className: 'add-set danger' }));
  };
  function draw() {
    error.textContent = '';
    list.replaceChildren(...draft.exercises.map(item));
  }

  const note = el('input', { value: draft.note, maxLength: 500, placeholder: 'Заметка к тренировке', ariaLabel: 'Заметка к тренировке' });
  note.addEventListener('input', () => { draft.note = note.value; });

  const saveButton = button('Сохранить', async () => {
    const exercises = draft.exercises.filter((x) => x.sets.length).map((x) => ({
      ...x, sets: x.sets.map((set) => ({ ...set, weight: toNumber(set.weight), reps: toNumber(set.reps) })),
    }));
    error.textContent = exercises.length
      ? setsError(exercises.flatMap((x) => x.sets))
      : 'Не осталось подходов. Если тренировка не нужна, удалите её.';
    if (error.textContent) return;
    saveButton.disabled = true;
    try {
      await put('workouts', { ...draft, exercises: tidySupersets(exercises), updatedAt: new Date().toISOString() });
    } catch {
      saveButton.disabled = false;
      error.textContent = 'Не удалось сохранить. Попробуйте ещё раз.';
      return;
    }
    location.hash = `#history/${draft.id}`;
  }, { className: 'primary' });

  draw();
  root.replaceChildren(el('div', { className: 'form history' },
    el('p', { textContent: `${day(draft.startedAt)}, ${time(draft.startedAt)}` }),
    list, note, error, saveButton, link(`#history/${draft.id}`, 'Отмена')));
}

export async function showHistory(root, id, action, from, isCurrent) {
  root.replaceChildren(el('p', { textContent: 'Загрузка…' }));
  let workouts;
  let all;
  try {
    [workouts, all] = await Promise.all([getAll('workouts'), loadExercises()]);
  } catch {
    if (isCurrent()) root.replaceChildren(el('p', { textContent: 'Не удалось загрузить историю. Откройте раздел ещё раз.' }));
    return;
  }
  if (!isCurrent()) return;
  workouts = finishedWorkouts(workouts);
  const byId = new Map(all.map((x) => [x.id, x]));
  const name = (x) => (byId.has(x.exerciseId) ? title(byId.get(x.exerciseId)) : x.name);
  const workout = workouts.find((x) => x.id === id);
  if (!workout) renderList(root, workouts);
  else if (action === 'edit') renderEdit(root, workout, name);
  else renderDetails(root, workout, name, bestSets(workouts), action === 'exercise' ? from : '');
  scrollTo(0, 0);
}
