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
  return setsError(items.flatMap((x) => x.sets));
}

export function setsError(sets) {
  if (!sets.every((x) => x.weight === null || (x.weight >= 0 && x.weight <= MAX_WEIGHT))) {
    return `Вес должен быть числом от 0 до ${MAX_WEIGHT}. Можно оставить пустым.`;
  }
  if (!sets.every((x) => Number.isInteger(x.reps) && x.reps >= 1 && x.reps <= MAX_REPS)) {
    return `Повторения: целое число от 1 до ${MAX_REPS}.`;
  }
  return '';
}

// Рабочие подходы упражнения из последней законченной тренировки
export function lastSets(workouts, exerciseId) {
  const finished = workouts.filter((x) => x.finishedAt && !x.deleted)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  for (const workout of finished) {
    const sets = workout.exercises.filter((x) => x.exerciseId === exerciseId)
      .flatMap((x) => x.sets).filter((x) => !x.warmup);
    if (sets.length) return sets.map(({ weight, reps }) => ({ weight, reps }));
  }
  return null;
}

// Подходы для новой тренировки: повторения по плану, вес с прошлого раза
export function plannedSets(planned, previous) {
  const base = planned
    ? planned.map((x, i) => ({ weight: (previous?.[i] ?? previous?.at(-1))?.weight ?? x.weight, reps: x.reps }))
    : previous ?? templateSets({});
  return base.map((x) => ({ weight: x.weight, reps: x.reps, warmup: false, done: false }));
}

// Остаются только отмеченные подходы, введённый текст становится числами
export function finishWorkout(workout, now) {
  const exercises = workout.exercises.map(({ collapsed, ...x }) => ({
    ...x,
    sets: x.sets.filter((set) => set.done)
      .map(({ rest, ...set }) => ({ ...set, weight: toNumber(set.weight), reps: toNumber(set.reps) })),
  })).filter((x) => x.sets.length);
  return { ...workout, exercises, finishedAt: now, updatedAt: now };
}

export const lastSetIndex = (sets, warmup) => sets.findLastIndex((x) => Boolean(x.warmup) === warmup);

// Разминочный встаёт после других разминочных, рабочий в конец и повторяет последний рабочий
export function addSet(sets, warmup) {
  const last = sets[lastSetIndex(sets, false)];
  const set = {
    weight: warmup ? null : last?.weight ?? null,
    reps: warmup ? DEFAULT_REPS : last?.reps ?? DEFAULT_REPS,
    warmup,
    done: false,
  };
  const at = warmup ? lastSetIndex(sets, true) + 1 : sets.length;
  return sets.toSpliced(at, 0, set);
}

// Подходы отмечаются по порядку, а отметка снимается только с последнего выполненного
export const canToggle = (sets, index) => (sets[index].done
  ? !sets.slice(index + 1).some((x) => x.done)
  : sets.slice(0, index).every((x) => x.done));

// 95 секунд → «1:35»
export const clock = (seconds) => `${String(Math.floor(Math.max(0, seconds) / 60)).padStart(2, '0')}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;

// Подход одной строкой: «22,5 кг × 8» или «10 повт.»
export const setText = ({ weight, reps }) => {
  const kg = String(weight ?? '').trim();
  return `${kg ? `${kg.replace('.', ',')} кг × ` : ''}${reps ?? '—'}${kg ? '' : ' повт.'}`;
};

// Длительность тренировки в минутах без перерывов
export const durationMinutes = ({ startedAt, finishedAt, pausedMs = 0 }) =>
  Math.max(0, Math.round((Date.parse(finishedAt) - Date.parse(startedAt) - pausedMs) / 60000));

// Что отправить в облако и что забрать: побеждает более поздняя правка
export function newerRecords(local, remote) {
  const stamp = (x) => Date.parse(x ?? 0) || 0;
  const theirs = new Map(remote.map((x) => [x.id, stamp(x.updated_at)]));
  const mine = new Map(local.map((x) => [x.id, stamp(x.updatedAt)]));
  return {
    push: local.filter((x) => !theirs.has(x.id) || mine.get(x.id) > theirs.get(x.id)),
    pull: remote.filter((x) => !mine.has(x.id) || theirs.get(x.id) > mine.get(x.id)).map((x) => x.id),
  };
}
