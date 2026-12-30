import { loadExercises, title, byPopular, muscleLines, summary } from '../catalog.js';
import { getAll, put } from '../db.js';
import { el, select, deleteButton } from '../dom.js';
import { MUSCLES } from '../labels.js';
import { filterExercises, move, validateTemplate, MAX_SETS, DEFAULT_REPS, templateSets, toNumber } from '../logic.js';

const PICK_LIMIT = 30;
// несохранённые изменения переживают переход на другую вкладку
const drafts = new Map();

const exercisesText = (count) => {
  const last = count % 10;
  const teen = count % 100 > 10 && count % 100 < 15;
  if (!teen && last === 1) return `${count} упражнение`;
  if (!teen && last >= 2 && last <= 4) return `${count} упражнения`;
  return `${count} упражнений`;
};

function renderList(root, templates) {
  const list = el('ul', { className: 'list' }, ...templates.map((x) => el('li', {},
    el('a', { href: `#templates/${encodeURIComponent(x.id)}` },
      el('span', { textContent: x.name }),
      el('small', { textContent: exercisesText(x.items.length) })))));
  root.replaceChildren(
    el('a', { href: '#templates/new', className: 'button', textContent: '+ Новый шаблон' }),
    templates.length ? list : el('p', { textContent: 'Шаблонов пока нет. Создайте первый.' }),
  );
}

function picker(all, onPick) {
  let query = '';
  let muscle = '';
  const results = el('ul', { className: 'list' });
  const note = el('p', {});

  const update = () => {
    // список появляется только после первой буквы, ищем среди всех упражнений
    if (!query.trim()) {
      note.textContent = 'Начните вводить название.';
      results.replaceChildren();
      return;
    }
    const found = filterExercises(all, { query, muscle, equipment: 'all' }).sort(byPopular);
    note.textContent = found.length > PICK_LIMIT
      ? `Показаны ${PICK_LIMIT} из ${found.length}. Уточните поиск.`
      : found.length ? '' : 'Ничего не найдено';
    results.replaceChildren(...found.slice(0, PICK_LIMIT).map((x) => {
      const button = el('button', { type: 'button', className: 'pick' },
        el('span', { textContent: title(x) }),
        el('small', { textContent: summary(x) }));
      button.addEventListener('click', () => {
        search.value = query = '';
        update();
        onPick(x);
      });
      return el('li', {}, button);
    }));
  };

  const search = el('input', { type: 'search', placeholder: 'Поиск упражнения', ariaLabel: 'Поиск упражнения' });
  search.addEventListener('input', () => { query = search.value; update(); });
  const muscles = select('Мышца', '', [['', 'Все мышцы'], ...Object.entries(MUSCLES)],
    (value) => { muscle = value; update(); });
  update();
  return el('div', { className: 'form' }, search, muscles, note, results);
}

function renderEditor(root, template, all) {
  const key = template?.id ?? 'new';
  const draft = drafts.get(key) ?? {
    name: template?.name ?? '',
    items: (template?.items ?? []).map((x) => ({ ...x, sets: templateSets(x) })),
  };
  drafts.set(key, draft);
  const byId = new Map(all.map((x) => [x.id, x]));

  const name = el('input', { value: draft.name, maxLength: 60, autocomplete: 'off', placeholder: 'Например, День ног' });
  name.addEventListener('input', () => { draft.name = name.value; });
  const items = el('ol', { className: 'items' });
  const error = el('p', { className: 'error', role: 'alert' });
  const added = el('p', { className: 'added', role: 'status' });

  const small = (text, label, onClick, disabled = false) => {
    const button = el('button', { type: 'button', textContent: text, ariaLabel: label, disabled });
    button.addEventListener('click', onClick);
    return button;
  };

  // номер упражнения, которому сейчас выбирают замену
  let replacing = -1;
  const setRow = (item, set, number) => {
    const field = (key, label, mode) => {
      const input = el('input', {
        value: set[key] ?? '', inputMode: mode, autocomplete: 'off', placeholder: '—',
        ariaLabel: `${label}, подход ${number}`,
      });
      input.addEventListener('input', () => { set[key] = input.value; });
      input.addEventListener('focus', () => input.select());
      return input;
    };
    return el('div', { className: 'set' },
      el('b', { textContent: number }),
      field('weight', 'Вес', 'decimal'),
      field('reps', 'Повторения', 'numeric'),
      small('✕', `Убрать подход ${number}`, () => { item.sets.splice(number - 1, 1); drawItems(); },
        item.sets.length <= 1));
  };
  const drawItems = () => {
    items.replaceChildren(...draft.items.map((item, index) => {
      const exercise = byId.get(item.exerciseId);
      const shift = (delta) => { replacing = -1; draft.items = move(draft.items, index, delta); drawItems(); };
      const addSet = small('+ Подход', 'Добавить подход', () => {
        // новый подход повторяет последний, чтобы менять только отличия
        item.sets.push({ ...item.sets.at(-1) });
        drawItems();
      }, item.sets.length >= MAX_SETS);
      addSet.className = 'add-set';
      const replace = small(replacing === index ? 'Отмена замены' : 'Заменить', 'Заменить упражнение', () => {
        replacing = replacing === index ? -1 : index;
        drawItems();
      });
      replace.className = 'wide';
      return el('li', {},
        el('span', { textContent: exercise ? title(exercise) : `${item.name} (удалено)` }),
        ...(exercise ? muscleLines(exercise).map((text) => el('small', { textContent: text })) : []),
        el('div', { className: 'set head' },
          el('small', { textContent: '№' }), el('small', { textContent: 'Вес, кг' }),
          el('small', { textContent: 'Повторения' })),
        ...item.sets.map((set, i) => setRow(item, set, i + 1)),
        addSet,
        el('div', { className: 'controls' },
          replace,
          small('↑', 'Выше', () => shift(-1), index === 0),
          small('↓', 'Ниже', () => shift(1), index === draft.items.length - 1),
          small('✕', 'Убрать из шаблона', () => { replacing = -1; draft.items.splice(index, 1); drawItems(); })),
        replacing === index ? picker(all, (x) => {
          Object.assign(item, { exerciseId: x.id, name: title(x) });
          replacing = -1;
          drawItems();
        }) : '');
    }));
  };

  const open = el('button', { type: 'button', textContent: '+ Добавить упражнение' });
  const panel = el('div', {});
  open.addEventListener('click', () => {
    if (panel.firstChild) {
      panel.replaceChildren();
      added.textContent = '';
      open.textContent = '+ Добавить упражнение';
      return;
    }
    open.textContent = 'Готово, закрыть список';
    panel.replaceChildren(picker(all, (x) => {
      draft.items.push({ exerciseId: x.id, name: title(x), sets: templateSets({ reps: DEFAULT_REPS }) });
      added.textContent = `Добавлено: ${title(x)}. Всего: ${draft.items.length}.`;
      drawItems();
    }));
  });

  const save = el('button', { type: 'button', className: 'primary', textContent: 'Сохранить шаблон' });
  save.addEventListener('click', async () => {
    const record = {
      id: template?.id ?? `template-${crypto.randomUUID()}`,
      name: draft.name.trim(),
      items: draft.items.map(({ exerciseId, name: itemName, sets }) => ({
        exerciseId,
        name: itemName,
        sets: sets.map((x) => ({ weight: toNumber(x.weight), reps: toNumber(x.reps) })),
      })),
      updatedAt: new Date().toISOString(),
    };
    error.textContent = validateTemplate(record);
    if (error.textContent) return;
    save.disabled = true;
    try {
      await put('templates', record);
    } catch {
      error.textContent = 'Не удалось сохранить. Попробуйте ещё раз.';
      save.disabled = false;
      return;
    }
    navigator.storage?.persist?.();
    drafts.delete(key);
    location.replace('#templates');
  });

  const back = el('a', { href: '#templates', className: 'back', textContent: '← Отмена' });
  back.addEventListener('click', () => drafts.delete(key));
  const remove = template
    ? deleteButton('Удалить этот шаблон? Вернуть его будет нельзя.', async () => {
      await put('templates', { id: template.id, deleted: true, updatedAt: new Date().toISOString() });
      drafts.delete(key);
      location.replace('#templates');
    })
    : [];

  drawItems();
  root.replaceChildren(
    back,
    el('div', { className: 'form' },
      el('label', {}, 'Название шаблона', name),
      items, open, added, panel, error, save, ...remove),
  );
  scrollTo(0, 0);
}

export async function showTemplates(root, id, isCurrent) {
  root.replaceChildren(el('p', { textContent: 'Загрузка…' }));
  let templates;
  let all;
  try {
    [templates, all] = await Promise.all([getAll('templates'), id ? loadExercises() : []]);
  } catch {
    if (isCurrent()) root.replaceChildren(el('p', { textContent: 'Не удалось загрузить шаблоны. Откройте раздел ещё раз.' }));
    return;
  }
  if (!isCurrent()) return;
  templates = templates.filter((x) => !x.deleted)
    .sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));
  const template = templates.find((x) => x.id === id);
  if (id === 'new' || template) renderEditor(root, template, all);
  else renderList(root, templates);
}
