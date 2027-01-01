import test from 'node:test';
import assert from 'node:assert/strict';

// Замены браузера: память вместо хранилища и облака
const bus = new EventTarget();
const prefs = new Map();
const stores = { exercises: new Map(), templates: new Map(), workouts: new Map(), plans: new Map() };
const later = (request, result) => { queueMicrotask(() => { request.result = result; request.onsuccess?.(); }); return request; };
const database = {
  transaction(name) {
    const transaction = {
      objectStore: () => ({
        getAll: () => ({ result: structuredClone([...stores[name].values()]) }),
        put: (value) => { stores[name].set(value.id, structuredClone(value)); return { result: value.id }; },
      }),
    };
    queueMicrotask(() => transaction.oncomplete());
    return transaction;
  },
};
const browser = {
  addEventListener: bus.addEventListener.bind(bus),
  dispatchEvent: bus.dispatchEvent.bind(bus),
  document: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
  location: { search: '', pathname: '/', origin: 'http://test' },
  localStorage: { getItem: (key) => prefs.get(key) ?? null, setItem: (key, value) => prefs.set(key, String(value)) },
  indexedDB: { open: () => later({}, database) },
};
for (const [key, value] of Object.entries(browser)) Object.defineProperty(globalThis, key, { value, configurable: true });

let network = 'on';
let hung = [];
let refusePlans = false;
const cloud = new Map();
const answer = (body) => ({ ok: true, json: async () => body });
globalThis.fetch = async (url, { method, body } = {}) => {
  if (network === 'off') throw new TypeError('Failed to fetch');
  if (network === 'hang') return new Promise((resolve, reject) => { hung.push(() => reject(new Error('timeout'))); });
  if (url.includes('/auth/')) return { ok: false, status: 400 };
  if (method === 'POST' && refusePlans && JSON.parse(body)[0].kind === 'plans') return { ok: false, status: 400 };
  if (method === 'POST') for (const x of JSON.parse(body)) cloud.set(x.id, x);
  return answer([...cloud.values()].map(({ kind, id, updated_at }) => ({ kind, id, updated_at })));
};

const { put } = await import('../js/db.js');
const { cloudNote, session, startSync, state, sync } = await import('../js/sync.js');

const signedIn = (left = 3600000) => prefs.set('flexyfit.session', JSON.stringify({ access: 'a', refresh: 'r', expires: Date.now() + left, email: '' }));
const settle = async () => { for (let i = 0; i < 20; i += 1) await new Promise(setImmediate); };
const workout = (id, more) => ({ id, finishedAt: 'x', exercises: [], updatedAt: new Date().toISOString(), ...more });

test('облако: отправка без сети', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pass = async (ms) => { t.mock.timers.tick(ms); await settle(); };
  signedIn();
  await startSync();
  await settle();

  await t.test('повторяет сама, даже если телефон не сообщил о возвращении сети', async () => {
    network = 'off';
    await put('workouts', workout('a'));
    await pass(3000);
    assert.match(state.error, /Нет связи/);
    assert.match(cloudNote(), /ещё не в облаке/);
    await pass(15000);
    assert.ok(!cloud.has('a'));
    network = 'on';
    await pass(29000);
    assert.ok(!cloud.has('a'), 'пауза между попытками растёт');
    await pass(1000);
    assert.ok(cloud.has('a'));
    assert.equal(cloudNote(), '');
    assert.equal(state.error, '');
  });

  await t.test('сеть вернулась, пока висел старый запрос', async () => {
    network = 'hang';
    await put('workouts', workout('b'));
    await pass(3000);
    assert.ok(state.busy);
    network = 'on';
    dispatchEvent(new Event('online'));
    hung.splice(0).forEach((fail) => fail());
    await settle();
    await pass(1000);
    assert.ok(cloud.has('b'));
  });

  await t.test('идущая тренировка не отправляется, завершённая отправляется', async () => {
    await put('workouts', workout('c', { finishedAt: null }));
    await pass(3000);
    assert.ok(!cloud.has('c'));
    await put('workouts', workout('c'));
    await pass(3000);
    assert.ok(cloud.has('c'));
  });

  await t.test('без связи, но без новых записей сообщения нет', async () => {
    network = 'off';
    await sync();
    assert.equal(cloudNote(), '');
    network = 'on';
    await sync();
  });

  await t.test('устаревший вход заметен, запись остаётся и уходит после входа', async () => {
    signedIn(-1);
    await put('workouts', workout('d'));
    await pass(3000);
    assert.equal(session(), null);
    assert.match(cloudNote(), /устарел/);
    assert.equal(prefs.get('flexyfit.expired'), '1');
    assert.ok(stores.workouts.has('d'));
    signedIn();
    await sync();
    assert.ok(cloud.has('d'));
    assert.equal(cloudNote(), '');
  });

  await t.test('план, который облако не принимает, не мешает тренировкам', async () => {
    refusePlans = true;
    await put('plans', { id: 'plan-2027-01-04', updatedAt: new Date().toISOString() });
    await put('workouts', workout('e'));
    await pass(3000);
    assert.ok(cloud.has('e'));
    assert.ok(state.plansLocal);
    assert.equal(state.error, '');
    refusePlans = false;
    await sync();
    assert.ok(cloud.has('plan-2027-01-04'));
    assert.ok(!state.plansLocal);
  });
});
