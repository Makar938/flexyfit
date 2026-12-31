import { loadExercises, title, muscleLines } from '../catalog.js';
import { getAll, put } from '../db.js';
import { el, deleteButton, durationInput, confirmButton } from '../dom.js';
import { pictures } from '../pictures.js';
import { picker } from '../picker.js';
import { session } from '../sync.js';
import {
  lastSets, plannedSets, setsError, finishWorkout, templateSets, toNumber, validateTemplate, addSet, lastSetIndex, canToggle, clock, templateFrom, MAX_SETS,
} from '../logic.js';
import { exerciseInfo } from './exercises.js';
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
      return newExercise(item.exerciseId, exercise ? title(exercise) : item.name, workouts, templateSets(item));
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

// Описание упражнения поверх тренировки
function showInfo(root, exercise) {
  const dialog = el('dialog', { className: 'dialog info', ariaLabel: title(exercise) });
  const close = button('✕', () => dialog.close(), { className: 'dots', ariaLabel: 'Закрыть' });
  dialog.append(close, ...exerciseInfo(exercise));
  dialog.addEventListener('close', () => dialog.remove());
  // касание вне окна тоже закрывает
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  root.append(dialog);
  dialog.showModal();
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
    return el('div', { className: `set${set.done ? ' done' : ''}` },
      el('b', { textContent: label }), field('weight', 'Вес', 'decimal'), field('reps', 'Повторения', 'numeric'), check);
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

    const toggle = () => { exercise.collapsed = open; save(); draw(); };
    const arrow = button(open ? '▾' : '▸', toggle,
      { className: 'arrow', ariaExpanded: String(open), ariaLabel: `${open ? 'Свернуть' : 'Развернуть'}: ${name}` });
    // у удалённого упражнения описания нет
    const info = known ? () => showInfo(root, known) : toggle;
    const head = button('', info, { className: 'head' });
    head.append(
      el('span', {},
        el('span', { textContent: name }),
        el('small', { textContent: `Выполнено ${done} из ${exercise.sets.length}` })));
    const menu = el('div', { className: 'menu', popover: 'auto' });
    const dots = button('⋮', () => menu.togglePopover(), { className: 'dots', ariaLabel: `Действия: ${name}` });
    // содержимое строится заново, чтобы не оставались старые вопросы подтверждения
    menu.addEventListener('beforetoggle', (event) => {
      if (event.newState === 'open') menu.replaceChildren(el('p', { textContent: name }), ...actions(exercise, index, menu));
    });
    const header = el('div', { className: 'exercise' }, arrow, head, dots, menu);
    if (!open) return el('li', {}, header);

    const photo = button('', info, { className: 'photo', ariaLabel: `Описание: ${name}` });
    photo.append(pictures(exercise.exerciseId, true));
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
      photo,
      ...(known ? muscleLines(known) : []).map((text) => el('small', { textContent: text })),
      ...swap,
      el('div', { className: 'set titles' },
        el('small', { textContent: '№' }), el('small', { textContent: 'Вес, кг' }), el('small', { textContent: 'Повторения' })),
      ...exercise.sets.flatMap((set) => [
        setRow(exercise, set, set.warmup ? 'Р' : String(++number)),
        REST_ENABLED && set.rest ? restRow(exercise, set) : '',
      ]),
      note);
  };

  function draw() {
    finish.reset();
    list.replaceChildren(...workout.exercises.map(exerciseItem));
    if (REST_ENABLED) arm(workout.exercises.flatMap((x) => x.sets).find((x) => x.rest)?.rest.end);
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
      confirmButton('Начать заново', () => 'Снять все галочки и начать отсчёт заново?', restart),
      confirmButton('Выйти без сохранения', () => 'Записи пропадут. Точно выйти?', discard, { className: 'danger' }));
  });
  const heading = () => `${workout.name || 'Тренировка'} · начало в ${time(workout.startedAt)}`;
  const startText = el('span', { textContent: heading() });

  draw();
  keepAwake(true);
  root.replaceChildren(el('div', { className: 'form' },
    el('div', { className: 'timebar' }, startText, elapsed, menuButton, menu),
    list, open, adder, note, error, finish,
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
    ...deleteButton('Удалить сохранённую тренировку? Записи пропадут.', async () => {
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
