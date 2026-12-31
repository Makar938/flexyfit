// Рисунки упражнений (RepDB и Everkinetic). Все лежат в одном файле data/pictures.bin:
// метка, длина списка, список { list: {id: [[начало, длина], …]}, near: [id] }, картинки. У near рисунок похожего упражнения. sw.js хранит его для работы без сети.
import { el } from './dom.js';

const MARK = 'FLEXPICS';
const HEAD = MARK.length + 4;

let pack;
let opening;
const urls = new Map();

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
  // в списке понятнее конечное положение
  whenReady(id, (list) => { if (list) box.append(picture(list.at(-1), '')); });
  return box;
}

// small: для экрана тренировки, где важно место
export function pictures(id, small = false) {
  const box = el('div', { className: `pictures${small ? ' small' : ''}` });
  whenReady(id, (list) => {
    if (!list) return;
    box.append(...list.map((part, number) =>
      picture(part, list.length === 1 ? 'Как выполнять' : `Положение ${number + 1}`)));
    if (pack.near.has(id)) box.append(el('small', { textContent: 'На рисунке похожее упражнение' }));
  });
  return box;
}
