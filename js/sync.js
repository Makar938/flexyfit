// Вход через Google и обмен записями с облаком
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { getAll, putSilently } from './db.js';
import { newerRecords } from './logic.js';
import { getPref, setPref } from './prefs.js';

// планы последние: если облако их не примет, остальное уже отправлено
const STORES = ['exercises', 'templates', 'workouts', 'plans'];
const EXPIRED = 'Вход устарел. Войдите ещё раз.';
// зависший запрос обрывается, иначе он не даёт отправить записи заново
const TIMEOUT = 60000;
const RETRY_FIRST = 15000;
const RETRY_MAX = 300000;

export const session = () => {
  try {
    return JSON.parse(getPref('session', 'null'));
  } catch {
    return null;
  }
};
// отметка об устаревшем входе хранится, чтобы не пропасть после закрытия приложения
export const state = { busy: false, error: getPref('expired', '') ? EXPIRED : '', plansLocal: false };
const notify = () => dispatchEvent(new Event('flexyfit-cloud'));

// Короткое сообщение для всех экранов; пустая строка, если всё в порядке
export function cloudNote() {
  if (!session()) return getPref('expired', '') ? 'Вход в облако устарел. Нажмите, чтобы войти.' : '';
  return state.error && getPref('unsent', '') ? 'Есть записи, которые ещё не в облаке. Отправим, когда появится связь и приложение будет открыто.' : '';
}

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function signIn() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  setPref('verifier', verifier);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  location.assign(`${SUPABASE_URL}/auth/v1/authorize?${new URLSearchParams({
    provider: 'google',
    redirect_to: `${location.origin}/`,
    code_challenge: base64url(new Uint8Array(hash)),
    code_challenge_method: 's256',
  })}`);
}

export function signOut() {
  setPref('session', 'null');
  setPref('synced', '');
  setPref('expired', '');
  state.error = '';
  notify();
}

async function token(type, body) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${type}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!response.ok) throw Object.assign(new Error(`auth ${response.status}`), { status: response.status });
  const data = await response.json();
  const saved = {
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Date.now() + data.expires_in * 1000,
    email: data.user?.email ?? '',
  };
  setPref('session', JSON.stringify(saved));
  setPref('expired', '');
  return saved;
}

// Возвращение со страницы Google
async function finishSignIn() {
  const query = new URLSearchParams(location.search);
  const code = query.get('code');
  if (!code && !query.get('error')) return;
  history.replaceState(null, '', `${location.pathname}#settings`);
  dispatchEvent(new Event('hashchange'));
  try {
    if (!code) throw new Error(query.get('error'));
    await token('pkce', { auth_code: code, code_verifier: getPref('verifier', '') });
    state.error = '';
  } catch {
    state.error = 'Войти не получилось. Попробуйте ещё раз.';
  }
  notify();
}

async function api(access, query, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/records${query}`, {
    ...options,
    signal: AbortSignal.timeout(TIMEOUT),
    headers: {
      apikey: SUPABASE_KEY, Authorization: `Bearer ${access}`, 'Content-Type': 'application/json', ...options.headers,
    },
  });
  if (!response.ok) throw Object.assign(new Error(`records ${response.status}`), { refused: response.status === 400 });
  return options.method ? null : response.json();
}

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
// незаконченная тренировка живёт только на этом устройстве
const inProgress = (store, x) => store === 'workouts' && !x.deleted && !x.finishedAt && !x.paused;

async function exchange() {
  let current = session();
  if (current.expires < Date.now() + 60000) current = await token('refresh_token', { refresh_token: current.refresh });
  const remote = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await api(current.access, `?select=kind,id,updated_at&order=kind,id&limit=1000&offset=${offset}`);
    remote.push(...page);
    if (page.length < 1000) break;
  }
  let pulled = 0;
  for (const store of STORES) {
    const local = await getAll(store);
    const theirs = remote.filter((x) => x.kind === store);
    const { push, pull } = newerRecords(local, theirs);

    const send = (part) => api(current.access, '?on_conflict=user_id,kind,id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(part.map((x) => ({
        kind: store, id: x.id, data: x, updated_at: x.updatedAt ?? new Date(0).toISOString(),
      }))),
    });
    try {
      for (const part of chunks(push.filter((x) => !inProgress(store, x)), 100)) await send(part);
      if (store === 'plans') state.plansLocal = false;
    } catch (error) {
      // база ещё не умеет хранить планы: они остаются на устройстве и не мешают остальным записям
      if (store !== 'plans' || !error.refused) throw error;
      state.plansLocal = true;
    }

    for (const part of chunks(pull, 50)) {
      const ids = encodeURIComponent(part.map((id) => `"${id}"`).join(','));
      const rows = await api(current.access, `?select=data&kind=eq.${store}&id=in.(${ids})`);
      // пока шла загрузка, запись на устройстве могла измениться
      const fresh = new Map((await getAll(store)).map((x) => [x.id, x]));
      for (const { data } of rows) {
        const mine = fresh.get(data.id);
        if (mine && (inProgress(store, mine) || Date.parse(mine.updatedAt) >= Date.parse(data.updatedAt))) continue;
        await putSilently(store, data);
        pulled += 1;
      }
    }
  }
  return pulled;
}

let again = false;
let retryTimer;
let retryDelay = RETRY_FIRST;

export async function sync() {
  if (!session()) return;
  if (state.busy) {
    again = true;
    return;
  }
  clearTimeout(retryTimer);
  state.busy = true;
  notify();
  let pulled = 0;
  try {
    do {
      again = false;
      const unsent = getPref('unsent', '');
      pulled += await exchange();
      // если за это время появились новые записи, отметка остаётся
      if (getPref('unsent', '') === unsent) setPref('unsent', '');
    } while (again);
    state.error = '';
    retryDelay = RETRY_FIRST;
    setPref('synced', new Date().toISOString());
  } catch (error) {
    if (error.status === 400 || error.status === 401) {
      signOut();
      setPref('expired', '1');
      state.error = EXPIRED;
    } else {
      state.error = 'Нет связи с облаком. Записи на этом устройстве сохранены и отправятся позже.';
      // если сеть вернулась во время неудачной попытки, повторяем сразу
      retryTimer = setTimeout(sync, again ? 1000 : retryDelay);
      retryDelay = Math.min(retryDelay * 2, RETRY_MAX);
    }
  }
  state.busy = false;
  notify();
  if (pulled) dispatchEvent(new Event('flexyfit-pulled'));
}

export async function startSync() {
  let timer;
  addEventListener('flexyfit-saved', () => {
    setPref('unsent', crypto.randomUUID());
    // после новой записи снова пробуем часто
    retryDelay = RETRY_FIRST;
    clearTimeout(timer);
    timer = setTimeout(sync, 3000);
  });
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  await finishSignIn();
  sync();
}
