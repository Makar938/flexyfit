import { exerciseCard, pickSuperset, setRow } from '../card.js';
import { loadExercises, title } from '../catalog.js';
import { getAll, put } from '../db.js';
import { el, deleteButton, durationInput, confirmButton } from '../dom.js';
import { pickExercise } from '../picker.js';
import { session } from '../sync.js';
import {
  lastSets, plannedSets, setsError, finishWorkout, templateSets, toNumber, validateTemplate, addSet, lastSetIndex, canToggle, reorder, supersetClass, tidySupersets, clock, templateFrom, MAX_SETS,
} from '../logic.js';
import { arm, autoRest, keepAwake, prime, restSeconds, REST_ENABLED } from '../timer.js';

const button = (text, onClick, props = {}) => {
  const node = el('button', { type: 'button', textContent: text, ...props });
  node.addEventListener('click', onClick);
  return node;
};

// Обновляет надпись, пока она на экране
function live(node, update) {
  update();
  const timer = setInterval(() => (node.isConnected ? update() : clearInterval(timer)), 500);
  return node;
}

const time = (iso) => new Date(iso).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
const day = (iso) => new Date(iso).toLocaleDateString('ru', { day: 'numeric', month: 'long' });

function newExercise(id, name, workouts, planned) {
  // своё время отдыха запоминается с прошлой тренировки
  const rest = workouts.filter((x) => x.finishedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .flatMap((x) => x.exercises).find((x) => x.exerciseId === id && x.rest != null)?.rest;
  return { exerciseId: id, name, note: '', ...(rest != null ? { rest } : {}), sets: plannedSets(planned, lastSets(workouts, id)) };
}

function renderStart(root, templates, workouts, all, begin) {
  const byId = new Map(all.map((x) => [x.id, x]));
  const start = (template) => begin({
    id: `workout-${crypto.randomUUID()}`,
    name: template?.name ?? '',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    note: '',
    exercises: (template?.items ?? []).map((item) => {
      const exercise = byId.get(item.exerciseId);
      return {
        ...newExercise(item.exerciseId, exercise ? title(exercise) : item.name, workouts, templateSets(item)),
        ...(item.superset ? { superset: item.superset } : {}),
      };
    }),
  });
  root.replaceChildren(el('div', { className: 'form' },
    ...(templates.length
      ? templates.map((x) => button(`Начать: ${x.name}`, () => start(x)))
      : [el('a', { href: '#templates/new', className: 'button', textContent: '+ Создать шаблон' })]),
    button('Свободная тренировка', () => start(), { className: 'primary' }),
  ));
}

// Два окна после свободной тренировки: сохранить ли её как шаблон и под каким названием.
// Сама тренировка к этому времени уже записана, поэтому окно можно просто закрыть
function offerTemplate(root, record, done) {
  const dialog = el('dialog', { className: 'dialog', ariaLabel: 'Сохранение шаблона' });
  const close = () => dialog.close();
  dialog.addEventListener('close', () => { dialog.remove(); done(); });

  const askName = () => {
    const name = el('input', { value: 'Тренировка', maxLength: 60, autocomplete: 'off', enterKeyHint: 'done' });
    const error = el('p', { className: 'error', role: 'alert' });
    const save = el('button', { type: 'submit', className: 'primary', textContent: 'Сохранить' });
    const form = el('form', { className: 'form' },
      el('label', {}, 'Название тренировки', name), error, save, button('Не сохранять', close));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      const now = new Date().toISOString();
      const template = templateFrom(record, `template-${crypto.randomUUID()}`, name.value.trim(), now);
      error.textContent = validateTemplate(template);
      if (error.textContent) return;
      save.disabled = true;
      try {
        await put('templates', template);
      } catch {
        error.textContent = 'Не удалось сохранить. Попробуйте ещё раз.';
        save.disabled = false;
        return;
      }
      // в истории тренировка называется так же; без этого шаблон всё равно сохранён
      await put('workouts', { ...record, name: template.name, updatedAt: now }).catch(() => {});
      close();
    });
    dialog.classList.add('high');
    dialog.replaceChildren(form);
    // название выделено, чтобы сразу вписать своё
    name.focus();
    name.select();
  };

  dialog.append(el('div', { className: 'form' },
    el('h3', { textContent: 'Сохранить как шаблон?' }),
    el('p', { textContent: 'Тренировка записана в историю. Из неё можно сделать шаблон и начинать с него в следующий раз.' }),
    button('Да, сохранить', askName, { className: 'primary' }),
    button('Нет', close)));
  root.append(dialog);
  dialog.showModal();
}

function renderActive(root, workout, workouts, all, finished) {
  const byId = new Map(all.map((x) => [x.id, x]));
  // карточка, которую только что развернули: её рисунок плавно увеличивается
  let toggled;
  const list = el('ol', { className: 'items' });
  const error = el('p', { className: 'error', role: 'alert' });

  const save = async () => {
    workout.updatedAt = new Date().toISOString();
    try {
      await put('workouts', workout);
    } catch {
      error.textContent = 'Не удалось сохранить. Не закрывайте приложение и повторите действие.';
    }
  };
  const change = () => { error.textContent = ''; save(); draw(); };

  const workoutRow = (exercise, set, label) => {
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
      // отдых показывается только после только что отмеченного подхода
      for (const other of workout.exercises.flatMap((x) => x.sets)) delete other.rest;
      if (REST_ENABLED && set.done && workout.exercises.some((x) => x.sets.some((other) => !other.done))) {
        prime();
        const length = exercise.rest ?? restSeconds();
        set.rest = { end: autoRest() && length ? Date.now() + length * 1000 : null };
      }
      change();
    }, {
      className: 'check-set',
      ariaLabel: `Подход ${label} выполнен`,
      ariaPressed: String(set.done),
      disabled: !canToggle(exercise.sets, exercise.sets.indexOf(set)),
    });
    return setRow({
      set,
      label,
      end: check,
      onInput: () => { error.textContent = ''; save(); },
      canDelete: exercise.sets.length > 1,
      ask: () => (set.done ? 'Уверены?' : ''),
      onDelete: () => { exercise.sets.splice(exercise.sets.indexOf(set), 1); change(); },
    });
  };

  const restRow = (exercise, set) => {
    const { end, left: paused } = set.rest;
    const seconds = () => exercise.rest ?? restSeconds();
    const row = el('div', { className: 'rest' });
    const run = (length) => () => {
      prime();
      set.rest = { end: Date.now() + length() * 1000 };
      change();
    };
    if (paused) {
      row.append(el('span', { textContent: `Пауза ${clock(paused)}` }),
        button('Продолжить', run(() => paused)),
        button('Сбросить', () => { set.rest = { end: null }; change(); }));
      return row;
    }
    if (!end) {
      // при 00:00 таймер не ставится
      const start = button('Запустить', run(seconds), { disabled: !seconds() });
      row.append(el('span', { textContent: 'Отдых' }),
        durationInput(seconds(), (value) => { exercise.rest = value; start.disabled = !value; save(); }),
        start);
      return row;
    }
    const text = el('span', {});
    const stop = button('Остановить', () => {
      set.rest = { end: null, left: Math.max(1, Math.ceil((end - Date.now()) / 1000)) };
      change();
    });
    row.append(text, stop);
    return live(row, () => {
      const left = Math.ceil((end - Date.now()) / 1000);
      text.textContent = left <= 0 ? 'Пора делать следующий подход' : `Отдых ${clock(left)}`;
      stop.hidden = left <= 0;
    });
  };

  const nameOf = (x) => (byId.has(x.exerciseId) ? title(byId.get(x.exerciseId)) : x.name);
  const actions = (exercise, index, menu) => {
    const item = (text, action, disabled = false) => button(text, () => { menu.hidePopover(); action(); }, { disabled });
    const addWarmup = () => {
      exercise.sets = addSet(exercise.sets, true);
      exercise.collapsed = false;
      change();
    };
    // удаляется последний разминочный подход
    const at = lastSetIndex(exercise.sets, true);
    const full = exercise.sets.length >= MAX_SETS;
    return [
      // после начала рабочих подходов разминка уже не нужна
      item('Добавить разминочный подход', addWarmup, full || exercise.sets.some((x) => !x.warmup && x.done)),
      confirmButton('Удалить разминочный подход', () => (exercise.sets[at].done ? 'Уверены? Подход уже выполнен' : ''), () => {
        menu.hidePopover();
        exercise.sets.splice(at, 1);
        change();
      }, { disabled: at < 0 || exercise.sets.length <= 1 }),
      item(exercise.superset ? 'Изменить суперсет' : 'Создать суперсет', () => pickSuperset({
        root, list: workout.exercises, item: exercise, nameOf, onDone: (next) => { workout.exercises = next; change(); },
      })),
      confirmButton('Удалить упражнение',
        () => (exercise.sets.some((x) => x.done) ? 'Уверены? Выполненные подходы пропадут' : ''),
        () => { menu.hidePopover(); workout.exercises.splice(index, 1); tidySupersets(workout.exercises); change(); },
        { className: 'danger' }),
    ];
  };

  const exerciseItem = (exercise, index) => {
    const known = byId.get(exercise.exerciseId);
    const open = !exercise.collapsed;
    const done = exercise.sets.filter((x) => x.done).length;

    let number = 0;
    return exerciseCard({
      root,
      id: exercise.exerciseId,
      known,
      name: nameOf(exercise),
      status: `Выполнено ${done} из ${exercise.sets.length}`,
      open,
      toggled: toggled === exercise,
      onToggle: () => {
        exercise.collapsed = open;
        toggled = exercise;
        save();
        draw();
        toggled = undefined;
      },
      onReplace: () => replace(exercise),
      actions: (menu) => actions(exercise, index, menu),
      rows: open ? exercise.sets.flatMap((set) => [
        workoutRow(exercise, set, set.warmup ? 'Р' : String(++number)),
        REST_ENABLED && set.rest ? restRow(exercise, set) : '',
      ]) : [],
      onAdd: () => { exercise.sets = addSet(exercise.sets, false); change(); },
      canAdd: exercise.sets.length < MAX_SETS,
      group: supersetClass(workout.exercises, index),
      onMove: (from, to) => {
        workout.exercises = reorder(workout.exercises, from, to);
        for (const x of workout.exercises) x.collapsed = true;
        change();
      },
      more: [noteInput(exercise)],
    });
  };
  const noteInput = (exercise) => {
    const note = el('input', {
      value: exercise.note, maxLength: 200, placeholder: 'Заметка', ariaLabel: 'Заметка к упражнению',
    });
    note.addEventListener('input', () => { exercise.note = note.value; save(); });
    return note;
  };

  function draw() {
    finish.reset();
    list.replaceChildren(...workout.exercises.map(exerciseItem));
    if (REST_ENABLED) arm(workout.exercises.flatMap((x) => x.sets).find((x) => x.rest)?.rest.end);
  }

  const pick = (onPick) => pickExercise(root, all, (x) => { byId.set(x.id, x); onPick(x); });
  const replace = (exercise) => pick((x) => {
    const next = newExercise(x.id, title(x), workouts, null);
    if (exercise.superset) next.superset = exercise.superset;
    // уже выполненные подходы остаются за старым упражнением
    const kept = exercise.sets.filter((set) => set.done);
    exercise.sets = kept;
    workout.exercises.splice(workout.exercises.indexOf(exercise), 1, ...(kept.length ? [exercise, next] : [next]));
    change();
  });
  const open = button('+ Добавить упражнение', () => pick((x) => {
    workout.exercises.push(newExercise(x.id, title(x), workouts, null));
    change();
    list.lastChild.scrollIntoView({ block: 'nearest' });
  }));
  const note = el('input', {
    value: workout.note, maxLength: 500, placeholder: 'Заметка к тренировке', ariaLabel: 'Заметка к тренировке',
  });
  note.addEventListener('input', () => { workout.note = note.value; save(); });

  const sets = () => workout.exercises.flatMap((x) => x.sets);
  const finish = confirmButton('Завершить тренировку', () => {
    const left = sets().filter((x) => !x.done).length;
    return left && sets().some((x) => x.done) ? `Уверены? Не отмечено: ${left}, они не сохранятся` : '';
  }, async () => {
    const record = finishWorkout(workout, new Date().toISOString());
    finish.before(error);
    error.textContent = record.exercises.length
      ? setsError(record.exercises.flatMap((x) => x.sets))
      : 'Отметьте хотя бы один подход или выйдите без сохранения через меню ☰.';
    if (error.textContent) return;
    finish.disabled = true;
    try {
      await put('workouts', record);
    } catch {
      finish.disabled = false;
      error.textContent = 'Не удалось сохранить. Попробуйте ещё раз.';
      return;
    }
    arm();
    navigator.storage?.persist?.();
    // без названия бывает только свободная тренировка
    if (record.name) finished();
    else offerTemplate(root, record, finished);
  }, { className: 'primary' });

  const elapsed = el('b', {});
  live(elapsed, () => {
    const passed = Date.now() - Date.parse(workout.startedAt) - (workout.pausedMs ?? 0);
    elapsed.textContent = `${Math.max(0, Math.floor(passed / 60000))} мин`;
  });

  const menu = el('div', { className: 'menu', popover: 'auto' });
  const menuButton = button('☰', () => menu.togglePopover(), { className: 'dots', ariaLabel: 'Меню тренировки' });
  const pause = async () => {
    menu.hidePopover();
    const rest = sets().find((x) => x.rest?.end);
    if (rest) {
      const left = Math.ceil((rest.rest.end - Date.now()) / 1000);
      rest.rest = left > 0 ? { end: null, left } : { end: null };
    }
    workout.paused = true;
    workout.pausedAt = new Date().toISOString();
    await save();
    finished();
  };
  const restart = () => {
    menu.hidePopover();
    for (const set of sets()) {
      set.done = false;
      delete set.rest;
    }
    workout.startedAt = new Date().toISOString();
    workout.pausedMs = 0;
    change();
    startText.textContent = heading();
  };
  const discard = async () => {
    menu.hidePopover();
    await put('workouts', { id: workout.id, deleted: true, updatedAt: new Date().toISOString() });
    finished();
  };
  menu.addEventListener('beforetoggle', (event) => {
    if (event.newState !== 'open') return;
    menu.replaceChildren(
      el('p', { textContent: 'Тренировка' }),
      button('Продолжить тренировку', () => menu.hidePopover()),
      button('Сохранить и выйти', pause),
      confirmButton('Начать заново', () => 'Уверены? Все галочки снимутся', restart),
      confirmButton('Выйти без сохранения', () => 'Уверены? Данные не сохранятся', discard, { className: 'danger' }));
  });
  const heading = () => `${workout.name || 'Тренировка'} · начало в ${time(workout.startedAt)}`;
  const startText = el('span', { textContent: heading() });

  draw();
  keepAwake(true);
  root.replaceChildren(el('div', { className: 'form' },
    el('div', { className: 'timebar' }, startText, elapsed, menuButton, menu),
    list, open, note, error, finish,
    session() ? el('small', { textContent: 'Пока тренировка идёт, она хранится только на этом устройстве. В облако попадёт после завершения или «Сохранить и выйти».' }) : ''));
}

function renderPaused(root, workout, finished) {
  const resume = button('Продолжить тренировку', async () => {
    resume.disabled = true;
    workout.pausedMs = (workout.pausedMs ?? 0) + Date.now() - Date.parse(workout.pausedAt);
    delete workout.paused;
    delete workout.pausedAt;
    workout.updatedAt = new Date().toISOString();
    await put('workouts', workout);
    finished();
  }, { className: 'primary' });
  const done = workout.exercises.flatMap((x) => x.sets).filter((x) => x.done).length;
  root.replaceChildren(el('div', { className: 'form' },
    el('p', { textContent: `Сохранена тренировка${workout.name ? ` «${workout.name}»` : ''} от ${day(workout.startedAt)}, выполнено подходов: ${done}.` }),
    resume,
    deleteButton(async () => {
      await put('workouts', { id: workout.id, deleted: true, updatedAt: new Date().toISOString() });
      finished();
    })));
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
  const unfinished = workouts.filter((x) => !x.finishedAt);
  // идущая тренировка важнее сохранённой, пришедшей с другого устройства
  const active = unfinished.find((x) => !x.paused) ?? unfinished[0];
  const training = Boolean(active) && !active.paused;
  // во время тренировки нижние вкладки скрыты
  document.body.classList.toggle('training', training);
  if (!training) {
    arm();
    keepAwake(false);
  }
  if (active) {
    if (training) renderActive(root, active, workouts, all, reload);
    else renderPaused(root, active, reload);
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
