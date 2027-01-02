import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filterExercises, asExercise, ownExercises, validateExercise, reorder, setSuperset, supersetClass, followFirst, mediaOf, validateTemplate, matchesQuery, templateSets, toNumber, lastSets, plannedSets, finishWorkout, addSet, canToggle, clock, setText, durationMinutes, newerRecords, makeBackup, parseBackup, planRestore, templateFrom, sortExercises, plural, weekOf, dateOf, newPlan, fitPlan, usualDays, parseDays, planSlots, nextSlot, changeSlot, hasPlan, bodyView, fixMuscles, oneRepMax, kgText, bestSets, exerciseSessions } from '../js/logic.js';

const all = JSON.parse(readFileSync(new URL('../data/exercises.json', import.meta.url)));
const names = (options) => filterExercises(all, options).map((x) => x.name);

test('в базе 897 упражнений', () => {
  assert.equal(filterExercises(all, { equipment: 'all' }).length, 897);
});

test('основной набор: только силовые со штангой, гантелями, тренажёрами и блоками', () => {
  const main = filterExercises(all);
  assert.ok(main.length > 200);
  assert.ok(main.every((x) => ['barbell', 'dumbbell', 'machine', 'cable', 'e-z curl bar'].includes(x.equipment)));
  assert.ok(main.every((x) => ['strength', 'powerlifting'].includes(x.category)));
  assert.ok(names().includes('Barbell Deadlift'));
});

test('поиск не зависит от регистра, порядка слов и дефисов', () => {
  assert.ok(names({ query: 'press BENCH barbell' }).some((n) => n.startsWith('Barbell Bench Press')));
  assert.deepEqual(names({ query: 'pull up', equipment: 'all' }), names({ query: 'pull-up', equipment: 'all' }));
});

test('фильтры по мышце и оборудованию', () => {
  const found = filterExercises(all, { muscle: 'chest', equipment: 'dumbbell' });
  assert.ok(found.length > 0);
  assert.ok(found.every((x) => x.primaryMuscles.includes('chest') && x.equipment === 'dumbbell'));
});

const ru = JSON.parse(readFileSync(new URL('../data/names-ru.json', import.meta.url)));

test('у каждого упражнения есть русское название', () => {
  assert.equal(Object.keys(ru).length, all.length);
  assert.ok(all.every((x) => /[а-яё]/i.test(ru[x.id] ?? '')), 'нет перевода');
});

test('поиск работает на обоих языках', () => {
  const both = all.map((x) => ({ ...x, nameRu: ru[x.id] }));
  const find = (query) => filterExercises(both, { query }).map((x) => x.name);
  assert.ok(find('становая штанг').includes('Barbell Deadlift'));
  assert.ok(find('barbell deadlift').includes('Barbell Deadlift'));
  assert.ok(find('подъем на грудь').length === find('подъём на грудь').length);
});

const own = asExercise({ id: 'custom-1', name: 'Моя тяга', primaryMuscles: ['lats'], equipment: 'bands' });

test('своё упражнение видно в основном наборе, скрытое — только среди скрытых', () => {
  assert.ok(filterExercises([own]).length === 1);
  const hidden = { ...own, hidden: true };
  assert.equal(filterExercises([hidden]).length, 0);
  assert.equal(filterExercises([hidden], { hidden: true }).length, 1);
});

test('проверка полей своего упражнения', () => {
  const fields = { name: 'моя тяга', muscle: 'lats', equipment: 'cable' };
  assert.match(validateExercise(fields, [own]), /уже есть/);
  assert.equal(validateExercise(fields, [own], 'custom-1'), '');
  assert.match(validateExercise({ ...fields, name: '' }, []), /название/);
  assert.match(validateExercise({ ...fields, muscle: '' }, []), /мышцу/);
  assert.match(validateExercise({ ...fields, equipment: '' }, []), /оборудование/);
});

test('удалённое упражнение не показывается, помогающие мышцы сохраняются', () => {
  const record = { id: 'custom-2', name: 'Жим', primaryMuscles: ['chest'], equipment: 'machine' };
  assert.equal(ownExercises([{ id: 'custom-3', deleted: true }]).length, 0);
  assert.deepEqual(ownExercises([record])[0].secondaryMuscles, []);
  assert.deepEqual(ownExercises([{ ...record, secondaryMuscles: ['triceps'] }])[0].secondaryMuscles, ['triceps']);
});

// 'а б1 в1' → упражнения а, б, в; у б и в общий суперсет 1
const line = (text) => text.split(' ').map(([name, superset]) => ({ name, ...(superset ? { superset } : {}) }));
const show = (list) => list.map((x) => x.name + (x.superset ?? '')).join(' ');

test('перетаскивание: суперсет едет целиком и чужим упражнением не разрывается', () => {
  const drag = (text, from, to) => show(reorder(line(text), from, to));
  assert.equal(drag('а б в', 0, 2), 'б в а');
  assert.equal(drag('а б в', 2, 0), 'в а б');
  assert.equal(drag('а б в', 1, 1), 'а б в');
  assert.equal(drag('а б1 в1 г', 1, 2), 'а в1 б1 г');
  assert.equal(drag('а б1 в1 г', 2, 0), 'б1 в1 а г');
  assert.equal(drag('а б1 в1 г', 1, 3), 'а г б1 в1');
  assert.equal(drag('а б1 в1 г', 0, 1), 'б1 в1 а г');
  assert.equal(drag('а б1 в1 г', 3, 2), 'а г б1 в1');
  assert.equal(drag('а1 б1 в2 г2', 0, 2), 'в2 г2 а1 б1');
});

test('суперсет: собирается рядом, меняется, распадается', () => {
  const join = (text, item, chosen) => {
    const list = line(text);
    return show(setSuperset(list, list[item], chosen.map((i) => list[i]), '9'));
  };
  assert.equal(join('а б в г', 0, [2]), 'а9 в9 б г');
  assert.equal(join('а б в г', 3, [0]), 'б в а9 г9');
  assert.equal(join('а1 б1 в', 0, []), 'а б в');
  assert.equal(join('а1 б1 в', 0, [2]), 'а9 в9 б');
  assert.equal(join('а1 б1 в', 2, [0]), 'б а9 в9');
  assert.deepEqual(line('а1 б1 в1 г').map((x, i, list) => supersetClass(list, i)), ['superset first', 'superset', 'superset last', '']);
});

test('суперсет сохраняется в тренировке и в шаблоне из неё, одиночный исчезает', () => {
  const item = (exerciseId, done) => ({ exerciseId, name: exerciseId, superset: '1', sets: [{ weight: 1, reps: 1, done }] });
  const finish = (...exercises) => finishWorkout({ exercises }, '2027-01-01T00:00:00.000Z');
  const both = finish(item('a', true), item('b', true));
  assert.deepEqual(templateFrom(both, 'id', 'Имя', '').items.map((x) => x.superset), ['1', '1']);
  assert.equal(finish(item('a', true), item('b', false)).exercises[0].superset, undefined);
});

test('шаблону нужны название, упражнения и верные подходы', () => {
  const items = (weight, reps) => [{ sets: [{ weight, reps }] }];
  assert.match(validateTemplate({ name: '', items: items(null, 10) }), /название/);
  assert.match(validateTemplate({ name: 'День А', items: [] }), /упражнение/);
  assert.equal(validateTemplate({ name: 'День А', items: items(null, 10) }), '');
  assert.match(validateTemplate({ name: 'День А', items: items(NaN, 10) }), /Вес/);
  assert.match(validateTemplate({ name: 'День А', items: items(50, 0) }), /Повторения/);
});

test('старый шаблон с числом подходов превращается в список подходов', () => {
  assert.deepEqual(templateSets({ sets: 2, reps: 8 }), [{ weight: null, reps: 8 }, { weight: null, reps: 8 }]);
  assert.equal(toNumber('22,5'), 22.5);
  assert.equal(toNumber(' '), null);
});

test('поиск находит по началу слова, а не по середине', () => {
  const x = { name: 'Push-Up', nameRu: 'Отжимания' };
  assert.equal(matchesQuery(x, 'о'), true);
  assert.equal(matchesQuery(x, 'up '), true);
  assert.equal(matchesQuery(x, 'жим'), false);
});

test('вес берётся с прошлого раза без разминки, повторения по плану', () => {
  const set = (weight, reps, warmup = false) => ({ weight, reps, warmup, done: true });
  const workouts = [
    { startedAt: '2026-01-01', finishedAt: 'x', exercises: [{ exerciseId: 'a', sets: [set(40, 10)] }] },
    { startedAt: '2026-01-05', finishedAt: 'x', exercises: [{ exerciseId: 'a', sets: [set(20, 10, true), set(50, 8)] }] },
    { startedAt: '2026-01-09', finishedAt: null, exercises: [{ exerciseId: 'a', sets: [set(99, 1)] }] },
  ];
  assert.deepEqual(lastSets(workouts, 'a'), [{ weight: 50, reps: 8 }]);
  assert.equal(lastSets(workouts, 'b'), null);
  const planned = [{ weight: 45, reps: 10 }, { weight: 45, reps: 6 }];
  assert.deepEqual(plannedSets(planned, lastSets(workouts, 'a')).map((x) => [x.weight, x.reps]), [[50, 10], [50, 6]]);
  assert.equal(plannedSets(null, null).length, 3);
});

test('после завершения остаются только отмеченные подходы', () => {
  const result = finishWorkout({ exercises: [
    { sets: [{ weight: '22,5', reps: '8', done: true, rest: { end: 1 } }, { weight: 1, reps: 1, done: false }] },
    { sets: [{ weight: null, reps: 10, done: false }] },
  ] }, 'now');
  assert.equal(result.finishedAt, 'now');
  assert.deepEqual(result.exercises, [{ sets: [{ weight: 22.5, reps: 8, done: true }] }]);
});

test('разминочный подход встаёт перед рабочими, рабочий повторяет последний', () => {
  const sets = [{ weight: 50, reps: 8, warmup: false, done: true }];
  const withWarmup = addSet(addSet(sets, true), true);
  assert.deepEqual(withWarmup.map((x) => x.warmup), [true, true, false]);
  assert.deepEqual(addSet(withWarmup, false).at(-1), { weight: 50, reps: 8, warmup: false, done: false });
});

test('подходы отмечаются и снимаются по очереди', () => {
  const sets = [{ done: true }, { done: false }, { done: false }];
  assert.deepEqual(sets.map((_, i) => canToggle(sets, i)), [true, true, false]);
  const two = [{ done: true }, { done: true }];
  assert.deepEqual(two.map((_, i) => canToggle(two, i)), [false, true]);
});

test('время отдыха в минутах и секундах', () => {
  assert.deepEqual([120, 95, 5, -3].map(clock), ['02:00', '01:35', '00:05', '00:00']);
});

test('подход одной строкой и длительность без перерывов', () => {
  assert.equal(setText({ weight: 22.5, reps: 8 }), '22,5 кг × 8');
  assert.equal(setText({ weight: null, reps: 10 }), '10 повт.');
  assert.equal(durationMinutes({ startedAt: '2026-01-01T10:00:00Z', finishedAt: '2026-01-01T11:10:00Z', pausedMs: 600000 }), 60);
});

test('синхронизация: побеждает более поздняя правка', () => {
  const at = (hour) => `2026-01-01T${hour}:00:00.000Z`;
  const local = [{ id: 'new', updatedAt: at(10) }, { id: 'mine', updatedAt: at(12) }, { id: 'old', updatedAt: at(10) }, { id: 'same', updatedAt: at(10) }];
  const remote = [{ id: 'mine', updated_at: at(11) }, { id: 'old', updated_at: at(11) }, { id: 'same', updated_at: '2026-01-01T10:00:00+00:00' }, { id: 'theirs', updated_at: at(9) }];
  const { push, pull } = newerRecords(local, remote);
  assert.deepEqual(push.map((x) => x.id), ['new', 'mine']);
  assert.deepEqual(pull, ['old', 'theirs']);
});

const at = (day) => `2026-01-${day}T10:00:00.000Z`;
const stores = () => ({
  exercises: [{ id: 'custom-1', name: 'Моя тяга', primaryMuscles: ['lats'], secondaryMuscles: [], equipment: 'cable', hidden: false, updatedAt: at('01') }],
  templates: [
    { id: 't1', name: 'День А', items: [{ exerciseId: 'a', name: 'Жим', sets: [{ weight: 50, reps: 8 }] }], updatedAt: at('02') },
    { id: 't2', name: 'Старый', items: [{ exerciseId: 'a', name: 'Жим', sets: 3, reps: 10 }] },
    { id: 't3', deleted: true, updatedAt: at('02') },
  ],
  workouts: [
    { id: 'w1', name: '', startedAt: at('03'), finishedAt: at('03'), note: '💪', updatedAt: at('03'), exercises: [{ exerciseId: 'a', name: 'Жим', note: '', sets: [{ weight: 22.5, reps: 8, warmup: false, done: true }] }] },
    { id: 'w2', name: '', startedAt: at('04'), finishedAt: null, note: '', updatedAt: at('04'), paused: true, pausedAt: at('04'), exercises: [{ exerciseId: 'a', name: 'Жим', note: '', sets: [{ weight: '22,5', reps: null, warmup: false, done: false }] }] },
    { id: 'w3', name: '', startedAt: at('05'), finishedAt: null, note: '', updatedAt: at('05'), exercises: [] },
  ],
});
const copy = (settings = { lang: 'en' }) => makeBackup(stores(), settings, at('10'));
const bare = ({ updatedAt, ...x }) => x;

test('копия: после восстановления на пустом телефоне записи совпадают с исходными', () => {
  const { backup, error } = parseBackup(JSON.stringify(copy()));
  const slash = copy();
  slash.exercises[0].name = 'Текст \\u0000 с косой чертой';
  assert.equal(parseBackup(JSON.stringify(slash)).error, undefined);
  assert.equal(error, undefined);
  assert.deepEqual(backup.settings, { lang: 'en' });
  const { records, count } = planRestore({ exercises: [], templates: [], workouts: [] }, backup, at('20'));
  assert.deepEqual(count, { added: 5, changed: 0, same: 0 });
  const source = stores();
  assert.deepEqual(records.exercises.map(bare), source.exercises.map(bare));
  // без удалённого шаблона и без идущей тренировки
  assert.deepEqual(records.templates.map(bare), source.templates.slice(0, 2).map(bare));
  assert.deepEqual(records.workouts.map(bare), source.workouts.slice(0, 2).map(bare));
});

test('копия: облако не заменяет восстановленную запись более поздней', () => {
  const { backup } = parseBackup(JSON.stringify(copy()));
  const local = stores();
  local.templates[0] = { ...local.templates[0], name: 'Испорчен', updatedAt: at('15') };
  local.exercises[0] = { id: 'custom-1', deleted: true, updatedAt: at('25') };
  local.templates.push({ id: 'new', name: 'Новый', items: [], updatedAt: at('16') });
  const { records, count } = planRestore(local, backup, at('20'));
  assert.deepEqual(count, { added: 1, changed: 1, same: 3 });
  assert.equal(records.templates[0].name, 'День А');
  assert.ok(!records.templates.some((x) => x.id === 'new'), 'новую запись не трогаем');
  for (const kind of ['exercises', 'templates']) {
    const remote = local[kind].filter((x) => x.id !== 'new').map((x) => ({ id: x.id, updated_at: x.updatedAt }));
    const { push, pull } = newerRecords(records[kind], remote.filter((x) => records[kind].some((y) => y.id === x.id)));
    assert.equal(push.length, records[kind].length);
    assert.deepEqual(pull, []);
  }
});

test('копия: порядок полей не считается изменением, законченная тренировка не становится незаконченной', () => {
  const { backup } = parseBackup(JSON.stringify(copy()));
  const local = stores();
  local.workouts[0] = Object.fromEntries(Object.entries(local.workouts[0]).reverse());
  const { paused, pausedAt, ...rest } = local.workouts[1];
  local.workouts[1] = { ...rest, finishedAt: at('06') };
  const { records, count } = planRestore(local, backup, at('20'));
  assert.equal(count.changed, 0);
  assert.deepEqual(records.workouts.map((x) => x.id), ['w1']);
});

test('копия: вход в аккаунт и чужие настройки из файла не принимаются', () => {
  const { backup } = parseBackup(JSON.stringify(copy({ lang: 'de', rest: '90', session: 'x' })));
  assert.deepEqual(backup.settings, { rest: '90' });
});

test('копия: неправильный файл отклоняется целиком', () => {
  const broken = (change) => {
    const data = structuredClone(copy());
    change(data);
    return parseBackup(JSON.stringify(data)).error;
  };
  assert.match(parseBackup('{"format":').error, /не читается/);
  assert.match(parseBackup('[]').error, /не копия/);
  assert.match(parseBackup('{"a":1}').error, /не копия/);
  assert.match(broken((x) => { x.version = 2; }), /более новой/);
  for (const change of [
    (x) => { delete x.workouts; },
    (x) => { x.workouts[0].startedAt = 'вчера'; },
    (x) => { x.workouts[0].exercises = null; },
    (x) => { x.workouts[0].exercises[0].sets[0].weight = {}; },
    (x) => { delete x.workouts[1].paused; },
    (x) => { x.templates[1].id = 't1'; },
    (x) => { x.templates[1].items[0].sets = 1e9; },
    (x) => { x.exercises[0].id = 'x'.repeat(101); },
    (x) => { x.exercises[0].name = 'а\0'; },
    (x) => { x.exercises[0].name = '\ud83d'; },
    (x) => { x.workouts[0].note = 'я'.repeat(60000); },
  ]) assert.match(broken(change), /повреждён/, change.toString());
});

test('шаблон из свободной тренировки: рабочие подходы без разминки', () => {
  const set = (weight, reps, warmup = false) => ({ weight, reps, warmup, done: true });
  const template = templateFrom({
    name: '', exercises: [
      { exerciseId: 'a', name: 'А', note: 'x', rest: 60, sets: [set(20, 10, true), set(50, 8), set(52.5, 6)] },
      { exerciseId: 'b', name: 'Б', note: '', sets: [set(null, 12, true)] },
    ],
  }, 'template-1', 'День 1', '2026-12-31T00:00:00.000Z');
  assert.deepEqual(template, {
    id: 'template-1', name: 'День 1', updatedAt: '2026-12-31T00:00:00.000Z', items: [
      { exerciseId: 'a', name: 'А', sets: [{ weight: 50, reps: 8 }, { weight: 52.5, reps: 6 }] },
      { exerciseId: 'b', name: 'Б', sets: [{ weight: null, reps: 12 }] },
    ],
  });
  assert.equal(validateTemplate(template), '');
});

test('сортировка: алфавит, популярность, инвентарь', () => {
  const list = [{ n: 'В', p: 1, equipment: 'cable' }, { n: 'А', p: 3, equipment: 'barbell' },
    { n: 'Г', p: 0, equipment: null }, { n: 'Б', p: 2, equipment: 'barbell' }];
  const options = { byTitle: (a, b) => a.n.localeCompare(b.n), byPopular: (a, b) => a.p - b.p, equipment: ['barbell', 'cable'] };
  const order = (sort) => sortExercises(list, sort, options).map((x) => x.n).join('');
  assert.equal(order('name'), 'АБВГ');
  assert.equal(order('popular'), 'ГВБА');
  assert.equal(order('equipment'), 'БАВГ');
});

test('фильтр: несколько мышц и несколько видов инвентаря', () => {
  const found = filterExercises(all, { muscle: ['chest', 'biceps'], equipment: ['dumbbell', 'cable'] });
  assert.ok(found.length > 0);
  assert.ok(found.every((x) => ['dumbbell', 'cable'].includes(x.equipment)
    && x.primaryMuscles.some((key) => ['chest', 'biceps'].includes(key))));
  const each = ['chest', 'biceps'].flatMap((muscle) => ['dumbbell', 'cable']
    .flatMap((equipment) => filterExercises(all, { muscle, equipment })));
  assert.equal(found.length, new Set(each).size);
  assert.equal(filterExercises(all, { muscle: [], equipment: 'all' }).length, 897);
});

test('копия: фото своего упражнения сохраняется, чужая ссылка не принимается', () => {
  const copy = (photo) => parseBackup(JSON.stringify(makeBackup({
    exercises: [{ id: 'custom-1', name: 'Моё', primaryMuscles: ['chest'], equipment: 'other', photo }], templates: [], workouts: [],
  }, {}, '2027-01-01T00:00:00.000Z')));
  assert.equal(copy('data:image/jpeg;base64,AAAA').backup.exercises[0].photo, 'data:image/jpeg;base64,AAAA');
  assert.ok(copy('https://example.com/x.jpg').error);
});

test('число со словом', () => {
  const text = (n) => plural(n, 'подход', 'подхода', 'подходов');
  assert.deepEqual([0, 1, 3, 5, 11, 12, 21, 24].map(text),
    ['0 подходов', '1 подход', '3 подхода', '5 подходов', '11 подходов', '12 подходов', '21 подход', '24 подхода']);
});

test('первый рабочий подход задаёт значения следующим, остальные подходы ни на что не влияют', () => {
  const sets = [[20, true], [50], [60], [70]].map(([weight, warmup = false]) => ({ weight, reps: 10, warmup, done: false }));
  const weights = () => sets.map((x) => x.weight);
  sets[2].weight = '65';
  assert.equal(followFirst(sets, sets[2], 'weight'), false);
  assert.equal(followFirst(sets, sets[0], 'weight'), false);
  assert.deepEqual(weights(), [20, 50, '65', 70]);
  sets[3].done = true;
  sets[1].weight = '55';
  assert.equal(followFirst(sets, sets[1], 'weight'), true);
  assert.deepEqual(weights(), [20, '55', '55', 70]);
  assert.ok(sets.every((x) => x.reps === 10));
});

test('в шаблоне повторения можно не указывать, на тренировке они берутся с прошлого раза', () => {
  const empty = [{ weight: null, reps: null }];
  assert.equal(validateTemplate({ name: 'А', items: [{ sets: empty }] }), '');
  assert.equal(setText(empty[0]), '—');
  assert.equal(plannedSets(empty, [{ weight: 40, reps: 8 }])[0].reps, 8);
  assert.equal(plannedSets(empty, null)[0].reps, null);
  assert.equal(addSet(empty, false)[1].reps, null);
});

test('копия: заметка к шаблону сохраняется', () => {
  const copy = (note) => parseBackup(JSON.stringify(makeBackup({
    exercises: [], templates: [{ id: 't', name: 'А', note, items: [] }], workouts: [],
  }, {}, '2027-01-01T00:00:00.000Z')));
  assert.equal(copy('Сначала разминка').backup.templates[0].note, 'Сначала разминка');
  assert.ok(copy(5).error);
});

test('своё упражнение: старое фото, две картинки и пункты техники', () => {
  const src = 'data:image/jpeg;base64,AAAA';
  assert.deepEqual(mediaOf({ photo: src }), [{ src }]);
  assert.deepEqual(mediaOf({ media: [{ src }, { src, frames: 8, ms: 900 }] }).length, 2);
  assert.deepEqual(mediaOf({}), []);
  assert.deepEqual(asExercise({ id: '1', steps: ['Встать'] }).instructions, ['Встать']);
  const copy = (fields) => parseBackup(JSON.stringify(makeBackup({
    exercises: [{ id: 'custom-1', name: 'Моё', primaryMuscles: ['chest'], equipment: 'other', ...fields }], templates: [], workouts: [],
  }, {}, '2027-01-01T00:00:00.000Z')));
  const big = `data:image/webp;base64,${'A'.repeat(80000)}`;
  assert.equal(copy({ media: [{ src: big }, { src: big, frames: 16, ms: 2000 }], steps: ['Встать', 'Сесть'] }).backup.exercises[0].steps.length, 2);
  assert.ok(copy({ media: [{ src: 'data:image/png;base64,A") url(https://example.com/x' }] }).error);
  assert.ok(copy({ media: [{ src, frames: 0 }] }).error);
  assert.ok(copy({ steps: 'Встать' }).error);
});

test('план на неделю: даты недели', () => {
  assert.equal(weekOf(new Date(2027, 0, 1)), '2026-12-28');
  assert.equal(weekOf(new Date(2027, 0, 3, 23)), '2026-12-28');
  assert.equal(weekOf(new Date(2027, 0, 1), 1), '2027-01-04');
  assert.equal(weekOf(new Date(2027, 0, 4)), '2027-01-04');
  assert.equal(dateOf('2026-12-28', 6), '03.01.2027');
});

test('план на неделю: следующая тренировка и перенос', () => {
  const empty = newPlan('2027-01-04');
  assert.ok(!hasPlan(empty));
  const put = (plan, slot, fields) => changeSlot(plan, plan.slots[slot].id, fields, 'now');
  let plan = [0, 1, 2].reduce((x, i) => put(x, i, { templateId: `t${i}`, name: `T${i}` }), empty);
  const next = (workouts = []) => nextSlot(planSlots(plan, workouts))?.templateId;
  assert.equal(next(), 't0');
  const done = { startedAt: new Date(2027, 0, 4, 18).toISOString(), finishedAt: 'x', plan: { id: plan.id, slot: plan.slots[0].id } };
  assert.equal(next([{ ...done, finishedAt: null }]), 't0');
  assert.equal(next([done]), 't1');
  assert.equal(next([{ ...done, deleted: true }]), 't0');
  plan = put(plan, 1, { skipped: 'болею' });
  assert.equal(next([done]), 't2');
  plan = put(plan, 1, { skipped: undefined });
  assert.ok(!('skipped' in plan.slots[1]));
  plan = put(plan, 0, { day: 6 });
  assert.equal(next(), 't1');
  assert.equal(empty.slots[0].templateId, undefined);
});

test('план на неделю: выполненная тренировка стоит на настоящем дне', () => {
  const plan = changeSlot(newPlan('2026-12-28'), '2026-12-28-1', { templateId: 't' }, 'now');
  const on = (date) => planSlots(plan, [{ startedAt: date.toISOString(), finishedAt: 'x', plan: { id: plan.id, slot: '2026-12-28-1' } }])
    .map((x) => [x.day, x.status]);
  assert.deepEqual(on(new Date(2027, 0, 2, 12)), [[0, 'empty'], [4, 'empty'], [5, 'done']]);
  // план следующей недели можно начать раньше
  assert.deepEqual(on(new Date(2026, 11, 26, 23, 30))[0], [-2, 'done']);
  assert.equal(dateOf('2026-12-28', -2), '26.12.2026');
  assert.equal(plan.slots[1].day, 2);
});

test('план на неделю: прошедшая тренировка пропущена, пока её не перенесут', () => {
  const plan = ['2027-01-04-0', '2027-01-04-1'].reduce((x, id) => changeSlot(x, id, { templateId: id }, 'now'), newPlan('2027-01-04'));
  const on = (x, today) => planSlots(x, [], today).map((slot) => slot.status);
  assert.deepEqual(on(plan, 0), ['todo', 'todo', 'empty']);
  assert.deepEqual(on(plan, 1), ['missed', 'todo', 'empty']);
  assert.equal(nextSlot(planSlots(plan, [], 1)).day, 2);
  assert.deepEqual(on(plan, -3), ['todo', 'todo', 'empty']);
  const moved = changeSlot(plan, '2027-01-04-0', { day: 3 }, 'now');
  assert.deepEqual(planSlots(moved, [], 1).map((x) => [x.day, x.status]), [[2, 'todo'], [3, 'todo'], [4, 'empty']]);
});

test('план на неделю: обычные дни из настроек', () => {
  assert.deepEqual(usualDays(3), [0, 2, 4]);
  for (let n = 1; n <= 7; n += 1) assert.equal(usualDays(n).length, n);
  assert.deepEqual(usualDays(3, [1, 3, 5]), [1, 3, 5]);
  assert.deepEqual(usualDays(2, [4, 5, 6]), [4, 6]);
  // дней меньше, чем тренировок
  assert.deepEqual(usualDays(4, [2, 6]), [2, 6]);
  assert.deepEqual(parseDays('0,2,4'), [0, 2, 4]);
});

test('план на неделю: пустое место возвращается на обычный день', () => {
  const days = (plan) => plan.slots.map((x) => x.day);
  const change = (plan, id, fields) => changeSlot(plan, `2027-01-04-${id}`, fields, 'now');
  let plan = change(newPlan('2027-01-04'), 0, { templateId: 't', day: 5 });
  assert.deepEqual(days(fitPlan(plan, [0, 2, 4], [5])), [5, 2, 4]);
  plan = fitPlan(change(plan, 0, { templateId: undefined }), [0, 2, 4]);
  assert.deepEqual(days(plan), [0, 2, 4]);
  // обычный день занят перенесённой тренировкой: место встаёт на освободившийся
  plan = change(plan, 0, { templateId: 't', day: 2 });
  assert.deepEqual(days(fitPlan(plan, [0, 2, 4], [2])), [2, 4, 0]);
  assert.equal(fitPlan(plan, [0, 1, 3, 4], [2]).slots.length, 4);
  // выбранные тренировки не пропадают
  plan = change(plan, 2, { templateId: 't' });
  assert.deepEqual(days(fitPlan(plan, [0], [2, 4])), [2, 4]);
  assert.equal(new Set(fitPlan(plan, usualDays(7), [2, 4]).slots.map((x) => x.id)).size, 7);
});

test('план на неделю: рисунок мышц', () => {
  const view = (...sets) => bodyView(sets.map(([main, ...help]) => ({ main: [main], help })));
  assert.deepEqual(view(['chest', 'triceps'], ['triceps'], ['lats', 'biceps']),
    { muscles: ['chest', 'triceps', 'lats'], helpers: ['biceps'], part: 'upper', sides: ['front', 'back'] });
  assert.deepEqual(view(['hamstrings', 'lower back'], ['glutes']).sides, ['back']);
  assert.deepEqual(view(['chest'], ['biceps']).sides, ['front']);
  assert.deepEqual(view(['shoulders', 'traps']).sides, ['front', 'back']);
  assert.equal(view(['chest'], ['quadriceps']).part, 'full');
  assert.deepEqual(bodyView([]), { muscles: [], helpers: [], part: 'full', sides: ['front'] });
});

test('трапеции дописаны тягам и обратной бабочке', () => {
  const list = JSON.parse(readFileSync(new URL('../data/exercises.json', import.meta.url)));
  const fixed = (id) => fixMuscles(list.find((x) => x.id === id)).secondaryMuscles;
  assert.deepEqual(fixed('Lying_T-Bar_Row'), ['biceps', 'lats', 'traps']);
  assert.deepEqual(fixed('Reverse_Machine_Flyes'), ['traps']);
  assert.deepEqual(fixed('Side_Lateral_Raise'), []);
  // каждое название из списка есть в базе, и ничего не повторяется
  const source = readFileSync(new URL('../js/logic.js', import.meta.url), 'utf8');
  const ids = [...source.match(/TRAPS_HELP = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const id of ids) assert.ok(fixed(id).includes('traps'), id);
  for (const x of list.map(fixMuscles)) assert.ok(x.secondaryMuscles.filter((key) => key === 'traps').length < 2);
});

test('план на неделю: резервная копия, в том числе старая', () => {
  const plan = changeSlot(newPlan('2027-01-04'), '2027-01-04-0', { templateId: 't', name: 'Upper' }, '2027-01-01T10:00:00.000Z');
  const file = (plans) => JSON.stringify(makeBackup({ exercises: [], templates: [], workouts: [], plans }, {}, '2027-01-01T10:00:00.000Z'));
  assert.deepEqual(parseBackup(file([plan])).backup.plans, [plan]);
  assert.ok(parseBackup(file([{ ...plan, slots: [{ id: 'a', day: 9 }] }])).error);
  const { plans, ...old } = JSON.parse(file([]));
  assert.deepEqual(parseBackup(JSON.stringify(old)).backup.plans, []);
});

test('максимум на одно повторение по формуле Эпли', () => {
  assert.equal(kgText(oneRepMax({ weight: 100, reps: 5 })), '116,7');
  assert.equal(oneRepMax({ weight: 60, reps: 15 }), 90);
  assert.equal(oneRepMax({ weight: 120, reps: 1 }), 120);
  assert.equal(oneRepMax({ weight: '22,5', reps: '10' }), 30);
  for (const set of [{ weight: null, reps: 10 }, { weight: 0, reps: 10 }, { weight: 50, reps: null }, { weight: 50, reps: 5, warmup: true }]) {
    assert.equal(oneRepMax(set), null);
  }
});

test('лучший подход один за всю историю, повтор результата его не отбирает', () => {
  const workout = (id, sets, fields = {}) => ({
    id, startedAt: `2027-01-${id}T10:00:00Z`, finishedAt: `2027-01-${id}T11:00:00Z`, exercises: [{ exerciseId: 'a', sets }], ...fields,
  });
  const first = workout('02', [{ weight: 100, reps: 5 }, { weight: 105, reps: 1 }, { weight: 200, reps: 5, warmup: true }]);
  const second = workout('04', [{ weight: 100, reps: 5 }, { weight: 105, reps: 2 }]);
  const list = [second, first,
    workout('05', [{ weight: 300, reps: 5 }], { deleted: true }),
    workout('06', [{ weight: 300, reps: 5 }], { finishedAt: undefined })];
  const best = bestSets(list).get('a');
  assert.equal(best.max.set, first.exercises[0].sets[0]);
  assert.equal(best.heaviest.set, second.exercises[0].sets[1]);
  assert.deepEqual(exerciseSessions(list, 'a').map((x) => x.workout.id), ['04', '02']);
  assert.deepEqual(exerciseSessions(list, 'b'), []);
  assert.equal(bestSets([workout('02', [{ weight: null, reps: 8 }])]).size, 0);
});
