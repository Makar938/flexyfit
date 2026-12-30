import { loadExercises, title, muscleLines } from '../catalog.js';
import { getAll, put } from '../db.js';
import { el, deleteButton } from '../dom.js';
import { picker } from '../picker.js';
import {
  lastSets, plannedSets, setsError, finishWorkout, templateSets, toNumber, addSet, lastSetIndex, canToggle, MAX_SETS,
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
  let replacing;

  const save = async () => {
    workout.updatedAt = new Date().toISOString();
    try {
      await put('workouts', workout);
    } catch {
      error.textContent = 'Не удалось сохранить. Не закрывайте приложение и повторите действие.';
    }
  };
  const change = () => { error.textContent = ''; save(); draw(); };

  const setRow = (exercise, set, label) => {
    const field = (key, name, mode) => {
      const input = el('input', {
        value: String(set[key] ?? '').replace('.', ','), autocomplete: 'off', placeholder: '—',
        inputMode: mode, ariaLabel: `${name}, подход ${label}`,
      });
      input.addEventListener('input', () => { set[key] = input.value; error.textContent = ''; save(); });
      input.addEventListener('focus', () => input.select());
      return input;
    };
    const check = button('✓', () => {
      if (!set.done) {
        error.textContent = setsError([{ weight: toNumber(set.weight), reps: toNumber(set.reps) }]);
        if (error.textContent) {
          // сообщение показываем рядом с упражнением, а не в конце страницы
          check.closest('li').append(error);
          return;
        }
        // в следующих пустых подходах вес повторяется, чтобы не вводить его снова
        for (const next of exercise.sets.slice(exercise.sets.indexOf(set) + 1)) {
          if (!next.done && next.warmup === set.warmup && !String(next.weight ?? '').trim()) next.weight = set.weight;
        }
      }
      set.done = !set.done;
      change();
    }, {
      className: 'check-set',
      ariaLabel: `Подход ${label} выполнен`,
      ariaPressed: String(set.done),
      disabled: !canToggle(exercise.sets, exercise.sets.indexOf(set)),
    });
    return el('div', { className: `set${set.done ? ' done' : ''}` },
      el('b', { textContent: label }), field('weight', 'Вес', 'decimal'), field('reps', 'Повторения', 'numeric'), check);
  };

  const actions = (exercise, index, menu) => {
    const item = (text, action, disabled = false) => button(text, () => { menu.hidePopover(); action(); }, { disabled });
    const add = (warmup) => () => {
      exercise.sets = addSet(exercise.sets, warmup);
      exercise.collapsed = false;
      change();
    };
    // удаляется последний подход своего вида; выполненный только после подтверждения
    const remove = (text, warmup) => {
      const at = lastSetIndex(exercise.sets, warmup);
      return confirmButton(text, () => (exercise.sets[at]?.done ? 'Он выполнен. Точно удалить?' : ''), () => {
        menu.hidePopover();
        exercise.sets.splice(at, 1);
        change();
      }, { disabled: at < 0 || exercise.sets.length <= 1 });
    };
    const full = exercise.sets.length >= MAX_SETS;
    return [
      item('Добавить подход', add(false), full),
      remove('Удалить подход', false),
      // после начала рабочих подходов разминка уже не нужна
      item('Добавить разминочный подход', add(true), full || exercise.sets.some((x) => !x.warmup && x.done)),
      remove('Удалить разминочный подход', true),
      item('Заменить упражнение', () => { replacing = exercise; exercise.collapsed = false; draw(); }),
      confirmButton('Удалить упражнение',
        () => (exercise.sets.some((x) => x.done) ? 'Есть выполненные подходы. Точно удалить?' : ''),
        () => { menu.hidePopover(); workout.exercises.splice(index, 1); change(); },
        { className: 'danger' }),
    ];
  };

  const exerciseItem = (exercise, index) => {
    const known = byId.get(exercise.exerciseId);
    const name = known ? title(known) : exercise.name;
    const open = !exercise.collapsed;
    const done = exercise.sets.filter((x) => x.done).length;

    const head = button('', () => { exercise.collapsed = open; save(); draw(); },
      { className: 'head', ariaExpanded: String(open) });
    head.append(
      el('i', { textContent: open ? '▾' : '▸' }),
      el('span', {},
        el('span', { textContent: name }),
        el('small', { textContent: `Выполнено ${done} из ${exercise.sets.length}` })));
    const menu = el('div', { className: 'menu', popover: 'auto' });
    const dots = button('⋮', () => menu.togglePopover(), { className: 'dots', ariaLabel: `Действия: ${name}` });
    // содержимое строится заново, чтобы не оставались старые вопросы подтверждения
    menu.addEventListener('beforetoggle', (event) => {
      if (event.newState === 'open') menu.replaceChildren(el('p', { textContent: name }), ...actions(exercise, index, menu));
    });
    const header = el('div', { className: 'exercise' }, head, dots, menu);
    if (!open) return el('li', {}, header);

    const previous = lastSets(workouts, exercise.exerciseId);
    const note = el('input', {
      value: exercise.note, maxLength: 200, placeholder: 'Заметка', ariaLabel: 'Заметка к упражнению',
    });
    note.addEventListener('input', () => { exercise.note = note.value; save(); });
    let number = 0;
    const swap = replacing === exercise ? [
      button('Отмена замены', () => { replacing = undefined; draw(); }),
      picker(all, (x) => {
        const next = newExercise(x.id, title(x), workouts, null);
        // уже выполненные подходы остаются за старым упражнением
        const kept = exercise.sets.filter((set) => set.done);
        exercise.sets = kept;
        workout.exercises.splice(index, 1, ...(kept.length ? [exercise, next] : [next]));
        replacing = undefined;
        change();
      }),
    ] : [];
    return el('li', {},
      header,
      ...(known ? muscleLines(known) : []).map((text) => el('small', { textContent: text })),
      previous ? el('small', { textContent: `В прошлый раз: ${previous.map(setText).join(', ')}` }) : '',
      ...swap,
      el('div', { className: 'set titles' },
        el('small', { textContent: '№' }), el('small', { textContent: 'Вес, кг' }), el('small', { textContent: 'Повторения' })),
      ...exercise.sets.map((set) => setRow(exercise, set, set.warmup ? 'Р' : String(++number))),
      note);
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
      workout.exercises.push(newExercise(x.id, title(x), workouts, null));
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
    finish.before(error);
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
