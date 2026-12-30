// Поиск и выбор упражнения для шаблона и тренировки
import { title, byPopular, summary } from './catalog.js';
import { el, select } from './dom.js';
import { MUSCLES } from './labels.js';
import { filterExercises } from './logic.js';

const PICK_LIMIT = 30;

export function picker(all, onPick) {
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
