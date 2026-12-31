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
    hash.update(/\.(png|woff2)$/.test(path) ? data : data.toString().replaceAll('\r\n', '\n'));
  }
  const expected = hash.digest('hex').slice(0, 8);
  assert.equal(sw.match(/const VERSION = '([^']*)'/)[1], expected,
    `замените VERSION в sw.js на '${expected}'`);
});

test('версия рисунков в sw.js соответствует файлу', () => {
  const expected = createHash('sha256').update(read('data/pictures.bin')).digest('hex').slice(0, 8);
  assert.equal(sw.match(/const PICTURES_CACHE = 'pictures-([^']*)'/)[1], expected,
    `замените версию PICTURES_CACHE в sw.js на '${expected}'`);
});
