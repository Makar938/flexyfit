import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filterExercises, asExercise, ownExercises, validateExercise, move, validateTemplate, matchesQuery, templateSets, toNumber, lastSets, plannedSets, finishWorkout, addSet, canToggle, clock, setText, durationMinutes, newerRecords } from '../js/logic.js';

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

test('порядок упражнений в шаблоне меняется и не выходит за края', () => {
  assert.deepEqual(move(['а', 'б', 'в'], 1, -1), ['б', 'а', 'в']);
  assert.deepEqual(move(['а', 'б', 'в'], 1, 1), ['а', 'в', 'б']);
  assert.deepEqual(move(['а', 'б'], 0, -1), ['а', 'б']);
});

test('шаблону нужны название, упражнения и верные подходы', () => {
  const items = (weight, reps) => [{ sets: [{ weight, reps }] }];
  assert.match(validateTemplate({ name: '', items: items(null, 10) }), /название/);
  assert.match(validateTemplate({ name: 'День А', items: [] }), /упражнение/);
  assert.equal(validateTemplate({ name: 'День А', items: items(null, 10) }), '');
  assert.match(validateTemplate({ name: 'День А', items: items(NaN, 10) }), /Вес/);
  assert.match(validateTemplate({ name: 'День А', items: items(50, null) }), /Повторения/);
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
