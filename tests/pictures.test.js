import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPack } from '../js/pictures.js';
import { POPULAR } from '../js/popular.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const bytes = read('data/pictures.bin');

test('рисунки читаются и относятся к упражнениям из базы', async () => {
  const pack = await readPack(new Blob([bytes]));
  const ids = new Set(JSON.parse(read('data/exercises.json')).map((x) => x.id));
  for (const [id, list] of pack.index) {
    assert.ok(ids.has(id), id);
    for (const [from, size] of list) {
      const picture = pack.file.slice(pack.start + from, pack.start + from + size);
      assert.equal((await picture.slice(8, 12).text()), 'WEBP', id);
    }
  }
  for (const id of POPULAR) assert.ok(pack.index.has(id), id);
});

test('чужой и обрезанный файлы не принимаются', async () => {
  assert.equal(await readPack(new Blob(['<!doctype html>'])), null);
  assert.equal(await readPack(new Blob([bytes.subarray(0, bytes.length - 1)])), null);
});
