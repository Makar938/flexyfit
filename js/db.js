// Записи на телефоне (IndexedDB)
let opening;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('flexyfit', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('exercises', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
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
export const put = (store, value) => run(store, 'readwrite', (s) => s.put(value));
