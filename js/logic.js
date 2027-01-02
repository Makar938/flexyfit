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
  secondaryMuscles: [], ...record, custom: true, category: 'strength', instructions: record.steps ?? [],
});

// Фото и гифки своего упражнения; раньше было одно фото в поле photo
export const MAX_MEDIA = 2;
export const MAX_STEPS = 15;
export const mediaOf = (x) => x.media ?? (x.photo ? [{ src: x.photo }] : []);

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

// Суперсет: упражнения, стоящие подряд с одинаковой пометкой superset. Одиночную пометку убирает
export function tidySupersets(list) {
  for (const x of list) {
    if (x.superset && !list.some((other) => other !== x && other.superset === x.superset)) delete x.superset;
  }
  return list;
}

// Упражнение с места from встаёт на место to. Внутри своего суперсета меняется порядок,
// дальше суперсет едет целиком; чужой суперсет посторонним упражнением не разрывается
export function reorder(list, from, to) {
  const item = list[from];
  const moved = list.toSpliced(from, 1).toSpliced(to, 0, item);
  const group = item.superset ? list.filter((x) => x.superset === item.superset) : [item];
  const first = list.indexOf(group[0]);
  if (group.length > 1 && to >= first && to < first + group.length) return moved;
  const rest = list.filter((x) => !group.includes(x));
  let at = moved.slice(0, to).filter((x) => !group.includes(x)).length;
  while (rest[at - 1]?.superset && rest[at - 1].superset === rest[at]?.superset) at += to > from ? 1 : -1;
  return rest.toSpliced(at, 0, ...group);
}

// Объединяет item с выбранными упражнениями и ставит их рядом; без выбранных суперсет распадается
export function setSuperset(list, item, chosen, id) {
  const old = item.superset;
  if (old) for (const x of list) if (x.superset === old) delete x.superset;
  const group = list.filter((x) => x === item || chosen.includes(x));
  if (group.length > 1) for (const x of group) x.superset = id;
  const rest = list.filter((x) => !group.includes(x));
  const at = list.slice(0, list.indexOf(item)).filter((x) => !group.includes(x)).length;
  return tidySupersets(rest.toSpliced(at, 0, ...group));
}

// Классы для рамки суперсета: где он начинается и где заканчивается
export function supersetClass(list, index) {
  const id = list[index].superset;
  if (!id) return '';
  return `superset${list[index - 1]?.superset === id ? '' : ' first'}${list[index + 1]?.superset === id ? '' : ' last'}`;
}

export function validateTemplate({ name, items }) {
  if (!name) return 'Введите название.';
  if (!items.length) return 'Добавьте хотя бы одно упражнение.';
  // повторения в шаблоне можно не указывать: их вводят на тренировке
  return setsError(items.flatMap((x) => x.sets), true);
}

export function setsError(sets, emptyReps = false) {
  if (!sets.every((x) => x.weight === null || (x.weight >= 0 && x.weight <= MAX_WEIGHT))) {
    return `Вес должен быть числом от 0 до ${MAX_WEIGHT}. Можно оставить пустым.`;
  }
  if (!sets.every((x) => (emptyReps && x.reps === null) || (Number.isInteger(x.reps) && x.reps >= 1 && x.reps <= MAX_REPS))) {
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
      ...(x.superset ? { superset: x.superset } : {}),
      sets: (working.length ? working : x.sets).map(({ weight, reps }) => ({ weight, reps })),
    };
  }),
  updatedAt: now,
});

// Подходы для новой тренировки: повторения по плану (если их там нет, с прошлого раза), вес с прошлого раза
export function plannedSets(planned, previous) {
  const base = planned
    ? planned.map((x, i) => {
      const last = previous?.[i] ?? previous?.at(-1);
      return { weight: last?.weight ?? x.weight, reps: x.reps ?? last?.reps ?? null };
    })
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
  return { ...workout, exercises: tidySupersets(exercises), finishedAt: now, updatedAt: now };
}

export const lastSetIndex = (sets, warmup) => sets.findLastIndex((x) => Boolean(x.warmup) === warmup);

// Разминочный встаёт после других разминочных, рабочий в конец и повторяет последний рабочий
export function addSet(sets, warmup) {
  const last = sets[lastSetIndex(sets, false)];
  const set = {
    weight: warmup ? null : last?.weight ?? null,
    reps: warmup || !last ? DEFAULT_REPS : last.reps,
    warmup,
    done: false,
  };
  const at = warmup ? lastSetIndex(sets, true) + 1 : sets.length;
  return sets.toSpliced(at, 0, set);
}

// Вес или повторения первого рабочего подхода (key) переходят во все следующие невыполненные.
// Остальные подходы меняются сами по себе. Возвращает true, если значения разошлись по подходам
export function followFirst(sets, set, key) {
  if (set !== sets.find((x) => !x.warmup)) return false;
  for (const x of sets) if (!x.warmup && !x.done) x[key] = set[key];
  return true;
}

// Подходы отмечаются по порядку, а отметка снимается только с последнего выполненного
export const canToggle = (sets, index) => (sets[index].done
  ? !sets.slice(index + 1).some((x) => x.done)
  : sets.slice(0, index).every((x) => x.done));

// 95 секунд → «1:35»
export const clock = (seconds) => `${String(Math.floor(Math.max(0, seconds) / 60)).padStart(2, '0')}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;

// plural(3, 'подход', 'подхода', 'подходов') → «3 подхода»
export function plural(count, one, few, many) {
  const last = count % 10;
  const teen = count % 100 > 10 && count % 100 < 15;
  return `${count} ${teen || last === 0 || last > 4 ? many : last === 1 ? one : few}`;
}

// Подход одной строкой: «22,5 кг × 8» или «10 повт.»
export const setText = ({ weight, reps }) => {
  const kg = String(weight ?? '').trim();
  if (!kg && reps == null) return '—';
  return `${kg ? `${kg.replace('.', ',')} кг × ` : ''}${reps ?? '—'}${kg ? '' : ' повт.'}`;
};

// Расчётный максимум на одно повторение по формуле Эпли; null, если веса нет или это разминка.
// За одно повторение максимум уже поднят, поэтому он равен самому весу
export function oneRepMax({ weight, reps, warmup }) {
  const kg = toNumber(weight);
  const count = toNumber(reps);
  if (warmup || !(kg > 0) || !(count >= 1)) return null;
  return count === 1 ? kg : kg * (1 + count / 30);
}

// 116.666 → «116,7»
export const kgText = (kg) => String(Math.round(kg * 10) / 10).replace('.', ',');

// Законченные тренировки, новые сверху
export const finishedWorkouts = (workouts) => workouts.filter((x) => x.finishedAt && !x.deleted)
  .sort((a, b) => b.startedAt.localeCompare(a.startedAt));

// Лучшие подходы каждого упражнения за всю историю: id → { max, heaviest }, в каждом { set, workout }.
// max: наибольший расчётный максимум, heaviest: наибольший вес. Если результат повторили, лучшим остаётся первый
export function bestSets(workouts) {
  const best = new Map();
  for (const workout of finishedWorkouts(workouts).reverse()) {
    for (const { exerciseId, sets } of workout.exercises) {
      for (const set of sets) {
        const value = oneRepMax(set);
        if (value === null) continue;
        const now = best.get(exerciseId) ?? {};
        const kg = toNumber(set.weight);
        const top = now.heaviest && toNumber(now.heaviest.set.weight);
        if (!now.max || value > oneRepMax(now.max.set)) now.max = { set, workout };
        if (!now.heaviest || kg > top || (kg === top && toNumber(set.reps) > toNumber(now.heaviest.set.reps))) {
          now.heaviest = { set, workout };
        }
        best.set(exerciseId, now);
      }
    }
  }
  return best;
}

// Тренировки, где было упражнение, новые сверху: { workout, items }
export const exerciseSessions = (workouts, exerciseId) => finishedWorkouts(workouts)
  .map((workout) => ({ workout, items: workout.exercises.filter((x) => x.exerciseId === exerciseId && x.sets.length) }))
  .filter((x) => x.items.length);

// Длительность тренировки в минутах без перерывов
export const durationMinutes = ({ startedAt, finishedAt, pausedMs = 0 }) =>
  Math.max(0, Math.round((Date.parse(finishedAt) - Date.parse(startedAt) - pausedMs) / 60000));

// План на неделю: одна запись на неделю, неделя названа датой понедельника («2027-01-04»)
export const DAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
export const DAYS_FULL = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
export const planId = (week) => `plan-${week}`;
const isoDay = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
export const dayIndex = (date) => (date.getDay() + 6) % 7;

// Понедельник недели, в которую попадает дата; shift: на сколько недель вперёд
export const weekOf = (date, shift = 0) =>
  isoDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() - dayIndex(date) + shift * 7));

// dateOf('2027-01-04', 2) → «06.01.2027»
export function dateOf(week, day) {
  const [year, month, date] = week.split('-').map(Number);
  return isoDay(new Date(year, month - 1, date + day)).split('-').reverse().join('.');
}

// На какие дни сначала стоят тренировки, если их 1, 2, … 7 в неделю
const WEEK_DAYS = [[0], [0, 3], [0, 2, 4], [0, 1, 3, 4], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6]];
export const DEFAULT_PER_WEEK = 3;
export const ALL_DAYS = '0,1,2,3,4,5,6';

// Дни из настройки: «0,2,4» → [0, 2, 4]
export const parseDays = (text) => WEEK_DAYS[6].filter((day) => text.split(',').includes(String(day)));

// Обычные дни тренировок: count штук из доступных, по возможности с равными перерывами
export function usualDays(count, allowed = WEEK_DAYS[6]) {
  const size = Math.min(count, allowed.length);
  const usual = WEEK_DAYS[size - 1];
  if (usual.every((day) => allowed.includes(day))) return usual;
  const sets = allowed.reduce((all, day) => [...all, ...all.map((x) => [...x, day])], [[]]).filter((x) => x.length === size);
  const gap = (x) => Math.min(...x.map((day, i) => (i ? day - x[i - 1] : day + 7 - x.at(-1))));
  return sets.reduce((best, x) => (gap(x) > gap(best) ? x : best));
}

// Пустой план: по месту на каждый обычный день
export const newPlan = (week, days = WEEK_DAYS[2]) => ({
  id: planId(week), week, slots: days.map((day, i) => ({ id: `${week}-${i}`, day })),
});

// План, в котором мест столько, сколько обычных дней. Выбранные тренировки остаются всегда, а пустое место
// стоит на своём обычном дне; если там уже есть тренировка, то на свободном обычном. busy: дни тренировок
export function fitPlan(plan, days, busy = []) {
  const slots = plan.slots.filter((x) => x.templateId);
  const taken = [...busy];
  const empty = newPlan(plan.week, days).slots.filter((x) => !slots.some((other) => other.id === x.id))
    .slice(0, Math.max(0, days.length - slots.length));
  // сначала те, чей день свободен
  const own = empty.filter((x) => !taken.includes(x.day));
  taken.push(...own.map((x) => x.day));
  const moved = empty.filter((x) => !own.includes(x)).map((x) => {
    const day = days.find((free) => !taken.includes(free)) ?? x.day;
    taken.push(day);
    return { ...x, day };
  });
  return { ...plan, slots: [...slots, ...own, ...moved] };
}

// На сколько дней дата отстоит от понедельника недели: 0–6 внутри неё, меньше нуля до неё
export function dayFrom(week, iso) {
  const [year, month, date] = week.split('-').map(Number);
  const time = new Date(iso);
  return Math.round((new Date(time.getFullYear(), time.getMonth(), time.getDate()) - new Date(year, month - 1, date)) / 86400000);
}
export const dayName = (day, list = DAYS) => list[((day % 7) + 7) % 7];

// Места по порядку дней с состоянием: empty, done, skipped, todo или missed (день прошёл, а тренировки не было).
// today: сегодняшний день, считая от понедельника этой недели
// Выполнено то, у чего в истории есть законченная тренировка из этого места; её день настоящий, а не запланированный
export function planSlots(plan, workouts, today = 0) {
  return plan.slots.map((slot) => {
    const workout = workouts.find((x) => !x.deleted && x.finishedAt && x.plan?.id === plan.id && x.plan.slot === slot.id);
    const status = workout ? 'done' : !slot.templateId ? 'empty' : slot.skipped ? 'skipped'
      : slot.day < today ? 'missed' : 'todo';
    return { ...slot, status, workout, day: workout ? dayFrom(plan.week, workout.startedAt) : slot.day };
  }).sort((a, b) => a.day - b.day);
}

export const hasPlan = (plan) => Boolean(plan?.slots.some((x) => x.templateId));

// Какая тренировка следующая: только у неё есть Start и Skip. lists: недели по порядку
export const nextSlot = (...lists) => lists.flat().find((x) => x.status === 'todo');

// Копия плана, в которой у одного места изменены поля; undefined убирает поле
export const changeSlot = (plan, id, fields, now) => ({
  ...plan,
  slots: plan.slots.map((x) => (x.id === id
    ? Object.fromEntries(Object.entries({ ...x, ...fields }).filter(([, value]) => value !== undefined)) : x)),
  updatedAt: now,
});

const LEGS = ['quadriceps', 'hamstrings', 'glutes', 'adductors', 'abductors', 'calves'];
const BACK = ['lats', 'middle back', 'lower back', 'traps', 'triceps', 'hamstrings', 'glutes', 'calves'];

// В исходной базе у этих упражнений пропущены трапеции, хотя они помогают: тяги к корпусу (к ним
// добавляется всё, где основная «середина спины») и движения на заднюю часть плеч
const TRAPS_HELP = new Set([
  'Back_Flyes_-_With_Bands', 'Barbell_Rear_Delt_Row', 'Bent_Over_Dumbbell_Rear_Delt_Raise_With_Head_On_Bench',
  'Cable_Rear_Delt_Fly', 'Cable_Rope_Rear-Delt_Rows', 'Dumbbell_Lying_One-Arm_Rear_Lateral_Raise',
  'Dumbbell_Lying_Rear_Lateral_Raise', 'Face_Pull', 'Lying_Rear_Delt_Raise', 'Reverse_Flyes',
  'Reverse_Flyes_With_External_Rotation', 'Reverse_Machine_Flyes', 'Seated_Bent-Over_Rear_Delt_Raise', 'Sled_Reverse_Flye',
  'Kneeling_High_Pulley_Row', 'Kneeling_Single-Arm_High_Pulley_Row', 'Leverage_Iso_Row', 'Shotgun_Row',
  'Rowing_On_Water', 'Rowing_Stationary',
]);
export function fixMuscles(x) {
  const helps = TRAPS_HELP.has(x.id) || (x.primaryMuscles.includes('middle back') && x.category !== 'stretching');
  if (!helps || x.primaryMuscles.includes('traps') || x.secondaryMuscles.includes('traps')) return x;
  return { ...x, secondaryMuscles: [...x.secondaryMuscles, 'traps'] };
}

// Что показать на рисунке тела: основные мышцы, помогающие, часть тела и стороны (одну или обе).
// sets: { main, help } для каждого подхода
export function bodyView(sets) {
  const lists = sets.map((x) => x.main);
  const share = (group) => lists.filter((x) => x.some((key) => group.includes(key))).length / (lists.length || 1);
  const legs = share(LEGS);
  const part = !lists.length ? 'full' : legs >= 0.6 ? 'lower' : legs <= 0.25 ? 'upper' : 'full';
  // мышцы другой половины на рисунок не попадают и сторону не выбирают
  const muscles = [...new Set(lists.flat())];
  const helpers = [...new Set(sets.flatMap((x) => x.help))].filter((key) => !muscles.includes(key));
  const visible = [...muscles, ...helpers].filter((key) => part === 'full' || LEGS.includes(key) === (part === 'lower'));
  const back = visible.some((key) => BACK.includes(key));
  const front = !back || visible.some((key) => !BACK.includes(key));
  return { muscles, helpers, part, sides: [front && 'front', back && 'back'].filter(Boolean) };
}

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
const KINDS = ['exercises', 'templates', 'workouts', 'plans'];
// больше облако не примет, а из-за одной такой записи остановилась бы вся синхронизация
const MAX_RECORD_BYTES = { exercises: 190000, templates: 100000, workouts: 100000, plans: 100000 };
// только эти настройки попадают в файл: вход в аккаунт туда попасть не должен
export const BACKUP_PREFS = {
  lang: /^(ru|en)$/, autorest: /^[01]$/, rest: /^\d{1,4}$/, signal: /^(vibrate|alarm)$/, perweek: /^[1-7]$/, days: /^[0-6](,[0-6]){0,6}$/,
};

const isText = (x) => typeof x === 'string';
const isDate = (x) => isText(x) && Number.isFinite(Date.parse(x));
const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const isList = (x, check) => Array.isArray(x) && x.every(check);
const optional = (x, check) => x === undefined || check(x);
const isPicture = (x) => isText(x) && /^data:image\/[a-z+]+;base64,[\w+/=]+$/.test(x);
const isMedia = (x) => isObject(x) && isPicture(x.src)
  && optional(x.frames, (n) => Number.isInteger(n) && n > 0 && n <= 100) && optional(x.ms, (n) => Number.isFinite(n) && n > 0);
const isSet = (x) => isObject(x)
  && [x.weight, x.reps].every((v) => v === undefined || v === null || isText(v) || Number.isFinite(v));

const validRecord = {
  exercises: (x) => isText(x.name) && isList(x.primaryMuscles, isText)
    && optional(x.secondaryMuscles, (list) => isList(list, isText)) && isText(x.equipment)
    && optional(x.photo, isPicture) && optional(x.media, (list) => isList(list, isMedia))
    && optional(x.steps, (list) => isList(list, isText)),
  // в старых шаблонах вместо списка подходов хранилось их число
  templates: (x) => isText(x.name) && optional(x.note, isText) && isList(x.items, (item) => isObject(item)
    && isText(item.exerciseId) && isText(item.name) && optional(item.superset, isText)
    && (Array.isArray(item.sets) ? item.sets.every(isSet)
      : optional(item.sets, (n) => Number.isInteger(n) && n >= 0 && n <= MAX_SETS))),
  workouts: (x) => optional(x.name, isText) && optional(x.note, isText) && isDate(x.startedAt)
    && (isDate(x.finishedAt) || (!x.finishedAt && x.paused === true && isDate(x.pausedAt)))
    && optional(x.pausedMs, Number.isFinite)
    && isList(x.exercises, (item) => isObject(item) && isText(item.exerciseId) && isText(item.name)
      && optional(item.note, isText) && optional(item.superset, isText) && isList(item.sets, isSet))
    && optional(x.plan, (link) => isObject(link) && isText(link.id) && isText(link.slot)),
  plans: (x) => /^\d{4}-\d\d-\d\d$/.test(x.week) && x.id === planId(x.week) && isList(x.slots, (slot) => isObject(slot) && isText(slot.id)
    && Number.isInteger(slot.day) && slot.day >= 0 && slot.day <= 6 && optional(slot.name, isText)
    && optional(slot.templateId, isText) && optional(slot.skipped, isText)),
};

function isRecord(kind, x) {
  if (!isObject(x) || !isText(x.id) || !x.id || x.id.length > 100 || x.deleted) return false;
  if (!optional(x.updatedAt, isDate) || !validRecord[kind](x)) return false;
  const text = JSON.stringify(x);
  // нулевой символ и половинки эмодзи база не принимает
  return new TextEncoder().encode(text).length <= MAX_RECORD_BYTES[kind] && !/(?<!\\)(\\\\)*\\u(0000|d[89a-f])/.test(text);
}

// Удалённые записи и идущая прямо сейчас тренировка в копию не входят
export function makeBackup(stores, settings, now) {
  const live = (kind) => (stores[kind] ?? []).filter((x) => !x.deleted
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
  // в копиях до появления планов этого списка нет
  data.plans ??= [];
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
    const mine = new Map((stores[kind] ?? []).map((x) => [x.id, x]));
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
