// Расчёты без экрана
const MAIN_EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'e-z curl bar'];
const MAIN_CATEGORIES = ['strength', 'powerlifting'];

const normalize = (text) => text.toLowerCase().replaceAll('ё', 'е').replace(/[-/]/g, ' ');

// Каждое слово запроса должно быть началом какого-то слова в названии, порядок любой
export function matchesQuery(exercise, query) {
  // ищем сразу в русском и английском названии
  const name = normalize(` ${exercise.name} ${exercise.nameRu ?? ''}`).replace(/["'«»(),.]/g, ' ');
  return normalize(query).trim().split(/\s+/).every((word) => name.includes(` ${word}`));
}

// equipment: 'main' (основной набор), 'all' или одно значение из базы
export function filterExercises(list, { query = '', muscle = '', equipment = 'main', hidden = false } = {}) {
  return list.filter((x) =>
    Boolean(x.hidden) === hidden
    && matchesQuery(x, query)
    && (!muscle || x.primaryMuscles.includes(muscle))
    && (equipment === 'all'
      || (equipment === 'main'
        ? x.custom || (MAIN_EQUIPMENT.includes(x.equipment) && MAIN_CATEGORIES.includes(x.category))
        : x.equipment === equipment)));
}

// Запись из хранилища в вид, одинаковый с упражнениями из базы
export const asExercise = (record) => ({
  secondaryMuscles: [], ...record, custom: true, category: 'strength', instructions: [],
});

// Удалённые записи остаются в хранилище пометкой, чтобы облако узнало об удалении
export const ownExercises = (records) => records.filter((x) => !x.deleted).map(asExercise);

// Возвращает текст ошибки или пустую строку
export function validateExercise({ name, muscle, equipment }, all, ownId) {
  if (!name) return 'Введите название.';
  if (all.some((x) => x.custom && x.id !== ownId && normalize(x.name) === normalize(name))) {
    return 'Своё упражнение с таким названием уже есть.';
  }
  if (!muscle) return 'Выберите мышцу.';
  if (!equipment) return 'Выберите оборудование.';
  return '';
}

export const MAX_SETS = 20;
export const MAX_REPS = 100;
export const DEFAULT_REPS = 10;
export const MAX_WEIGHT = 1000;

// Подходы упражнения в шаблоне; раньше вместо списка хранилось только их число
export function templateSets(item) {
  if (Array.isArray(item.sets)) return item.sets.map((x) => ({ ...x }));
  return Array.from({ length: item.sets ?? 3 }, () => ({ weight: null, reps: item.reps ?? DEFAULT_REPS }));
}

// Пустое поле даёт null, запятая считается точкой
export function toNumber(value) {
  const text = String(value ?? '').trim().replace(',', '.');
  return text === '' ? null : Number(text);
}

// Новый массив с элементом, сдвинутым на delta; за края не выходит
export function move(list, index, delta) {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const copy = [...list];
  [copy[index], copy[target]] = [copy[target], copy[index]];
  return copy;
}

export function validateTemplate({ name, items }) {
  if (!name) return 'Введите название.';
  if (!items.length) return 'Добавьте хотя бы одно упражнение.';
  const sets = items.flatMap((x) => x.sets);
  if (!sets.every((x) => x.weight === null || (x.weight >= 0 && x.weight <= MAX_WEIGHT))) {
    return `Вес должен быть числом от 0 до ${MAX_WEIGHT}. Можно оставить пустым.`;
  }
  if (!sets.every((x) => Number.isInteger(x.reps) && x.reps >= 1 && x.reps <= MAX_REPS)) {
    return `Повторения: целое число от 1 до ${MAX_REPS}.`;
  }
  return '';
}
