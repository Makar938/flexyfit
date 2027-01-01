// Записи на телефоне (IndexedDB)
let opening;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('flexyfit', 4);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ['exercises', 'templates', 'workouts', 'plans']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      // не мешаем новой версии приложения обновить хранилище
      request.result.onversionchange = () => {
        request.result.close();
        opening = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => {
      opening = undefined;
      reject(request.error);
    };
  });
  return opening;
}

async function run(store, mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = action(transaction.objectStore(store));
    // запись считается сохранённой только после завершения транзакции
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const getAll = (store) => run(store, 'readonly', (s) => s.getAll());
// для записей, пришедших из облака: отправлять их обратно не нужно
export const putSilently = (store, value) => run(store, 'readwrite', (s) => s.put(value));
export async function put(store, value) {
  const key = await putSilently(store, value);
  dispatchEvent(new Event('flexyfit-saved'));
  return key;
}
// Все записи сохраняются вместе: при ошибке не меняется ни одна
export async function putAll(records) {
  const db = await open();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction(Object.keys(records), 'readwrite');
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    for (const [store, list] of Object.entries(records)) {
      for (const value of list) transaction.objectStore(store).put(value);
    }
  });
  dispatchEvent(new Event('flexyfit-saved'));
}
