import test from 'node:test';
import assert from 'node:assert/strict';
import { readGif, drawGif, pickFrames } from '../js/gif.js';

// 4×4, два кадра: красный 100 мс и синий с красным углом 300 мс
const bytes = new Uint8Array(Buffer.from('R0lGODlhBAAEAIEAAP8AAAAA/wAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAABAAEAAAICQABCBxIsCCAgAAh+QQBHgACACwAAAAABAAEAIH/AAAAAP8AAAAAAAAICQAFBBhIsKDBgAA7', 'base64'));

test('гифка разбирается на кадры с правильными цветами', () => {
  const gif = readGif(bytes);
  assert.deepEqual([gif.width, gif.height, gif.frames.map((x) => x.delay)], [4, 4, [100, 300]]);
  const shots = [...drawGif(gif)].map((x) => x.length);
  assert.deepEqual(shots, [64, 64]);
  const corners = [];
  for (const x of drawGif(gif)) corners.push([...x.slice(0, 4)], [...x.slice(60)]);
  const [red, blue] = [[255, 0, 0, 255], [0, 0, 255, 255]];
  assert.deepEqual(corners, [red, red, red, blue]);
});

test('повреждённая гифка даёт ошибку, обрезанная не зависает', () => {
  assert.throws(() => readGif(new Uint8Array([1, 2, 3, 4])));
  assert.throws(() => readGif(bytes.slice(0, 30)));
  assert.equal([...drawGif(readGif(bytes.slice(0, 70)))].length, 1);
});

test('кадры берутся через равное время', () => {
  const frames = (...delays) => delays.map((delay) => ({ delay }));
  assert.deepEqual(pickFrames(frames(100, 100, 100, 100), 2), { total: 400, picked: [0, 2] });
  assert.deepEqual(pickFrames(frames(100, 300), 16).picked, [0, 1]);
  assert.deepEqual(pickFrames(frames(10, 10, 980), 3).picked, [0, 2, 2]);
});
