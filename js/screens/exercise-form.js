import { put } from '../db.js';
import { el, select } from '../dom.js';
import { MUSCLES, EQUIPMENT } from '../labels.js';
import { validateExercise, mediaOf, MAX_MEDIA, MAX_STEPS } from '../logic.js';
import { ownPicture, shrinkMedia } from '../pictures.js';

const button = (textContent, onClick, props = {}) => {
  const node = el('button', { type: 'button', textContent, ...props });
  node.addEventListener('click', onClick);
  return node;
};

// exercise — своё упражнение для изменения или undefined для нового; name — начальное название.
// С onSaved и onCancel форма работает внутри меню выбора и не меняет раздел
export function renderForm(root, exercise, all, { name: startName = '', onSaved, onCancel } = {}) {
  const back = exercise ? `#exercises/${encodeURIComponent(exercise.id)}` : '#exercises';
  const name = el('input', { value: exercise?.name ?? startName, maxLength: 80, autocomplete: 'off' });
  const muscle = select('Мышца', exercise?.primaryMuscles[0] ?? '',
    [['', 'Выберите мышцу'], ...Object.entries(MUSCLES)]);
  const equipment = select('Оборудование', exercise?.equipment ?? '',
    [['', 'Выберите оборудование'], ...Object.entries(EQUIPMENT)]);
  const chosen = new Set(exercise?.secondaryMuscles);
  const boxes = Object.entries(MUSCLES).map(([key, text]) =>
    el('label', { className: 'check' },
      el('input', { type: 'checkbox', value: key, checked: chosen.has(key) }), text));
  const helpers = el('fieldset', {},
    el('legend', { textContent: 'Помогающие мышцы (по желанию)' }), ...boxes);
  // основную мышцу нельзя отметить ещё и помогающей
  const syncHelpers = () => {
    for (const { control } of boxes) {
      control.disabled = control.value === muscle.value;
      if (control.disabled) control.checked = false;
    }
  };
  muscle.addEventListener('change', syncHelpers);
  syncHelpers();
  const media = exercise ? [...mediaOf(exercise)] : [];
  const shots = el('div', { className: 'shots' });
  const file = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const choose = button('', () => file.click());
  const mediaError = el('p', { className: 'error', role: 'alert' });
  const drawMedia = () => {
    shots.replaceChildren(...media.map((x, i) => el('div', {},
      ownPicture(x, `Фото ${i + 1}`),
      button('Убрать', () => { media.splice(media.indexOf(x), 1); drawMedia(); }, { className: 'danger', ariaLabel: `Убрать фото ${i + 1}` }))));
    shots.hidden = !media.length;
    choose.hidden = media.length >= MAX_MEDIA;
    choose.textContent = media.length ? '+ Добавить ещё фото или гифку' : '+ Добавить фото или гифку';
  };
  file.addEventListener('change', async () => {
    const files = [...file.files];
    file.value = '';
    if (!files.length) return;
    mediaError.textContent = files.length > MAX_MEDIA - media.length ? `Можно добавить не больше ${MAX_MEDIA}.` : '';
    choose.disabled = save.disabled = true;
    choose.textContent = 'Обрабатываю…';
    for (const one of files.slice(0, MAX_MEDIA - media.length)) {
      try {
        media.push(await shrinkMedia(one));
      } catch {
        mediaError.textContent = 'Этот файл не подходит. Выберите другое фото или гифку поменьше.';
      }
    }
    choose.disabled = save.disabled = false;
    drawMedia();
  });
  drawMedia();

  // пункты техники; пустые не сохраняются
  const steps = el('ol', { className: 'steps edit' });
  const addStep = button('+ Добавить пункт', () => newStep().focus());
  const drawSteps = () => { addStep.disabled = steps.children.length >= MAX_STEPS; };
  function newStep(text = '', after) {
    const field = el('textarea', { value: text, rows: 2, maxLength: 300, ariaLabel: 'Пункт техники', placeholder: 'Что делать' });
    const row = el('li', {}, field, button('✕', () => { row.remove(); drawSteps(); }, { className: 'dots', ariaLabel: 'Убрать пункт' }));
    // Enter начинает следующий пункт
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      if (!addStep.disabled && field.value.trim()) newStep('', row).focus();
    });
    if (after) after.after(row);
    else steps.append(row);
    drawSteps();
    return field;
  }
  for (const text of exercise?.steps ?? []) newStep(text);

  const error = el('p', { className: 'error', role: 'alert' });
  const save = el('button', { type: 'submit', className: 'primary', textContent: 'Сохранить' });

  const form = el('form', { className: 'form', noValidate: true },
    el('label', {}, 'Название', name),
    el('label', {}, 'Основная мышца', muscle),
    el('label', {}, 'Оборудование', equipment),
    el('div', { className: 'form' }, shots, choose, mediaError, file),
    el('div', { className: 'form' }, el('span', { className: 'legend', textContent: 'Как выполнять (по желанию)' }), steps, addStep),
    helpers, error, save);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = { name: name.value.trim(), muscle: muscle.value, equipment: equipment.value };
    error.textContent = validateExercise(fields, all, exercise?.id);
    if (error.textContent) return;
    save.disabled = true;
    const texts = [...steps.querySelectorAll('textarea')].map((x) => x.value.trim().replace(/\s+/g, ' ')).filter(Boolean);
    const record = {
      id: exercise?.id ?? `custom-${crypto.randomUUID()}`,
      name: fields.name,
      primaryMuscles: [fields.muscle],
      secondaryMuscles: boxes.filter(({ control }) => control.checked).map(({ control }) => control.value),
      equipment: fields.equipment,
      hidden: exercise?.hidden ?? false,
      ...(media.length ? { media } : {}),
      ...(texts.length ? { steps: texts } : {}),
      updatedAt: new Date().toISOString(),
    };
    try {
      await put('exercises', record);
    } catch {
      error.textContent = 'Не удалось сохранить. Попробуйте ещё раз.';
      save.disabled = false;
      return;
    }
    // просим браузер не удалять записи при нехватке места
    navigator.storage?.persist?.();
    if (onSaved) {
      onSaved(record.id);
      return;
    }
    location.replace(`#exercises/${encodeURIComponent(record.id)}`);
  });

  const cancel = el('a', { href: back, className: 'back', textContent: '← Отмена' });
  if (onCancel) cancel.addEventListener('click', (event) => { event.preventDefault(); onCancel(); });
  root.replaceChildren(
    cancel,
    el('h2', { textContent: exercise ? 'Изменить упражнение' : 'Новое упражнение' }),
    form,
  );
  if (!onSaved) scrollTo(0, 0);
}
