// Хранит копию приложения на телефоне, чтобы оно открывалось без сети.
// VERSION меняется при любом изменении файлов: это проверяет tests/sw.test.js.
const VERSION = '10b6fde6';
const CACHE = `flexyfit-${VERSION}`;
// Рисунки (5 МБ) хранятся отдельно, чтобы не скачивать их при каждом обновлении приложения
const PICTURES = 'data/pictures.bin';
const PICTURES_CACHE = 'pictures-78ce0704';
const FILES = [
  './',
  'index.html',
  'css/app.css',
  'fonts/sofia-sans-cyrillic-wght-normal.woff2',
  'fonts/sofia-sans-latin-wght-normal.woff2',
  'fonts/sofia-sans-extra-condensed-cyrillic-wght-normal.woff2',
  'fonts/sofia-sans-extra-condensed-latin-wght-normal.woff2',
  'js/app.js',
  'js/logic.js',
  'js/catalog.js',
  'js/popular.js',
  'js/picker.js',
  'js/card.js',
  'js/gif.js',
  'js/pictures.js',
  'js/screens/workout.js',
  'js/screens/plan.js',
  'js/body.js',
  'js/screens/history.js',
  'js/screens/templates.js',
  'js/db.js',
  'js/dom.js',
  'js/labels.js',
  'js/screens/exercise-form.js',
  'js/prefs.js',
  'js/config.js',
  'js/sync.js',
  'js/timer.js',
  'js/screens/settings.js',
  'data/names-ru.json',
  'data/instructions-ru.json',
  'js/screens/exercises.js',
  'data/exercises.json',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

let downloading;

// Рисунки из памяти телефона, а если их ещё нет, то из сети с сохранением
async function savedPictures() {
  const cache = await caches.open(PICTURES_CACHE);
  const saved = await cache.match(PICTURES);
  if (saved) return saved;
  downloading ??= fetch(new Request(PICTURES, { cache: 'reload' }))
    .then((response) => {
      if (!response.ok) throw new Error(`${PICTURES}: ${response.status}`);
      return cache.put(PICTURES, response);
    })
    .finally(() => { downloading = undefined; });
  await downloading;
  return cache.match(PICTURES);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))),
  );
  // без рисунков приложение всё равно должно обновиться
  event.waitUntil(savedPictures().catch(() => {}));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if ((key.startsWith('flexyfit-') && key !== CACHE)
        || (key.startsWith('pictures-') && key !== PICTURES_CACHE)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.href === new URL(PICTURES, self.registration.scope).href) {
    event.respondWith(savedPictures());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(event.request, { ignoreSearch: true });
    return saved ?? fetch(event.request);
  })());
});
