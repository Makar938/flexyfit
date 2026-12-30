// Расчёты без экрана
const MAIN_EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'e-z curl bar'];
const MAIN_CATEGORIES = ['strength', 'powerlifting'];

const normalize = (text) => text.toLowerCase().replaceAll('ё', 'е').replace(/[-/]/g, ' ');

// Все слова запроса должны встретиться в названии, в любом порядке
export function matchesQuery(exercise, query) {
  // ищем сразу в русском и английском названии
  const name = normalize(`${exercise.name} ${exercise.nameRu ?? ''}`);
  return normalize(query).split(/\s+/).every((word) => name.includes(word));
}

// equipment: 'main' (основной набор), 'all' или одно значение из базы
export function filterExercises(list, { query = '', muscle = '', equipment = 'main' } = {}) {
  return list.filter((x) =>
    matchesQuery(x, query)
    && (!muscle || x.primaryMuscles.includes(muscle))
    && (equipment === 'all'
      || (equipment === 'main'
        ? MAIN_EQUIPMENT.includes(x.equipment) && MAIN_CATEGORIES.includes(x.category)
        : x.equipment === equipment)));
}
