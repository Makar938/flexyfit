import { put } from '../db.js';
import { el, select } from '../dom.js';
import { MUSCLES, EQUIPMENT } from '../labels.js';
import { validateExercise } from '../logic.js';

// exercise — своё упражнение для изменения или undefined для нового
export function renderForm(root, exercise, all) {
  const back = exercise ? `#exercises/${encodeURIComponent(exercise.id)}` : '#exercises';
  const name = el('input', { value: exercise?.name ?? '', maxLength: 80, autocomplete: 'off' });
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
  const error = el('p', { className: 'error', role: 'alert' });
  const save = el('button', { type: 'submit', className: 'primary', textContent: 'Сохранить' });

  const form = el('form', { className: 'form', noValidate: true },
    el('label', {}, 'Название', name),
    el('label', {}, 'Основная мышца', muscle),
    el('label', {}, 'Оборудование', equipment),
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
    location.replace(`#exercises/${encodeURIComponent(record.id)}`);
  });

  root.replaceChildren(
    el('a', { href: back, className: 'back', textContent: '← Отмена' }),
    el('h2', { textContent: exercise ? 'Изменить упражнение' : 'Новое упражнение' }),
    form,
  );
  scrollTo(0, 0);
}
