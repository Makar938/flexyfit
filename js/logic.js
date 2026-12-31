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

// muscle: одна мышца или список, подходит любая из них
// equipment: 'main' (основной набор), 'all', одно значение из базы или список
export function filterExercises(list, { query = '', muscle = '', equipment = 'main', hidden = false } = {}) {
  const muscles = [muscle].flat().filter(Boolean);
  return list.filter((x) =>
    Boolean(x.hidden) === hidden
    && matchesQuery(x, query)
    && (!muscles.length || x.primaryMuscles.some((key) => muscles.includes(key)))
    && (equipment === 'all'
      || (equipment === 'main'
        ? x.custom || (MAIN_EQUIPMENT.includes(x.equipment) && MAIN_CATEGORIES.includes(x.category))
        : [equipment].flat().includes(x.equipment))));
}

// Порядок списка: 'name' (алфавит), 'equipment' (по инвентарю, внутри по популярности) или популярность
export function sortExercises(list, sort, { byTitle, byPopular, equipment }) {
  if (sort === 'name') return [...list].sort(byTitle);
  if (sort === 'equipment') {
    const rank = (x) => (equipment.indexOf(x.equipment) + 1) || equipment.length + 1;
    return [...list].sort((a, b) => rank(a) - rank(b) || byPopular(a, b));
  }
  return [...list].sort(byPopular);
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

// Шаблон из законченной тренировки. Разминка в шаблон не идёт, если есть рабочие подходы
export const templateFrom = (workout, id, name, now) => ({
  id,
  name,
  items: workout.exercises.map((x) => {
    const working = x.sets.filter((set) => !set.warmup);
    return {
      exerciseId: x.exerciseId,
      name: x.name,
      sets: (working.length ? working : x.sets).map(({ weight, reps }) => ({ weight, reps })),
    };
  }),
  updatedAt: now,
});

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

// Резервная копия
const BACKUP_FORMAT = 'flexyfit-backup';
const BACKUP_VERSION = 1;
const KINDS = ['exercises', 'templates', 'workouts'];
// больше облако не примет, а из-за одной такой записи остановилась бы вся синхронизация
const MAX_RECORD_BYTES = 100000;
// только эти настройки попадают в файл: вход в аккаунт туда попасть не должен
export const BACKUP_PREFS = {
  lang: /^(ru|en)$/, autorest: /^[01]$/, rest: /^\d{1,4}$/, signal: /^(vibrate|alarm)$/,
};

const isText = (x) => typeof x === 'string';
const isDate = (x) => isText(x) && Number.isFinite(Date.parse(x));
const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const isList = (x, check) => Array.isArray(x) && x.every(check);
const optional = (x, check) => x === undefined || check(x);
const isSet = (x) => isObject(x)
  && [x.weight, x.reps].every((v) => v === undefined || v === null || isText(v) || Number.isFinite(v));

const validRecord = {
  exercises: (x) => isText(x.name) && isList(x.primaryMuscles, isText)
    && optional(x.secondaryMuscles, (list) => isList(list, isText)) && isText(x.equipment),
  // в старых шаблонах вместо списка подходов хранилось их число
  templates: (x) => isText(x.name) && isList(x.items, (item) => isObject(item)
    && isText(item.exerciseId) && isText(item.name)
    && (Array.isArray(item.sets) ? item.sets.every(isSet)
      : optional(item.sets, (n) => Number.isInteger(n) && n >= 0 && n <= MAX_SETS))),
  workouts: (x) => optional(x.name, isText) && optional(x.note, isText) && isDate(x.startedAt)
    && (isDate(x.finishedAt) || (!x.finishedAt && x.paused === true && isDate(x.pausedAt)))
    && optional(x.pausedMs, Number.isFinite)
    && isList(x.exercises, (item) => isObject(item) && isText(item.exerciseId) && isText(item.name)
      && optional(item.note, isText) && isList(item.sets, isSet)),
};

function isRecord(kind, x) {
  if (!isObject(x) || !isText(x.id) || !x.id || x.id.length > 100 || x.deleted) return false;
  if (!optional(x.updatedAt, isDate) || !validRecord[kind](x)) return false;
  const text = JSON.stringify(x);
  // нулевой символ и половинки эмодзи база не принимает
  return new TextEncoder().encode(text).length <= MAX_RECORD_BYTES && !/(?<!\\)(\\\\)*\\u(0000|d[89a-f])/.test(text);
}

// Удалённые записи и идущая прямо сейчас тренировка в копию не входят
export function makeBackup(stores, settings, now) {
  const live = (kind) => stores[kind].filter((x) => !x.deleted
    && (kind !== 'workouts' || x.finishedAt || x.paused));
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now,
    settings,
    ...Object.fromEntries(KINDS.map((kind) => [kind, live(kind)])),
  };
}

// Возвращает { backup } или { error }: файл принимается целиком или не принимается совсем
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { error: 'Файл не читается: он повреждён или это не копия FlexyFit.' };
  }
  if (!isObject(data) || data.format !== BACKUP_FORMAT) return { error: 'Это не копия FlexyFit. Выберите другой файл.' };
  if (!Number.isInteger(data.version) || data.version < 1) return { error: 'Файл копии повреждён.' };
  if (data.version > BACKUP_VERSION) return { error: 'Копия сделана в более новой версии приложения. Сначала обновите приложение.' };
  if (!isDate(data.createdAt)) return { error: 'Файл копии повреждён.' };
  for (const kind of KINDS) {
    if (!isList(data[kind], (x) => isRecord(kind, x)) || new Set(data[kind].map((x) => x.id)).size !== data[kind].length) {
      return { error: 'Файл копии повреждён: в нём есть неправильные записи.' };
    }
  }
  const settings = Object.fromEntries(Object.entries(BACKUP_PREFS)
    .filter(([key, allowed]) => isObject(data.settings) && isText(data.settings[key]) && allowed.test(data.settings[key]))
    .map(([key]) => [key, data.settings[key]]));
  return { backup: { createdAt: data.createdAt, settings, ...Object.fromEntries(KINDS.map((kind) => [kind, data[kind]])) } };
}

// Содержимое без времени правки; облако меняет порядок полей, поэтому сортируем их
const content = ({ updatedAt, ...record }) => JSON.stringify(record, (key, value) => (isObject(value)
  ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value));

// Что записать при восстановлении. Записи, которых нет в файле, не трогаем.
// Время правки становится свежим, иначе облако вернуло бы более позднюю запись.
export function planRestore(stores, backup, now) {
  const records = {};
  const count = { added: 0, changed: 0, same: 0 };
  for (const kind of KINDS) {
    const mine = new Map(stores[kind].map((x) => [x.id, x]));
    records[kind] = [];
    for (const record of backup[kind]) {
      const current = mine.get(record.id);
      const exists = current && !current.deleted;
      // незаконченная тренировка из файла не заменяет её же, уже законченную или идущую
      if (exists && kind === 'workouts' && !record.finishedAt && !current.paused) {
        count.same += 1;
        continue;
      }
      if (!exists) count.added += 1;
      else if (content(current) === content(record)) count.same += 1;
      else count.changed += 1;
      const stamps = [record, current].map((x) => (Date.parse(x?.updatedAt ?? 0) || 0) + 1);
      records[kind].push({ ...record, updatedAt: new Date(Math.max(Date.parse(now), ...stamps)).toISOString() });
    }
  }
  return { records, count };
}
