// Вкладка «Тренировка», когда тренировка не идёт: план на неделю, прошлые тренировки, тренировка вне плана
import { bodyPicture } from '../body.js';
import { put } from '../db.js';
import { el, icon } from '../dom.js';
import {
  ALL_DAYS, bodyView, changeSlot, dateOf, dayFrom, dayIndex, dayName, DAYS_FULL, DEFAULT_PER_WEEK, fitPlan, hasPlan, newPlan, nextSlot, parseDays, planId, planSlots, templateSets, usualDays, weekOf,
} from '../logic.js';
import { getPref } from '../prefs.js';
import { stats, when } from './history.js';

const PAST = 2;

const button = (textContent, onClick, props = {}) => {
  const node = el('button', { type: 'button', textContent, ...props });
  node.addEventListener('click', onClick);
  return node;
};

// Меню снизу. fill(close) возвращает содержимое
function sheet(root, heading, fill) {
  const dialog = el('dialog', { className: 'sheet short', ariaLabel: heading });
  const shut = () => dialog.close();
  const close = icon('Закрыть', 'M6 6l12 12M18 6 6 18');
  close.addEventListener('click', shut);
  dialog.append(el('div', { className: 'sheet-head' }, el('h3', { textContent: heading }), close),
    el('div', { className: 'form sheet-body' }, ...fill(shut)));
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) shut(); });
  root.append(dialog);
  dialog.showModal();
  return dialog;
}

// Выбранная неделя помнится, пока приложение открыто
let chosen = '';

// begin(шаблон, место в плане) начинает тренировку
export function renderPlan(root, { templates, workouts, plans, all }, begin) {
  const byId = new Map(all.map((x) => [x.id, x]));
  const now = new Date();
  const weeks = [weekOf(now), weekOf(now, 1)];
  const saved = new Map(plans.filter((x) => !x.deleted).map((x) => [x.id, x]));
  const allowed = parseDays(getPref('days', ALL_DAYS));
  const usual = usualDays(Number(getPref('perweek', DEFAULT_PER_WEEK)), allowed);
  const planOf = (week) => {
    const plan = saved.get(planId(week)) ?? newPlan(week, usual);
    return fitPlan(plan, usual, planSlots(plan, workouts).filter((x) => x.status !== 'empty').map((x) => x.day));
  };
  // к концу недели без плана удобнее сразу планировать следующую
  if (!weeks.includes(chosen)) chosen = hasPlan(planOf(weeks[0])) || dayIndex(now) < 4 ? weeks[0] : weeks[1];
  const error = el('p', { className: 'error', role: 'alert' });
  const box = el('section', { className: 'week' });

  const change = async (slot, fields) => {
    const plan = changeSlot(planOf(chosen), slot.id, fields, new Date().toISOString());
    try {
      await put('plans', plan);
    } catch {
      error.textContent = 'Не удалось сохранить план. Попробуйте ещё раз.';
      return;
    }
    error.textContent = '';
    saved.set(plan.id, plan);
    draw();
  };

  const musclesOf = (items) => items.flatMap((item) => {
    const exercise = byId.get(item.exerciseId);
    const muscles = { main: exercise?.primaryMuscles ?? [], help: exercise?.secondaryMuscles ?? [] };
    return templateSets(item).map(() => muscles);
  });
  const about = (x) => `${x.items.length} упр.`;

  const templateRows = (onPick) => templates.map((x) => {
    const node = el('button', { type: 'button', className: 'plan-choice' }, bodyPicture(bodyView(musclesOf(x.items))),
      el('span', {}, el('b', { textContent: x.name }), el('small', { textContent: about(x) })));
    node.addEventListener('click', () => onPick(x));
    return node;
  });

  // тренировку на прошедший день не поставить: она сразу стала бы пропущенной. Берём сегодня или ближайший свободный
  const dayFor = (slot) => {
    const today = dayFrom(chosen, now);
    if (slot.status !== 'empty' || slot.day >= today) return slot.day;
    const busy = planSlots(planOf(chosen), workouts).filter((x) => x.status !== 'empty').map((x) => x.day);
    const free = (days) => days.find((day) => day >= today && !busy.includes(day));
    return free(allowed) ?? free(parseDays(ALL_DAYS)) ?? today;
  };

  const chooseTemplate = (slot) => sheet(root, 'Выберите шаблон', (close) => [
    ...(templates.length
      ? templateRows((x) => { close(); change(slot, { templateId: x.id, name: x.name, skipped: undefined, day: dayFor(slot) }); })
      : [el('p', { textContent: 'Готовых шаблонов пока нет. Создайте шаблон сейчас, а потом вернитесь сюда и поставьте его в план.' })]),
    el('a', { href: '#templates/new', className: templates.length ? 'button' : 'outline plan-link', textContent: '+ Создать новый шаблон' }),
  ]);

  const askReason = (slot, name) => {
    const dialog = el('dialog', { className: 'dialog high', ariaLabel: 'Пропуск тренировки' });
    const reason = el('textarea', { maxLength: 200, rows: 2, placeholder: 'Например, заболел' });
    const problem = el('p', { className: 'error', role: 'alert' });
    reason.addEventListener('input', () => { problem.textContent = ''; });
    const form = el('form', { className: 'form' },
      el('h3', { textContent: `Пропустить «${name}»?` }),
      el('label', {}, 'Почему пропускаете?', reason), problem,
      el('button', { type: 'submit', className: 'primary', textContent: 'Пропустить' }),
      button('Отмена', () => dialog.close()));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = reason.value.trim();
      if (!text) {
        problem.textContent = 'Напишите причину.';
        reason.focus();
        return;
      }
      dialog.close();
      change(slot, { skipped: text });
    });
    dialog.append(form);
    dialog.addEventListener('close', () => dialog.remove());
    root.append(dialog);
    dialog.showModal();
    reason.focus();
  };

  // Перенос на другой день; здесь же замена шаблона
  const editSlot = (slot, slots, name) => sheet(root, `Перенести «${name}»`, (close) => {
    const act = (action) => () => { close(); action(); };
    const today = chosen === weeks[0] ? dayIndex(now) : 0;
    const days = DAYS_FULL.map((text, i) => {
      const others = slots.filter((x) => x.day === i && x.id !== slot.id && x.status !== 'empty').map(nameOf);
      const node = el('button', { type: 'button', className: 'plan-move', ariaPressed: String(i === slot.day), disabled: i < today },
        el('span', {}, text, others.length ? el('small', { textContent: `Уже стоит: ${others.join(', ')}` })
          : allowed.includes(i) ? '' : el('small', { textContent: 'Не отмечен в настройках' })),
        el('small', { textContent: dateOf(chosen, i).slice(0, 5) }));
      node.addEventListener('click', act(() => { if (i !== slot.day) change(slot, { day: i, skipped: undefined }); }));
      return node;
    });
    return [
      ...(slot.status === 'skipped' && slot.day >= today ? [button('Вернуть тренировку в план', act(() => change(slot, { skipped: undefined })), { className: 'primary' })] : []),
      el('div', { className: 'plan-days' }, ...days),
      button('Выбрать другой шаблон', act(() => chooseTemplate(slot))),
      button('Убрать из плана', act(() => change(slot, { templateId: undefined, name: undefined, skipped: undefined })), { className: 'danger' }),
    ];
  });

  const templateOf = (slot) => templates.find((x) => x.id === slot.templateId);
  const nameOf = (slot) => slot.workout?.name || templateOf(slot)?.name || slot.name || 'Тренировка';

  const row = (slot, slots, next) => {
    const { status, workout } = slot;
    const template = templateOf(slot);
    const name = status === 'empty' ? '' : nameOf(slot);
    const date = button('', () => (status === 'empty' ? chooseTemplate(slot) : editSlot(slot, slots, name)), {
      className: 'plan-date', disabled: status === 'done',
      ariaLabel: `${dayName(slot.day, DAYS_FULL)}, ${dateOf(chosen, slot.day)}${status === 'done' ? '' : status === 'empty' ? ': выбрать шаблон' : ': перенести'}`,
    });
    date.append(el('b', { textContent: dayName(slot.day) }), el('small', { textContent: dateOf(chosen, slot.day).slice(0, 5) }));
    if (status === 'empty') {
      return el('li', { className: 'empty' }, date,
        button('+', () => chooseTemplate(slot), { className: 'plan-add', ariaLabel: `Выбрать шаблон: ${DAYS_FULL[slot.day]}` }));
    }
    // нажатие на название открывает шаблон для просмотра и правки, «назад» оттуда возвращает в план
    const text = status !== 'done' && template
      ? el('a', { className: 'plan-name', href: `#templates/${encodeURIComponent(template.id)}/plan` })
      : el('div', { className: 'plan-name' });
    text.append(el('h3', { textContent: name }));
    if (status === 'skipped') text.append(el('small', { textContent: `Пропущено: ${slot.skipped}` }));
    else if (status === 'missed') text.append(el('small', { textContent: 'Пропущено: день прошёл' }));
    else if (status === 'todo') text.append(el('small', { textContent: template ? about(template) : 'Шаблон удалён. Нажмите на день и выберите другой' }));
    const side = el('div', { className: 'plan-side' });
    if (status === 'done') side.append(el('a', { href: `#history/${workout.id}`, className: 'button', textContent: 'Посмотреть в истории' }));
    if (status === 'missed') side.append(button('Перенести', () => editSlot(slot, slots, name)));
    if (slot.id === next?.id) {
      side.append(
        button('Начать', () => begin(template, { id: planId(chosen), slot: slot.id }), { className: 'primary', disabled: !template }),
        button('Пропустить', () => askReason(slot, name)));
    }
    let picture = bodyPicture(bodyView(musclesOf(workout?.exercises ?? template?.items ?? [])));
    // нажатие на силуэт меняет тренировку; выполненную поменять нельзя
    if (status !== 'done') {
      picture = el('button', { type: 'button', className: 'plan-swap', ariaLabel: `Поменять тренировку «${name}»` }, picture);
      picture.addEventListener('click', () => chooseTemplate(slot));
    }
    return el('li', { className: status }, date, picture, text, side);
  };

  function draw() {
    const lists = weeks.map((week) => planSlots(planOf(week), workouts, dayFrom(week, now)));
    const at = weeks.indexOf(chosen);
    const next = nextSlot(...lists);
    const ready = hasPlan(planOf(chosen));
    const wait = at === 1 && lists[1].some((x) => x.status === 'todo') && !lists[1].includes(next);
    box.replaceChildren(
      el('div', { className: 'weeks' }, ...['Эта неделя', 'Следующая'].map((text, i) =>
        button(text, () => { chosen = weeks[i]; draw(); }, { ariaPressed: String(i === at) }))),
      el('h2', { className: 'plan-title' }, `${ready ? 'План' : 'Выбрать план'} на ${at ? 'следующую' : 'эту'} неделю`,
        el('small', { textContent: `${dateOf(chosen, 0)}–${dateOf(chosen, 6)}` })),
      el('ol', { className: 'plan-week' }, ...lists[at].map((slot) => row(slot, lists[at], next))),
      wait ? el('p', { textContent: 'Кнопка «Начать» появится, когда тренировки этой недели будут выполнены или пропущены.' }) : '',
      error);
  }

  const past = workouts.filter((x) => x.finishedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, PAST);
  const other = button('Тренировка вне плана', () => sheet(root, 'Тренировка вне плана', (close) => [
    button('Свободная тренировка', () => { close(); begin(); }, { className: 'primary' }),
    ...templateRows((x) => { close(); begin(x); }),
  ]));

  draw();
  root.replaceChildren(el('div', { className: 'form plan' }, box,
    el('section', { className: 'past' },
      el('h2', { className: 'plan-title', textContent: 'Прошлые тренировки' }),
      past.length
        ? el('ul', { className: 'list' }, ...past.map((x) => el('li', {}, el('a', { href: `#history/${x.id}` },
          el('span', {}, x.name || 'Тренировка', el('small', { textContent: when(x.startedAt) }), stats(x))))))
        : el('p', { textContent: 'Здесь появятся завершённые тренировки.' }),
      el('a', { href: '#history', className: 'outline plan-link', textContent: 'Посмотреть историю упражнений' })),
    other));
}
