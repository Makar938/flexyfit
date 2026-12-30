import { loadExercises, title, muscleLines } from '../catalog.js';
import { getAll, put } from '../db.js';
import { el, deleteButton } from '../dom.js';
import { picker } from '../picker.js';
import {
  lastSets, plannedSets, setsError, finishWorkout, templateSets, toNumber, MAX_SETS, MAX_REPS, MAX_WEIGHT,
} from '../logic.js';

const button = (text, onClick, props = {}) => {
  const node = el('button', { type: 'button', textContent: text, ...props });
  node.addEventListener('click', onClick);
  return node;
};

// Кнопка, которой нужно второе нажатие, если ask() вернул вопрос
function confirmButton(text, ask, action, props) {
  let armed = false;
  const node = button(text, () => {
    const question = armed ? '' : ask();
    if (question) {
      armed = true;
      node.textContent = question;
      return;
    }
    action();
  }, props);
  return node;
}

const setText = ({ weight, reps }) => {
  const kg = String(weight ?? '').trim();
  return `${kg ? `${kg.replace('.', ',')} кг × ` : ''}${reps ?? '—'}${kg ? '' : ' повт.'}`;
};
const time = (iso) => new Date(iso).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
const day = (iso) => new Date(iso).toLocaleDateString('ru', { day: 'numeric', month: 'long' });

function newExercise(id, name, workouts, planned) {
  return { exerciseId: id, name, note: '', sets: plannedSets(planned, lastSets(workouts, id)) };
}

function renderStart(root, templates, workouts, all, begin) {
  const last = workouts.filter((x) => x.finishedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  const byId = new Map(all.map((x) => [x.id, x]));
  const start = (template) => begin({
    id: `workout-${crypto.randomUUID()}`,
    name: template?.name ?? '',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    note: '',
    exercises: (template?.items ?? []).map((item) => {
      const exercise = byId.get(item.exerciseId);
      return newExercise(item.exerciseId, exercise ? title(exercise) : item.name, workouts, templateSets(item));
    }),
  });
  const done = last && last.exercises.reduce((sum, x) => sum + x.sets.length, 0);
  root.replaceChildren(el('div', { className: 'form' },
    button('Пустая тренировка', () => start(), { className: 'primary' }),
    ...templates.map((x) => button(`Начать: ${x.name}`, () => start(x))),
    last ? el('p', { textContent: `Последняя тренировка: ${day(last.startedAt)}${last.name ? `, ${last.name}` : ''}, подходов: ${done}.` }) : '',
  ));
}

function renderActive(root, workout, workouts, all, finished) {
  const byId = new Map(all.map((x) => [x.id, x]));
  const list = el('ol', { className: 'items' });
  const error = el('p', { className: 'error', role: 'alert' });
  const adder = el('div', {});
  let selected;
  let replacing;

  const save = async () => {
    workout.updatedAt = new Date().toISOString();
    try {
      await put('workouts', workout);
    } catch {
      error.textContent = 'Не удалось сохранить. Не закрывайте приложение и повторите действие.';
    }
  };
  const change = () => { save(); draw(); };
  const firstOpen = (from = 0) => {
    const order = [...workout.exercises.slice(from), ...workout.exercises.slice(0, from)];
    return order.flatMap((x) => x.sets).find((x) => !x.done);
  };

  const panel = (exercise, set, index, summary) => {
    const field = (key, label, step, min, max) => {
      const input = el('input', {
        value: String(set[key] ?? '').replace('.', ','), autocomplete: 'off', placeholder: '—', ariaLabel: label,
        inputMode: key === 'reps' ? 'numeric' : 'decimal',
      });
      const update = (value) => { set[key] = value; summary.textContent = setText(set); error.textContent = ''; save(); };
      input.addEventListener('input', () => update(input.value));
      input.addEventListener('focus', () => input.select());
      const nudge = (delta) => {
        const value = Math.min(max, Math.max(min, (toNumber(set[key]) || 0) + delta));
        input.value = String(value).replace('.', ',');
        update(value);
      };
      return el('div', { className: 'stepper' },
        el('small', { textContent: label }),
        button(`−${String(step).replace('.', ',')}`, () => nudge(-step), { ariaLabel: `${label}: меньше` }),
        input,
        button(`+${String(step).replace('.', ',')}`, () => nudge(step), { ariaLabel: `${label}: больше` }));
    };
    const toggle = button(set.done ? 'Отменить отметку' : '✓ Подход сделан', () => {
      if (!set.done) {
        error.textContent = setsError([{ weight: toNumber(set.weight), reps: toNumber(set.reps) }]);
        if (error.textContent) return;
      }
      set.done = !set.done;
      if (set.done) {
        // в следующих пустых подходах вес повторяется, чтобы не вводить его снова
        for (const next of exercise.sets.slice(exercise.sets.indexOf(set) + 1)) {
          if (!next.done && !String(next.weight ?? '').trim()) next.weight = set.weight;
        }
      }
      if (set.done) selected = firstOpen(index) ?? set;
      change();
      list.querySelector('.panel')?.scrollIntoView({ block: 'nearest' });
    }, { className: set.done ? 'toggle' : 'toggle primary' });
    const warmup = el('input', { type: 'checkbox', checked: set.warmup });
    warmup.addEventListener('change', () => { set.warmup = warmup.checked; change(); });
    return el('div', { className: 'panel' },
      field('weight', 'Вес, кг', 2.5, 0, MAX_WEIGHT),
      field('reps', 'Повторения', 1, 1, MAX_REPS),
      toggle,
      el('label', { className: 'check' }, warmup, 'Разминочный'),
      exercise.sets.length > 1 ? button('Убрать подход', () => {
        exercise.sets.splice(exercise.sets.indexOf(set), 1);
        selected = firstOpen(index);
        change();
      }, { className: 'danger' }) : '');
  };

  const exerciseItem = (exercise, index) => {
    const known = byId.get(exercise.exerciseId);
    const previous = lastSets(workouts, exercise.exerciseId);
    let number = 0;
    const rows = exercise.sets.flatMap((set) => {
      const label = set.warmup ? 'Р' : String(++number);
      const summary = el('span', { textContent: setText(set) });
      const row = button('', () => { selected = selected === set ? undefined : set; draw(); },
        { className: `row${set.done ? ' done' : ''}${selected === set ? ' selected' : ''}` });
      row.append(el('b', { textContent: label }), summary, el('b', { textContent: set.done ? '✓' : '' }));
      return selected === set ? [row, panel(exercise, set, index, summary)] : [row];
    });
    const note = el('input', {
      value: exercise.note, maxLength: 200, placeholder: 'Заметка к упражнению', ariaLabel: 'Заметка к упражнению',
    });
    note.addEventListener('input', () => { exercise.note = note.value; save(); });
    const hasDone = () => exercise.sets.some((x) => x.done);
    return el('li', {},
      el('span', { textContent: known ? title(known) : exercise.name }),
      ...(known ? muscleLines(known) : []).map((text) => el('small', { textContent: text })),
      previous ? el('small', { textContent: `В прошлый раз: ${previous.map(setText).join(', ')}` }) : '',
      ...rows,
      button('+ Подход', () => {
        const last = exercise.sets.at(-1);
        selected = { weight: last?.weight ?? null, reps: last?.reps ?? 10, warmup: false, done: false };
        exercise.sets.push(selected);
        change();
      }, { className: 'add-set', disabled: exercise.sets.length >= MAX_SETS }),
      note,
      el('div', { className: 'controls' },
        button(replacing === exercise ? 'Отмена замены' : 'Заменить', () => {
          replacing = replacing === exercise ? undefined : exercise;
          draw();
        }, { className: 'wide' }),
        confirmButton('Убрать', () => (hasDone() ? 'Точно убрать с подходами?' : ''), () => {
          workout.exercises.splice(index, 1);
          selected = firstOpen();
          change();
        }, { className: 'wide danger' })),
      replacing === exercise ? picker(all, (x) => {
        const next = newExercise(x.id, title(x), workouts, null);
        // уже сделанные подходы остаются за старым упражнением
        const kept = exercise.sets.filter((set) => set.done);
        exercise.sets = kept;
        workout.exercises.splice(index, 1, ...(kept.length ? [exercise, next] : [next]));
        replacing = undefined;
        selected = next.sets[0];
        change();
      }) : '');
  };

  function draw() {
    list.replaceChildren(...workout.exercises.map(exerciseItem));
  }

  const open = button('+ Добавить упражнение', () => {
    if (adder.firstChild) {
      adder.replaceChildren();
      open.textContent = '+ Добавить упражнение';
      return;
    }
    open.textContent = 'Готово, закрыть список';
    adder.replaceChildren(picker(all, (x) => {
      const next = newExercise(x.id, title(x), workouts, null);
      workout.exercises.push(next);
      selected = next.sets[0];
      change();
    }));
  });
  const note = el('input', {
    value: workout.note, maxLength: 500, placeholder: 'Заметка к тренировке', ariaLabel: 'Заметка к тренировке',
  });
  note.addEventListener('input', () => { workout.note = note.value; save(); });

  const sets = () => workout.exercises.flatMap((x) => x.sets);
  const finish = confirmButton('Завершить тренировку', () => {
    const left = sets().filter((x) => !x.done).length;
    return left && sets().some((x) => x.done) ? `Не отмечено: ${left}. Они не сохранятся. Завершить?` : '';
  }, async () => {
    const record = finishWorkout(workout, new Date().toISOString());
    error.textContent = record.exercises.length
      ? setsError(record.exercises.flatMap((x) => x.sets))
      : 'Отметьте хотя бы один подход или отмените тренировку.';
    if (error.textContent) return;
    finish.disabled = true;
    try {
      await put('workouts', record);
    } catch {
      finish.disabled = false;
      error.textContent = 'Не удалось сохранить. Попробуйте ещё раз.';
      return;
    }
    navigator.storage?.persist?.();
    finished();
  }, { className: 'primary' });

  selected = firstOpen();
  draw();
  root.replaceChildren(el('div', { className: 'form' },
    el('p', { textContent: `${workout.name || 'Тренировка'} · начата в ${time(workout.startedAt)}` }),
    list, open, adder, note, error, finish,
    ...deleteButton('Отменить тренировку? Записанные подходы пропадут.', async () => {
      await put('workouts', { id: workout.id, deleted: true, updatedAt: new Date().toISOString() });
      finished();
    }, 'Отменить тренировку')));
}

export async function showWorkout(root, isCurrent) {
  root.replaceChildren(el('p', { textContent: 'Загрузка…' }));
  let templates;
  let workouts;
  let all;
  try {
    [templates, workouts, all] = await Promise.all([getAll('templates'), getAll('workouts'), loadExercises()]);
  } catch {
    if (isCurrent()) root.replaceChildren(el('p', { textContent: 'Не удалось загрузить тренировку. Откройте раздел ещё раз.' }));
    return;
  }
  if (!isCurrent()) return;
  templates = templates.filter((x) => !x.deleted).sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));
  workouts = workouts.filter((x) => !x.deleted);
  const reload = () => { if (isCurrent()) showWorkout(root, isCurrent).then(() => scrollTo(0, 0)); };
  const active = workouts.find((x) => !x.finishedAt);
  if (active) {
    renderActive(root, active, workouts, all, reload);
    return;
  }
  renderStart(root, templates, workouts, all, async (workout) => {
    // двойное нажатие не должно создать две тренировки
    root.inert = true;
    try {
      await put('workouts', workout);
    } finally {
      root.inert = false;
    }
    reload();
  });
}
