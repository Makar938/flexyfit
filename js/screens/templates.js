import { exerciseCard, pickSuperset, setRow } from '../card.js';
import { loadExercises, title } from '../catalog.js';
import { getAll, put } from '../db.js';
import { el, confirmButton, deleteButton, icon } from '../dom.js';
import { pickExercise } from '../picker.js';
import { addSet, plural, reorder, setText, supersetClass, tidySupersets, validateTemplate, MAX_SETS, templateSets, toNumber } from '../logic.js';

// открытый редактор: { hash, draft, changed, save }
let editor;
let asking;

// При уходе из редактора с изменениями спрашивает, что с ними делать. false: остаёмся в редакторе
export function leaveTemplate() {
  if (!editor || location.hash === editor.hash) return Promise.resolve(true);
  if (!editor.changed()) {
    editor = undefined;
    return Promise.resolve(true);
  }
  asking ??= askToSave(editor).then((leave) => {
    if (leave) editor = undefined;
    else history.replaceState(null, '', editor.hash);
    return leave;
  }).finally(() => { asking = undefined; });
  return asking;
}

function askToSave({ draft, save }) {
  return new Promise((resolve) => {
    let leave = false;
    const dialog = el('dialog', { className: 'dialog high', ariaLabel: 'Сохранение шаблона' });
    const button = (textContent, className, action) => {
      const node = el('button', { type: 'button', textContent, className });
      node.addEventListener('click', action);
      return node;
    };
    const finish = (value) => { leave = value; dialog.close(); };
    const error = el('p', { className: 'error', role: 'alert' });
    const name = el('input', { value: draft.name, maxLength: 60, autocomplete: 'off', placeholder: 'Например, День ног' });
    name.addEventListener('input', () => { draft.name = name.value; });
    const keep = button('Сохранить', 'primary', async () => {
      keep.disabled = true;
      error.textContent = await save();
      keep.disabled = false;
      if (!error.textContent) finish(true);
    });
    dialog.append(el('div', { className: 'form' },
      el('h3', { textContent: 'Сохранить шаблон?' }),
      el('label', {}, 'Название шаблона', name),
      error, keep,
      button('Не сохранять', 'danger', () => finish(true)),
      button('Вернуться к шаблону', '', () => finish(false))));
    dialog.addEventListener('close', () => { dialog.remove(); resolve(leave); });
    document.body.append(dialog);
    dialog.showModal();
    if (draft.name) keep.focus();
  });
}

// шаблон длиннее (название упражнения и каждый подход это строка) в списке показан не целиком
const MAX_ROWS = 6;

const setsText = (count) => plural(count, 'подход', 'подхода', 'подходов');

// Каждый шаблон отдельным блоком: упражнения колонкой, под каждым его подходы
function renderList(root, templates, all) {
  const byId = new Map(all.map((x) => [x.id, x]));
  const list = el('ul', { className: 'plans' }, ...templates.map((x) => {
    const sets = x.items.map(templateSets);
    const total = sets.flat().length;
    const lines = el('ol', {}, ...x.items.map((item, i) => el('li', { className: supersetClass(x.items, i) },
      el('span', { textContent: byId.has(item.exerciseId) ? title(byId.get(item.exerciseId)) : item.name }),
      el('small', { textContent: setsText(sets[i].length) }),
      el('div', { className: 'plan-sets' },
        ...sets[i].map((set, at) => el('span', {}, el('b', { textContent: at + 1 }), setText(set)))))));
    const long = x.items.length + total > MAX_ROWS;
    const more = el('button', { type: 'button', className: 'more' });
    const fold = (short) => {
      lines.classList.toggle('short', short);
      more.ariaExpanded = String(!short);
      more.textContent = short ? 'Показать полностью' : 'Свернуть';
    };
    more.addEventListener('click', () => {
      fold(!lines.classList.contains('short'));
      more.closest('li').scrollIntoView({ block: 'nearest' });
    });
    if (long) fold(true);
    return el('li', {},
      el('a', { href: `#templates/${encodeURIComponent(x.id)}` },
        el('h3', { textContent: x.name }),
        el('p', { textContent: `${plural(x.items.length, 'упражнение', 'упражнения', 'упражнений')} · ${setsText(total)}` }),
        el('p', { className: 'plan-note', textContent: x.note ?? '' }),
        lines),
      long ? more : '');
  }));
  root.replaceChildren(
    el('a', { href: '#templates/new', className: 'button', textContent: '+ Новый шаблон' }),
    templates.length ? list : el('p', { textContent: 'Шаблонов пока нет. Создайте первый.' }),
  );
}

const removeButton = (template, done) => deleteButton(async () => {
  await put('templates', { id: template.id, deleted: true, updatedAt: new Date().toISOString() });
  done();
});

// Готовый шаблон сначала можно только смотреть: правка открывается кнопкой внизу
// fromPlan: шаблон открыт из плана на неделю, туда и возвращаемся
function renderView(root, template, all, fromPlan) {
  const home = fromPlan ? '#workout' : '#templates';
  const byId = new Map(all.map((x) => [x.id, x]));
  const opened = new Set();
  const items = el('ol', { className: 'items' });
  const draw = (toggled) => items.replaceChildren(...template.items.map((item, index) => {
    const known = byId.get(item.exerciseId);
    const sets = templateSets(item);
    return exerciseCard({
      root,
      id: item.exerciseId,
      known,
      name: known ? title(known) : `${item.name} (удалено)`,
      status: setsText(sets.length),
      open: opened.has(item),
      toggled: toggled === item,
      onToggle: () => {
        if (!opened.delete(item)) opened.add(item);
        draw(item);
      },
      rows: sets.map((set, i) => el('div', { className: 'set plain view' },
        el('b', { textContent: i + 1 }),
        el('span', { textContent: String(set.weight ?? '—').replace('.', ',') }),
        el('span', { textContent: set.reps ?? '—' }))),
      plain: true,
      group: supersetClass(template.items, index),
    });
  }));
  const edit = icon('Изменить', 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', 'Изменить');
  edit.className = 'outline';
  edit.addEventListener('click', () => renderEditor(root, template, all, fromPlan));
  draw();
  root.replaceChildren(
    el('a', { href: home, className: 'back', textContent: fromPlan ? '← К плану' : '← К шаблонам' }),
    el('div', { className: 'form' }, el('h2', { textContent: template.name }),
      el('p', { className: 'plan-note', textContent: template.note ?? '' }), items, edit,
      removeButton(template, () => location.replace(home))),
  );
  scrollTo(0, 0);
}

function renderEditor(root, template, all, fromPlan) {
  const draft = {
    name: template?.name ?? '',
    note: template?.note ?? '',
    items: (template?.items ?? []).map((x) => ({ ...x, sets: templateSets(x) })),
  };
  const before = JSON.stringify(draft);
  const byId = new Map(all.map((x) => [x.id, x]));

  const name = el('input', { value: draft.name, maxLength: 60, autocomplete: 'off', placeholder: 'Например, День ног' });
  name.addEventListener('input', () => { draft.name = name.value; });
  const note = el('input', { value: draft.note, maxLength: 500, autocomplete: 'off', placeholder: 'Заметка к шаблону', ariaLabel: 'Заметка к шаблону' });
  note.addEventListener('input', () => { draft.note = note.value; });
  const items = el('ol', { className: 'items' });
  const error = el('p', { className: 'error', role: 'alert' });

  // какие карточки свёрнуты, в шаблон не записывается
  const collapsed = new Set(draft.items);
  let toggled;
  const pick = (onPick) => pickExercise(root, all, (x) => { byId.set(x.id, x); onPick(x); drawItems(); });

  const nameOf = (x) => (byId.has(x.exerciseId) ? title(byId.get(x.exerciseId)) : `${x.name} (удалено)`);
  const templateCard = (item, index) => {
    const known = byId.get(item.exerciseId);
    const isOpen = !collapsed.has(item);
    const add = () => { item.sets = addSet(item.sets, false).map(({ weight, reps }) => ({ weight, reps })); drawItems(); };
    const full = item.sets.length >= MAX_SETS;
    return exerciseCard({
      root,
      id: item.exerciseId,
      known,
      name: nameOf(item),
      status: setsText(item.sets.length),
      open: isOpen,
      toggled: toggled === item,
      onToggle: () => {
        if (isOpen) collapsed.add(item);
        else collapsed.delete(item);
        toggled = item;
        drawItems();
        toggled = undefined;
      },
      onReplace: () => pick((x) => Object.assign(item, { exerciseId: x.id, name: title(x) })),
      actions: (menu) => [
        [item.superset ? 'Изменить суперсет' : 'Создать суперсет', () => pickSuperset({
          root, list: draft.items, item, nameOf, onDone: (next) => { draft.items = next; drawItems(); },
        })],
        ['Удалить упражнение', () => { draft.items.splice(index, 1); tidySupersets(draft.items); }, 'danger'],
      ].map(([textContent, action, className = '']) => {
        const node = el('button', { type: 'button', textContent, className });
        node.addEventListener('click', () => { menu.hidePopover(); action(); drawItems(); });
        return node;
      }),
      rows: item.sets.map((set, i) => setRow({
        sets: item.sets,
        set,
        label: String(i + 1),
        onInput: () => {},
        canDelete: item.sets.length > 1,
        onDelete: () => { item.sets.splice(i, 1); drawItems(); },
      })),
      plain: true,
      group: supersetClass(draft.items, index),
      onMove: (from, to) => {
        draft.items = reorder(draft.items, from, to);
        for (const x of draft.items) collapsed.add(x);
        drawItems();
      },
      onAdd: add,
      canAdd: !full,
    });
  };
  const drawItems = () => items.replaceChildren(...draft.items.map(templateCard));

  const open = el('button', { type: 'button', textContent: '+ Добавить упражнение' });
  open.addEventListener('click', () => pick((x) => {
    draft.items.push({ exerciseId: x.id, name: title(x), sets: templateSets({}).map(() => ({ weight: null, reps: null })) });
    drawItems();
    items.lastChild.scrollIntoView({ block: 'nearest' });
  }));

  const save = el('button', { type: 'button', className: 'primary', textContent: 'Сохранить шаблон' });
  // возвращает текст ошибки или пустую строку
  const store = async () => {
    const record = {
      id: template?.id ?? `template-${crypto.randomUUID()}`,
      name: draft.name.trim(),
      note: draft.note.trim(),
      items: draft.items.map(({ exerciseId, name: itemName, superset, sets }) => ({
        exerciseId,
        name: itemName,
        ...(superset ? { superset } : {}),
        sets: sets.map((x) => ({ weight: toNumber(x.weight), reps: toNumber(x.reps) })),
      })),
      updatedAt: new Date().toISOString(),
    };
    const problem = validateTemplate(record);
    if (problem) return problem;
    try {
      await put('templates', record);
    } catch {
      return 'Не удалось сохранить. Попробуйте ещё раз.';
    }
    navigator.storage?.persist?.();
    return '';
  };
  const close = () => {
    editor = undefined;
    location.replace(fromPlan ? '#workout' : '#templates');
  };
  save.addEventListener('click', async () => {
    save.disabled = true;
    error.textContent = await store();
    save.disabled = false;
    if (!error.textContent) close();
  });
  const changed = () => JSON.stringify(draft) !== before;
  editor = { hash: location.hash, draft, changed, save: store };

  // отмена правки возвращает к просмотру шаблона
  const cancel = () => {
    if (!template) return close();
    editor = undefined;
    renderView(root, template, all, fromPlan);
  };
  const back = confirmButton('← Отмена', () => (changed() ? 'Уверены? Изменения не сохранятся' : ''), cancel, { className: 'back' });
  const remove = template
    ? removeButton(template, close)
    : '';

  drawItems();
  root.replaceChildren(
    back,
    el('div', { className: 'form' },
      el('label', {}, 'Название шаблона', name),
      items, open, note, error, save, remove),
  );
  scrollTo(0, 0);
}

export async function showTemplates(root, id, fromPlan, isCurrent) {
  root.replaceChildren(el('p', { textContent: 'Загрузка…' }));
  let templates;
  let all;
  try {
    [templates, all] = await Promise.all([getAll('templates'), loadExercises()]);
  } catch {
    if (isCurrent()) root.replaceChildren(el('p', { textContent: 'Не удалось загрузить шаблоны. Откройте раздел ещё раз.' }));
    return;
  }
  if (!isCurrent()) return;
  templates = templates.filter((x) => !x.deleted)
    .sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));
  const template = templates.find((x) => x.id === id);
  if (id === 'new') renderEditor(root, undefined, all);
  else if (template) renderView(root, template, all, fromPlan);
  else renderList(root, templates, all);
}
