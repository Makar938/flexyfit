// Карточка упражнения: одинаковая в тренировке и в шаблоне
import { muscleLines, title } from './catalog.js';
import { confirmButton, el, icon } from './dom.js';
import { followFirst, setSuperset } from './logic.js';
import { pictures, thumb } from './pictures.js';
import { exerciseInfo } from './screens/exercises.js';

const TRASH_WIDTH = 84;

const button = (textContent, onClick, props = {}) => {
  const node = el('button', { type: 'button', textContent, ...props });
  node.addEventListener('click', onClick);
  return node;
};

// Описание упражнения поверх экрана
export function showInfo(root, exercise) {
  const dialog = el('dialog', { className: 'dialog info', ariaLabel: title(exercise) });
  const close = button('✕', () => dialog.close(), { className: 'dots', ariaLabel: 'Закрыть' });
  dialog.append(close, ...exerciseInfo(exercise));
  dialog.addEventListener('close', () => dialog.remove());
  // касание вне окна тоже закрывает
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  root.append(dialog);
  dialog.showModal();
}

// Свайп вправо открывает корзину слева от подхода, влево закрывает
function swipeable(row, trash) {
  const box = el('div', { className: 'swipe' }, trash, row);
  let start;
  let shift = 0;
  let dragging = false;
  const place = (x) => { row.style.transform = x ? `translateX(${x}px)` : ''; };
  const settle = (x) => {
    shift = x;
    trash.inert = !x;
    if (!x) trash.reset();
    place(x);
  };
  settle(0);
  row.addEventListener('pointerdown', (event) => {
    dragging = false;
    start = event.button === 0 ? { x: event.clientX, y: event.clientY } : undefined;
  });
  row.addEventListener('pointermove', (event) => {
    if (!start) return;
    const x = event.clientX - start.x;
    if (!dragging) {
      const y = Math.abs(event.clientY - start.y);
      if (Math.max(Math.abs(x), y) < 10) return;
      // вертикальное движение листает страницу
      if (y > Math.abs(x) || (x < 0 && !shift)) {
        start = undefined;
        return;
      }
      dragging = true;
      row.setPointerCapture(event.pointerId);
      box.classList.add('dragging');
    }
    place(Math.min(TRASH_WIDTH + 20, Math.max(0, shift + x)));
  });
  const end = (event) => {
    if (dragging) {
      box.classList.remove('dragging');
      settle(event.type === 'pointerup' && shift + event.clientX - start.x > TRASH_WIDTH / 2 ? TRASH_WIDTH : 0);
    }
    start = undefined;
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
  // нажатие сразу после свайпа ничего не отмечает, а по сдвинутой строке возвращает её на место
  row.addEventListener('click', (event) => {
    if (!dragging && !shift) return;
    event.preventDefault();
    event.stopPropagation();
    if (!dragging) settle(0);
    dragging = false;
  }, true);
  return box;
}

// sets: все подходы упражнения; end: что стоит справа (галочка); ask: вопрос перед удалением или пустая строка
export function setRow({ sets, set, label, end = '', onInput, canDelete, ask = () => '', onDelete }) {
  const field = (key, name, mode) => {
    const input = el('input', {
      value: String(set[key] ?? '').replace('.', ','), autocomplete: 'off', placeholder: '—',
      inputMode: mode, ariaLabel: `${name}, подход ${label}`,
    });
    input.dataset.key = key;
    input.addEventListener('input', () => {
      set[key] = input.value;
      if (followFirst(sets, set, key)) {
        // поля стоят в том же порядке, что и подходы
        input.closest('.items > li').querySelectorAll(`[data-key="${key}"]`).forEach((field, i) => {
          if (field !== input) field.value = String(sets[i][key] ?? '').replace('.', ',');
        });
      }
      onInput();
    });
    input.addEventListener('focus', () => input.select());
    return input;
  };
  const row = el('div', { className: `set${set.done ? ' done' : ''}${end ? '' : ' plain'}` },
    el('b', { textContent: label }), field('weight', 'Вес', 'decimal'), field('reps', 'Повторения', 'numeric'), end);
  const bin = icon('', 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5').firstChild;
  return swipeable(row, confirmButton(bin, ask, onDelete, {
    className: 'trash', ariaLabel: `Удалить подход ${label}`, disabled: !canDelete,
  }));
}

// Карточку тянут за ⋮. Пока её двигают, все карточки свёрнуты (класс sorting в app.css)
function sortable(dots, onMove) {
  const GAP = 10;
  const EDGE = 90;
  let start;
  let drag;
  let y;
  let moved = false;

  const begin = () => {
    const card = dots.closest('.items > li');
    const list = card.parentElement;
    const cards = [...list.children];
    list.classList.add('sorting');
    card.classList.add('dragged');
    const middle = () => { const box = dots.getBoundingClientRect(); return box.top + box.height / 2; };
    // страница стала короче: возвращаем карточку под палец
    scrollBy(0, middle() - start.y);
    const boxes = cards.map((x) => {
      const box = x.getBoundingClientRect();
      return { top: box.top + scrollY, height: box.height };
    });
    const from = cards.indexOf(card);
    drag = { list, card, cards, boxes, from, to: from, grab: middle() + scrollY - boxes[from].top };
    requestAnimationFrame(tick);
  };
  const place = () => {
    const { card, cards, boxes, from, grab } = drag;
    const own = boxes[from];
    const end = boxes.at(-1).top + boxes.at(-1).height - own.height;
    const top = Math.min(end + GAP, Math.max(boxes[0].top - GAP, y + scrollY - grab));
    card.style.transform = `translateY(${top - own.top}px)`;
    drag.to = from;
    cards.forEach((x, i) => {
      if (i === from) return;
      const half = boxes[i].top + boxes[i].height / 2;
      // соседи уступают место, когда край карточки прошёл их середину
      const shift = i < from && top < half ? 1 : i > from && top + own.height > half ? -1 : 0;
      drag.to -= shift;
      x.style.transform = shift ? `translateY(${shift * (own.height + GAP)}px)` : '';
    });
  };
  // у края экрана страница листается сама
  const tick = () => {
    if (!drag) return;
    const step = y < EDGE ? -8 : y > innerHeight - EDGE ? 8 : 0;
    if (step) {
      scrollBy(0, step);
      place();
    }
    requestAnimationFrame(tick);
  };
  const finish = (save) => {
    const last = drag;
    start = undefined;
    drag = undefined;
    if (!last) return;
    last.list.classList.remove('sorting');
    last.card.classList.remove('dragged');
    for (const x of last.cards) x.style.transform = '';
    if (save) onMove(last.from, last.to);
  };

  dots.addEventListener('pointerdown', (event) => {
    moved = false;
    start = event.button === 0 && !drag ? { x: event.clientX, y: event.clientY } : undefined;
  });
  dots.addEventListener('pointermove', (event) => {
    if (!start) return;
    y = event.clientY;
    if (!drag) {
      if (Math.hypot(event.clientX - start.x, y - start.y) < 8) return;
      moved = true;
      dots.setPointerCapture(event.pointerId);
      begin();
    }
    place();
  });
  dots.addEventListener('pointerup', () => finish(true));
  dots.addEventListener('pointercancel', () => finish(false));
  // после перетаскивания меню не открывается
  dots.addEventListener('click', (event) => { if (moved) event.stopImmediatePropagation(); }, true);
}

// Меню снизу: с какими из уже добавленных упражнений объединить item. onDone получает новый порядок списка
export function pickSuperset({ root, list, item, nameOf, onDone }) {
  const others = list.filter((x) => x !== item);
  const chosen = new Set(others.filter((x) => item.superset && x.superset === item.superset));
  const dialog = el('dialog', { className: 'sheet short', ariaLabel: 'Суперсет' });
  const close = icon('Закрыть', 'M6 6l12 12M18 6 6 18');
  close.addEventListener('click', () => dialog.close());
  const done = button('', () => {
    dialog.close();
    onDone(setSuperset(list, item, [...chosen], crypto.randomUUID()));
  }, { className: 'primary' });
  const update = () => {
    done.textContent = !item.superset ? 'Создать суперсет' : chosen.size ? 'Сохранить суперсет' : 'Убрать суперсет';
    done.disabled = !item.superset && !chosen.size;
  };
  const rows = others.map((x) => {
    const row = button('', () => {
      if (!chosen.delete(x)) chosen.add(x);
      row.ariaPressed = String(chosen.has(x));
      update();
    }, { className: 'pick', ariaPressed: String(chosen.has(x)) });
    row.append(thumb(x.exerciseId), el('span', { textContent: nameOf(x) }));
    return el('li', {}, row);
  });
  update();
  dialog.append(
    el('div', { className: 'sheet-head' }, el('h3', { textContent: 'Выберите упражнения для суперсета' }), close),
    el('p', { textContent: others.length ? `Вместе с «${nameOf(item)}»` : 'Сначала добавьте ещё хотя бы одно упражнение.' }),
    el('ul', { className: 'list' }, ...rows),
    others.length ? el('div', { className: 'sheet-foot' }, done) : '');
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  root.append(dialog);
  dialog.showModal();
  close.focus();
}

/* known: упражнение из библиотеки или undefined, если его удалили; toggled: карточку только что развернули;
   actions(menu): кнопки меню ⋮; rows: строки подходов; plain: строки без галочки;
   group: классы суперсета; onMove(from, to): карточку перетащили.
   Без actions и onAdd карточку можно только смотреть */
export function exerciseCard({ root, id, known, name, status, open, toggled, onToggle, onReplace, actions, rows, plain, onAdd, canAdd, group = '', onMove, more = [] }) {
  const head = button('', onToggle, { className: 'head', ariaExpanded: String(open) });
  // в развёрнутой карточке маленький рисунок скрыт (app.css)
  head.append(thumb(id),
    el('span', {}, el('span', { textContent: name }), el('small', { textContent: status })));
  const menu = el('div', { className: 'menu', popover: 'auto' });
  const dots = button('⋮', () => menu.togglePopover(), { className: 'dots', ariaLabel: `Действия: ${name}` });
  if (onMove) sortable(dots, onMove);
  // содержимое строится заново, чтобы не оставались старые вопросы подтверждения
  menu.addEventListener('beforetoggle', (event) => {
    if (event.newState === 'open') menu.replaceChildren(el('p', { textContent: name }), ...actions(menu));
  });
  const swap = icon(`Заменить: ${name}`, 'M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7');
  swap.addEventListener('click', onReplace);
  const header = el('div', { className: 'exercise' }, head, ...(actions ? [open ? swap : '', dots, menu] : []));
  if (!open) return el('li', { className: group }, header);

  // описание открывает только рисунок; если его нет, на кнопке надпись (app.css)
  const photo = known ? button('', () => showInfo(root, known), { className: 'photo', ariaLabel: `Описание: ${name}` }) : '';
  if (known) photo.append(pictures(id, true));
  return el('li', { className: `${group}${toggled ? ' grow' : ''}` },
    header,
    photo,
    ...(known ? muscleLines(known) : []).map((text) => el('small', { textContent: text })),
    el('div', { className: `set titles${plain ? ' plain' : ''}` },
      el('small', { textContent: '№' }), el('small', { textContent: 'Вес, кг' }), el('small', { textContent: 'Повторения' })),
    ...rows,
    onAdd ? button('+ Добавить подход', onAdd, { className: 'add-set', disabled: !canAdd }) : '',
    ...more);
}
