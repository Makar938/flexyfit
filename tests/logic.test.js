import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filterExercises, asExercise, ownExercises, validateExercise } from '../js/logic.js';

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
