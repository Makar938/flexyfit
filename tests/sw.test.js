import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const sw = read('sw.js').toString();
const files = [...sw.match(/const FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)]
  .map((m) => m[1])
  .filter((path) => path !== './');

test('все файлы для работы без сети существуют', () => {
  for (const path of files) assert.doesNotThrow(() => read(path), path);
});

test('версия в sw.js соответствует содержимому файлов', () => {
  const hash = createHash('sha256');
  for (const path of files) {
    const data = read(path);
    // переносы строк Windows не должны менять версию
    hash.update(path.endsWith('.png') ? data : data.toString().replaceAll('\r\n', '\n'));
  }
  const expected = hash.digest('hex').slice(0, 8);
  assert.equal(sw.match(/const VERSION = '([^']*)'/)[1], expected,
    `замените VERSION в sw.js на '${expected}'`);
});
