// Рисунки упражнений (RepDB и Everkinetic). Все лежат в одном файле data/pictures.bin:
// метка, длина списка, список { list: {id: [[начало, длина], …]}, near: [id] }, картинки. У near рисунок похожего упражнения. sw.js хранит его для работы без сети.
import { el } from './dom.js';
import { drawGif, pickFrames, readGif } from './gif.js';
import { mediaOf } from './logic.js';

const MARK = 'FLEXPICS';
const HEAD = MARK.length + 4;

let pack;
let opening;
const urls = new Map();
// фото и гифки своих упражнений хранятся прямо в записях
let photos = new Map();
export const usePhotos = (list) => { photos = new Map(list.map((x) => [x.id, mediaOf(x)]).filter(([, media]) => media.length)); };

// две картинки вместе с описанием должны поместиться в одну запись облака
const MEDIA_MAX = 80000;
const MAX_FILE = 30000000;

const canvasOf = (width, height) => {
  const canvas = el('canvas', { width, height });
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  return [canvas, context];
};
// webp заметно меньше, но сохранять в него умеют не все браузеры
const encode = (canvas, quality) => {
  const webp = canvas.toDataURL('image/webp', quality);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', quality);
};

async function shrinkPhoto(file) {
  const image = await createImageBitmap(file);
  for (let side = 640; side >= 160; side *= 0.75) {
    const scale = Math.min(1, side / Math.max(image.width, image.height));
    const [canvas, context] = canvasOf(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.6]) {
      const src = encode(canvas, quality);
      if (src.length <= MEDIA_MAX) return { src };
    }
  }
  throw new Error('photo');
}

// Большая гифка становится лентой: до 16 квадратных кадров друг под другом, их по очереди показывает app.css
async function shrinkGif(bytes) {
  const gif = readGif(bytes);
  if (gif.width * gif.height > 4000000) throw new Error('gif');
  const { picked, total } = pickFrames(gif.frames, 16);
  const scale = Math.min(1, 320 / Math.max(gif.width, gif.height));
  const side = Math.max(1, Math.round(Math.max(gif.width, gif.height) * scale));
  const shots = new Map();
  const [source, paint] = canvasOf(gif.width, gif.height);
  let number = 0;
  for (const pixels of drawGif(gif)) {
    if (picked.includes(number)) {
      paint.putImageData(new ImageData(pixels, gif.width, gif.height), 0, 0);
      const [shot, context] = canvasOf(side, side);
      const [width, height] = [gif.width * scale, gif.height * scale];
      context.drawImage(source, (side - width) / 2, (side - height) / 2, width, height);
      shots.set(number, shot);
    }
    number += 1;
  }
  for (const [size, count, quality] of [[320, 16, 0.7], [240, 16, 0.7], [240, 16, 0.5], [200, 12, 0.5], [160, 10, 0.5], [120, 8, 0.4]]) {
    const frames = pickFrames(gif.frames, count).picked.map((i) => shots.get(i) ?? shots.get(picked.findLast((x) => x <= i)));
    const edge = Math.min(size, side);
    const [strip, context] = canvasOf(edge, edge * frames.length);
    frames.forEach((shot, i) => context.drawImage(shot, 0, i * edge, edge, edge));
    const src = encode(strip, quality);
    if (src.length <= MEDIA_MAX) return { src, frames: frames.length, ms: total };
  }
  throw new Error('gif');
}

// Картинка для записи: { src } или, если гифку пришлось сжать, { src, frames, ms }
export async function shrinkMedia(file) {
  if (file.size > MAX_FILE) throw new Error('size');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GIF8') return shrinkPhoto(file);
  // маленькая гифка хранится как есть
  if (bytes.length * 1.34 + 30 < MEDIA_MAX) {
    return { src: `data:image/gif;base64,${btoa(Array.from(bytes, (x) => String.fromCharCode(x)).join(''))}` };
  }
  return shrinkGif(bytes);
}

// Своя картинка на экране
export function ownPicture({ src, frames, ms }, alt) {
  if (!frames) return el('img', { alt, src });
  const film = el('div', { className: 'film', role: 'img', ariaLabel: alt });
  film.style.backgroundImage = `url("${src}")`;
  film.style.backgroundSize = `100% ${frames * 100}%`;
  if (frames > 1) film.style.animation = `film ${ms}ms steps(${frames}, jump-none) infinite`;
  return film;
}

// Возвращает { file, index, near, start } или null, если файл чужой или обрезан
export async function readPack(file) {
  try {
    const head = await file.slice(0, HEAD).arrayBuffer();
    if (new TextDecoder().decode(head.slice(0, MARK.length)) !== MARK) return null;
    const start = HEAD + new DataView(head).getUint32(MARK.length, true);
    const { list: all, near } = JSON.parse(await file.slice(HEAD, start).text());
    const index = new Map(Object.entries(all));
    const complete = [...index.values()].every((list) =>
      list.every(([from, size]) => start + from + size <= file.size));
    return complete ? { file, index, near: new Set(near), start } : null;
  } catch {
    return null;
  }
}

// Без рисунков приложение работает как раньше; после неудачи попробуем снова на следующем экране
export function openPictures() {
  opening ??= fetch('data/pictures.bin')
    .then((response) => (response.ok ? response.blob() : null))
    .then((file) => file && readPack(file))
    .catch(() => null)
    .then((result) => {
      pack = result;
      if (!pack) opening = undefined;
    });
  return opening;
}

// Пока рисунки не прочитаны, прятать упражнения без них нельзя
export const lacksPicture = (id) => Boolean(pack) && !pack.index.has(id);

function picture([from, size], alt) {
  if (!urls.has(from)) {
    urls.set(from, URL.createObjectURL(pack.file.slice(pack.start + from, pack.start + from + size, 'image/webp')));
  }
  return el('img', { loading: 'lazy', decoding: 'async', alt, src: urls.get(from) });
}

// Список не ждёт рисунков: они появляются, когда файл прочитан
function whenReady(id, fill) {
  if (pack) fill(pack.index.get(id));
  else openPictures().then(() => fill(pack?.index.get(id)));
}

// Маленький рисунок для списка. Пустое место держит названия на одной линии
export function thumb(id) {
  const box = el('span', { className: 'thumb' });
  if (photos.has(id)) {
    box.append(ownPicture(photos.get(id)[0], ''));
    return box;
  }
  // в списке понятнее конечное положение
  whenReady(id, (list) => { if (list) box.append(picture(list.at(-1), '')); });
  return box;
}

// small: для экрана тренировки, где важно место
export function pictures(id, small = false) {
  const box = el('div', { className: `pictures${small ? ' small' : ''}` });
  if (photos.has(id)) {
    const media = photos.get(id);
    box.classList.add('own', media.length > 1 ? 'pair' : 'single');
    box.append(...media.map((x, i) => ownPicture(x, media.length > 1 ? `Фото упражнения ${i + 1}` : 'Фото упражнения')));
    return box;
  }
  whenReady(id, (list) => {
    if (!list) return;
    box.append(...list.map((part, number) =>
      picture(part, list.length === 1 ? 'Как выполнять' : `Положение ${number + 1}`)));
    if (pack.near.has(id)) box.append(el('small', { textContent: 'На рисунке похожее упражнение' }));
  });
  return box;
}
