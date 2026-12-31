import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));

test('у каждого шага техники есть русский перевод', () => {
  const steps = read('instructions-ru.json');
  const list = read('exercises.json').filter((x) => x.instructions.length);
  assert.equal(Object.keys(steps).length, list.length);
  for (const { id, instructions } of list) {
    assert.deepEqual(steps[id]?.map(Boolean), instructions.map(Boolean), id);
    for (const step of steps[id].filter(Boolean)) assert.match(step, /[а-яё]/i, id);
  }
});
