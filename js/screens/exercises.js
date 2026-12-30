import { filterExercises } from '../logic.js';
import { getPref, setPref } from '../prefs.js';

const MUSCLES = {
  chest: 'Грудь', lats: 'Широчайшие', 'middle back': 'Середина спины', 'lower back': 'Поясница',
  traps: 'Трапеции', shoulders: 'Плечи', biceps: 'Бицепс', triceps: 'Трицепс', forearms: 'Предплечья',
  abdominals: 'Пресс', quadriceps: 'Квадрицепс', hamstrings: 'Задняя часть бедра', glutes: 'Ягодицы',
  adductors: 'Приводящие', abductors: 'Отводящие', calves: 'Икры', neck: 'Шея',
};
const EQUIPMENT = {
  barbell: 'Штанга', dumbbell: 'Гантели', machine: 'Тренажёр', cable: 'Блок',
  'e-z curl bar': 'EZ-гриф', 'body only': 'Свой вес', kettlebells: 'Гири', bands: 'Резинки',
  'medicine ball': 'Медбол', 'exercise ball': 'Фитбол', 'foam roll': 'Валик', other: 'Другое',
};

const filter = { query: '', muscle: getPref('muscle', ''), equipment: getPref('equipment', 'main') };
let loading;
let listScroll = 0;

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

function load() {
  loading ??= Promise.all([json('data/exercises.json'), json('data/names-ru.json')])
    .then(([list, namesRu]) => list.map((x) => ({ ...x, nameRu: namesRu[x.id] })))
    .catch((error) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

const lang = () => getPref('lang', 'ru');
const title = (x) => (lang() === 'ru' && x.nameRu) || x.name;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const names = (keys) => keys.map((key) => MUSCLES[key] ?? key).join(', ');
const summary = (x) => [names(x.primaryMuscles), EQUIPMENT[x.equipment]].filter(Boolean).join(' · ');

function select(label, value, options, onChange) {
  const node = el('select', { ariaLabel: label },
    ...options.map(([key, text]) => el('option', { value: key, textContent: text })));
  node.value = value;
  node.addEventListener('change', () => onChange(node.value));
  return node;
}

function renderList(root, all) {
  const count = el('p', { className: 'count' });
  const more = el('button', { type: 'button', className: 'more' });
  const list = el('ul', { className: 'list' });

  const update = () => {
    const found = filterExercises(all, filter)
      .sort((a, b) => title(a).localeCompare(title(b), lang(), { ignorePunctuation: true }));
    count.textContent = found.length ? `Найдено: ${found.length}` : 'Ничего не найдено';
    list.replaceChildren(...found.map((x) => el('li', {},
      el('a', { href: `#exercises/${encodeURIComponent(x.id)}` },
        el('span', { textContent: title(x) }),
        el('small', { textContent: summary(x) })))));
    // поиск не должен молча прятать упражнения вне основного набора
    const hidden = filter.equipment === 'main' && filter.query.trim()
      ? filterExercises(all, { ...filter, equipment: 'all' }).length - found.length : 0;
    more.hidden = hidden === 0;
    more.textContent = `Ещё ${hidden} вне основного набора: показать`;
  };

  const search = el('input', {
    type: 'search', placeholder: 'Поиск по названию', ariaLabel: 'Поиск', value: filter.query,
  });
  search.addEventListener('input', () => { filter.query = search.value; update(); });
  const muscle = select('Мышца', filter.muscle, [['', 'Все мышцы'], ...Object.entries(MUSCLES)],
    (value) => { filter.muscle = value; setPref('muscle', value); update(); });
  const equipment = select('Оборудование', filter.equipment,
    [['main', 'Основной набор'], ['all', 'Всё'], ...Object.entries(EQUIPMENT)],
    (value) => { filter.equipment = value; setPref('equipment', value); update(); });
  more.addEventListener('click', () => {
    filter.equipment = equipment.value = 'all';
    setPref('equipment', 'all');
    update();
  });

  root.replaceChildren(
    el('div', { className: 'filters' }, search, muscle, equipment),
    count, more, list,
  );
  update();
  scrollTo(0, listScroll);
}

function renderCard(root, exercise) {
  const back = el('a', { href: '#exercises', className: 'back', textContent: '← К списку' });
  if (!exercise) {
    root.replaceChildren(back, el('p', { textContent: 'Упражнение не найдено.' }));
    return;
  }
  const secondary = exercise.secondaryMuscles.length
    ? [el('p', { textContent: `Помогают: ${names(exercise.secondaryMuscles)}` })] : [];
  root.replaceChildren(
    back,
    el('h2', { textContent: title(exercise) }),
    // второе название помогает искать технику в интернете
    el('p', { textContent: title(exercise) === exercise.name ? exercise.nameRu ?? '' : exercise.name }),
    el('p', { textContent: summary(exercise) }),
    ...secondary,
    el('h3', { textContent: 'Техника (на английском)' }),
    el('ol', { lang: 'en' }, ...exercise.instructions.map((text) => el('li', { textContent: text }))),
  );
  scrollTo(0, 0);
}

// Возвращает функцию, которую надо вызвать при уходе со списка
export async function showExercises(root, id, isCurrent) {
  root.replaceChildren(el('p', { textContent: 'Загрузка…' }));
  let all;
  try {
    all = await load();
  } catch {
    if (isCurrent()) root.replaceChildren(el('p', { textContent: 'Не удалось загрузить список. Откройте раздел ещё раз.' }));
    return undefined;
  }
  if (!isCurrent()) return undefined;
  if (id) {
    renderCard(root, all.find((x) => x.id === id));
    return undefined;
  }
  renderList(root, all);
  return () => { listScroll = scrollY; };
}
