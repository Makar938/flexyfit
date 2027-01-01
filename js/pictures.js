// Рисунки упражнений (RepDB и Everkinetic). Все лежат в одном файле data/pictures.bin:
// метка, длина списка, список { list: {id: [[начало, длина], …]}, near: [id] }, картинки. У near рисунок похожего упражнения. sw.js хранит его для работы без сети.
import { el } from './dom.js';

const MARK = 'FLEXPICS';
const HEAD = MARK.length + 4;

let pack;
let opening;
const urls = new Map();
// фото своих упражнений хранятся прямо в записях
let photos = new Map();
export const usePhotos = (list) => { photos = new Map(list.filter((x) => x.photo).map((x) => [x.id, x.photo])); };

const PHOTO_MAX = 70000;
// Уменьшает фото, чтобы запись помещалась в облако и резервную копию
export async function shrinkPhoto(file) {
  const image = await createImageBitmap(file);
  for (let side = 640; side >= 160; side *= 0.75) {
    const scale = Math.min(1, side / Math.max(image.width, image.height));
    const canvas = el('canvas', { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) });
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.6]) {
      const photo = canvas.toDataURL('image/jpeg', quality);
      if (photo.length <= PHOTO_MAX) return photo;
    }
  }
  throw new Error('photo');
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
    box.append(el('img', { alt: '', src: photos.get(id) }));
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
    box.classList.add('own');
    box.append(el('img', { alt: 'Фото упражнения', src: photos.get(id) }));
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
