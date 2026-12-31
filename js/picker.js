// Поиск и выбор упражнения для шаблона и тренировки
import { title, byPopular, isPopular, summary } from './catalog.js';
import { el, select } from './dom.js';
import { MUSCLES } from './labels.js';
import { filterExercises } from './logic.js';
import { thumb } from './pictures.js';

const PICK_LIMIT = 30;
const MUSCLE_LIMIT = 10;

export function picker(all, onPick) {
  let query = '';
  let muscle = '';
  let expanded = false;
  const results = el('ul', { className: 'list' });
  const note = el('p', {});
  const more = el('button', { type: 'button', className: 'more' });
  more.addEventListener('click', () => { expanded = true; update(); });

  const update = () => {
    const typed = Boolean(query.trim());
    // список появляется после первой буквы или выбора мышцы, ищем среди всех упражнений
    if (!typed && !muscle) {
      note.textContent = '';
      more.hidden = true;
      results.replaceChildren();
      return;
    }
    const found = filterExercises(all, { query, muscle, equipment: 'all' }).sort(byPopular);
    if (!typed) {
      // без поиска сначала популярные и основной набор, потом растяжка, прыжки и остальное
      const main = new Set(filterExercises(all, { muscle }));
      const first = (x) => Number(isPopular(x) || main.has(x));
      found.sort((a, b) => first(b) - first(a));
    }
    const limit = typed ? PICK_LIMIT : expanded ? found.length : MUSCLE_LIMIT;
    more.hidden = typed || found.length <= limit;
    more.textContent = `Развернуть список: ещё ${found.length - limit}`;
    note.textContent = typed && found.length > PICK_LIMIT
      ? `Показаны ${PICK_LIMIT} из ${found.length}. Уточните поиск.`
      : found.length ? '' : 'Ничего не найдено';
    results.replaceChildren(...found.slice(0, limit).map((x) => {
      const button = el('button', { type: 'button', className: 'pick' },
        thumb(x.id),
        el('span', {}, title(x), el('small', { textContent: summary(x) })));
      button.addEventListener('click', () => {
        // список закрывается, чтобы было видно, что упражнение добавлено
        search.value = query = '';
        muscles.value = muscle = '';
        expanded = false;
        update();
        onPick(x);
      });
      return el('li', {}, button);
    }));
  };

  const search = el('input', { type: 'search', ariaLabel: 'Поиск упражнения' });
  search.addEventListener('input', () => { query = search.value; update(); });
  const muscles = select('Мышца', '', [['', 'Все мышцы'], ...Object.entries(MUSCLES)],
    (value) => { muscle = value; expanded = false; update(); });
  update();
  return el('div', { className: 'form' }, search, muscles, note, results, more);
}
