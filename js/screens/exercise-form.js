import { put } from '../db.js';
import { el, select } from '../dom.js';
import { MUSCLES, EQUIPMENT } from '../labels.js';
import { validateExercise } from '../logic.js';
import { shrinkPhoto } from '../pictures.js';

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
  let photo = exercise?.photo;
  const preview = el('img', { className: 'preview', alt: 'Фото упражнения' });
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
  const choose = el('button', { type: 'button' });
  const drop = el('button', { type: 'button', className: 'danger', textContent: 'Убрать фото' });
  const photoError = el('p', { className: 'error', role: 'alert' });
  const drawPhoto = () => {
    preview.hidden = drop.hidden = !photo;
    if (photo) preview.src = photo;
    choose.textContent = photo ? 'Заменить фото' : '+ Добавить фото';
  };
  choose.addEventListener('click', () => file.click());
  drop.addEventListener('click', () => { photo = undefined; drawPhoto(); });
  file.addEventListener('change', async () => {
    const [chosen] = file.files;
    file.value = '';
    if (!chosen) return;
    photoError.textContent = '';
    choose.disabled = save.disabled = true;
    try {
      photo = await shrinkPhoto(chosen);
      drawPhoto();
    } catch {
      photoError.textContent = 'Это фото не открывается. Выберите другое.';
    }
    choose.disabled = save.disabled = false;
  });
  drawPhoto();
  const error = el('p', { className: 'error', role: 'alert' });
  const save = el('button', { type: 'submit', className: 'primary', textContent: 'Сохранить' });

  const form = el('form', { className: 'form', noValidate: true },
    el('label', {}, 'Название', name),
    el('label', {}, 'Основная мышца', muscle),
    el('label', {}, 'Оборудование', equipment),
    el('div', { className: 'form' }, preview, choose, drop, photoError, file),
    helpers, error, save);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = { name: name.value.trim(), muscle: muscle.value, equipment: equipment.value };
    error.textContent = validateExercise(fields, all, exercise?.id);
    if (error.textContent) return;
    save.disabled = true;
    const record = {
      id: exercise?.id ?? `custom-${crypto.randomUUID()}`,
      name: fields.name,
      primaryMuscles: [fields.muscle],
      secondaryMuscles: boxes.filter(({ control }) => control.checked).map(({ control }) => control.value),
      equipment: fields.equipment,
      hidden: exercise?.hidden ?? false,
      ...(photo ? { photo } : {}),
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
