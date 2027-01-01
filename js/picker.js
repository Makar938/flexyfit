// Список упражнений с поиском и фильтром: для вкладки «Упражнения» и для выбора упражнения
import { showInfo } from './card.js';
import { loadExercises, title, byTitle, byPopular, isPopular, summary } from './catalog.js';
import { el, icon } from './dom.js';
import { MUSCLES, EQUIPMENT } from './labels.js';
import { filterExercises, sortExercises } from './logic.js';
import { lacksPicture, openPictures, thumb } from './pictures.js';
import { setPref } from './prefs.js';
import { renderForm } from './screens/exercise-form.js';

const SORTS = [['popular', 'По популярности'], ['name', 'По алфавиту'], ['equipment', 'По инвентарю']];
const SHORT = 10;

// wide: искать и вне основного набора, когда инвентарь не выбран
// function, а не const: модули загружают друг друга по кругу
export function listState(fields = {}) {
  return {
    query: '', muscles: [], equipment: [], sort: 'popular', wide: false, expanded: false, showPlain: false, showHidden: false, ...fields,
  };
}

const picked = (state) => state.muscles.length + state.equipment.length > 0;
function matching(all, state, everything = state.wide) {
  const search = (equipment) => filterExercises(all, { query: state.query, muscle: state.muscles, equipment });
  if (state.equipment.length) return search(state.equipment);
  const main = everything ? [] : search('main');
  // для шеи, например, в основном наборе ничего нет
  return main.length ? main : search('all');
}

// Сначала видна только часть списка: первые 10 для выбранного в фильтре, иначе популярные и свои
function shortList(found, state) {
  const main = picked(state) ? [] : found.filter((x) => isPopular(x) || x.custom);
  return main.length >= SHORT ? main : found.slice(0, SHORT);
}

// onCreate(название): создать своё, если поиск ничего не нашёл
// saved: запоминать фильтр на устройстве; onPick: нажатие выбирает упражнение, а не открывает карточку; onInfo: нажатие на рисунок
export function exerciseBrowser(all, state, { saved = false, withHidden = false, onPick, onInfo, onCreate, toTop }) {
  const remember = (key, value) => { if (saved) setPref(key, value); };
  const startWide = !saved;
  const count = el('p', { className: 'count' });
  const list = el('ul', { className: 'list' });
  const extra = (action) => {
    const node = el('button', { type: 'button', className: 'more' });
    node.addEventListener('click', () => { action(); update(); });
    return node;
  };
  const expand = extra(() => { state.expanded = true; });
  const more = extra(() => { state.wide = true; });
  const plainToggle = extra(() => { state.showPlain = !state.showPlain; });
  const hiddenToggle = extra(() => { state.showHidden = !state.showHidden; });
  const create = extra(() => onCreate(state.query.trim()));
  const row = (x) => {
    const content = [thumb(x.id), el('span', {}, title(x), el('small', { textContent: summary(x) }))];
    if (!onPick) return el('li', {}, el('a', { href: `#exercises/${encodeURIComponent(x.id)}` }, ...content));
    const [picture, text] = content;
    const info = el('button', { type: 'button', className: 'peek', ariaLabel: `Описание: ${title(x)}` }, picture);
    info.addEventListener('click', () => onInfo(x));
    const node = el('button', { type: 'button', className: 'pick' }, text);
    node.addEventListener('click', () => onPick(x));
    return el('li', { className: 'choice' }, info, node);
  };

  const update = () => {
    const hiddenCount = withHidden ? all.filter((x) => x.hidden).length : 0;
    if (!hiddenCount) state.showHidden = false;
    hiddenToggle.hidden = hiddenCount === 0;
    hiddenToggle.textContent = state.showHidden ? '← Вернуться к списку' : `Скрытые: ${hiddenCount}`;
    // в скрытых фильтры не действуют, чтобы ничего не потерялось
    const matched = state.showHidden ? all.filter((x) => x.hidden) : matching(all, state);
    // упражнения без рисунка открывает кнопка; свои видны всегда
    const plain = state.showHidden ? [] : matched.filter((x) => !x.custom && lacksPicture(x.id));
    const found = (state.showPlain ? matched : matched.filter((x) => !plain.includes(x)))
      .sort(state.showHidden ? byTitle : byPopular);
    // при поиске и в скрытых видно сразу всё найденное
    const shown = state.expanded || state.showHidden || state.query.trim() ? found : shortList(found, state);
    const ordered = state.showHidden ? shown : sortExercises(shown, state.sort, { byTitle, byPopular, equipment: Object.keys(EQUIPMENT) });
    const short = shown.length < found.length;
    expand.hidden = !short;
    expand.textContent = `${picked(state) ? 'Развернуть список: ещё' : 'Показать остальные:'} ${found.length - shown.length}`;
    plainToggle.hidden = short || plain.length === 0;
    plainToggle.textContent = state.showPlain ? 'Скрыть упражнения без рисунков' : `Показать без рисунков: ${plain.length}`;
    const chosen = state.showHidden ? [] : [
      state.muscles.map((key) => MUSCLES[key]).join(', '),
      state.equipment.map((key) => EQUIPMENT[key]).join(', '),
      state.sort !== 'popular' && SORTS.find(([key]) => key === state.sort)?.[1].toLowerCase(),
    ].filter(Boolean);
    // выбранное в меню видно и когда меню закрыто
    filterButton.classList.toggle('active', chosen.length > 0);
    for (const mark of marks) mark();
    ready.textContent = found.length ? `Показать: ${found.length}` : 'Ничего не найдено';
    count.textContent = short ? `Показано ${shown.length} из ${found.length}`
      : found.length ? `Найдено: ${found.length}` : 'Ничего не найдено';
    if (chosen.length) count.textContent += ` · ${chosen.join(' · ')}`;
    list.replaceChildren(...ordered.flatMap((x, i) => {
      const group = !state.showHidden && state.sort === 'equipment' && x.equipment !== ordered[i - 1]?.equipment;
      return group ? [el('li', { className: 'group', textContent: EQUIPMENT[x.equipment] ?? 'Без инвентаря' }), row(x)] : [row(x)];
    }));
    // список не должен молча прятать упражнения вне основного набора
    const hidden = !state.showHidden && !short && !state.wide && !state.equipment.length
      ? matching(all, state, true)
        .filter((x) => state.showPlain || x.custom || !lacksPicture(x.id)).length - found.length : 0;
    create.hidden = found.length > 0 || !state.query.trim() || state.showHidden;
    create.textContent = `+ Добавить своё: «${state.query.trim()}»`;
    more.hidden = hidden === 0;
    more.textContent = `Ещё ${hidden} вне основного набора: показать`;
  };

  const search = el('input', { type: 'search', ariaLabel: 'Поиск', value: state.query });
  search.addEventListener('input', () => { state.query = search.value; update(); });
  const menu = el('div', { className: 'menu filter', popover: 'auto' });
  const filterButton = icon('Фильтр и сортировка', 'M4 6h16M7 12h10M10 18h4');
  filterButton.addEventListener('click', () => menu.togglePopover());
  // плитки одной категории: каждая знает, как показать, что она выбрана
  const marks = [];
  const tiles = (heading, options, isOn, choose) => el('section', {},
    el('h3', { textContent: heading }),
    el('div', { className: 'tiles' }, ...options.map(([key, text]) => {
      const node = el('button', { type: 'button', textContent: text });
      marks.push(() => { node.ariaPressed = String(isOn(key)); });
      node.addEventListener('click', () => { choose(key); update(); });
      return node;
    })));
  // можно выбрать несколько; повторное нажатие снимает выбор
  const several = (field, pref) => (key) => {
    const list = state[field];
    state[field] = list.includes(key) ? list.filter((x) => x !== key) : [...list, key];
    remember(pref, state[field].join(','));
    state.expanded = false;
    state.wide = startWide;
  };
  const reset = el('button', { type: 'button', textContent: 'Сбросить' });
  reset.addEventListener('click', () => {
    Object.assign(state, { expanded: false, wide: startWide, sort: 'popular', muscles: [], equipment: [] });
    for (const [key, value] of [['sort', 'popular'], ['muscles', ''], ['tools', '']]) remember(key, value);
    update();
  });
  const ready = el('button', { type: 'button', className: 'primary' });
  ready.addEventListener('click', () => { menu.hidePopover(); toTop(); });

  menu.append(
    tiles('Focus Area', Object.entries(MUSCLES), (key) => state.muscles.includes(key), several('muscles', 'muscles')),
    tiles('Equipment', Object.entries(EQUIPMENT), (key) => state.equipment.includes(key), several('equipment', 'tools')),
    tiles('Сортировка', SORTS, (key) => key === state.sort, (key) => { state.sort = key; remember('sort', key); }),
    el('div', { className: 'bottom' }, reset, ready));
  update();
  if (!lacksPicture('')) openPictures().then(() => { if (list.isConnected) update(); });
  return { search, filterButton, menu, update, results: [count, list, create, expand, more, plainToggle, hiddenToggle] };
}

// Меню выбора выезжает снизу и закрывается после выбора
export function pickExercise(root, all, onPick) {
  const dialog = el('dialog', { className: 'sheet', ariaLabel: 'Выбор упражнения' });
  const { search, filterButton, menu, results } = exerciseBrowser(all, listState({ wide: true }), {
    toTop: () => { dialog.scrollTop = 0; },
    onPick: (x) => { dialog.close(); onPick(x); },
    onInfo: (x) => showInfo(root, x),
    // новое упражнение создаётся здесь же и сразу выбирается
    onCreate: (name) => {
      const content = [...dialog.childNodes];
      const form = el('div', { className: 'sheet-form' });
      dialog.replaceChildren(form);
      renderForm(form, undefined, all, {
        name,
        onCancel: () => dialog.replaceChildren(...content),
        onSaved: async (id) => {
          const added = (await loadExercises()).find((x) => x.id === id);
          all.push(added);
          dialog.close();
          onPick(added);
        },
      });
      dialog.scrollTop = 0;
    },
  });
  const close = icon('Закрыть', 'M6 6l12 12M18 6 6 18');
  close.addEventListener('click', () => dialog.close());
  filterButton.append('Фильтр');
  dialog.append(el('div', { className: 'sheet-head' }, search, close, filterButton), menu, ...results);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  root.append(dialog);
  dialog.showModal();
  // иначе поле поиска сразу откроет клавиатуру
  close.focus();
}
