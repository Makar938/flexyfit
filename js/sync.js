// Вход через Google и обмен записями с облаком
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { getAll, putSilently } from './db.js';
import { newerRecords } from './logic.js';
import { getPref, setPref } from './prefs.js';

const STORES = ['exercises', 'templates', 'workouts'];

export const session = () => {
  try {
    return JSON.parse(getPref('session', 'null'));
  } catch {
    return null;
  }
};
export const state = { busy: false, error: '' };
const notify = () => dispatchEvent(new Event('flexyfit-cloud'));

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
  state.error = '';
  notify();
}

async function token(type, body) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${type}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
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
  } catch {
    state.error = 'Войти не получилось. Попробуйте ещё раз.';
  }
  notify();
}

async function api(access, query, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/records${query}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY, Authorization: `Bearer ${access}`, 'Content-Type': 'application/json', ...options.headers,
    },
  });
  if (!response.ok) throw new Error(`records ${response.status}`);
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

    for (const part of chunks(push.filter((x) => !inProgress(store, x)), 100)) {
      await api(current.access, '?on_conflict=user_id,kind,id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(part.map((x) => ({
          kind: store, id: x.id, data: x, updated_at: x.updatedAt ?? new Date(0).toISOString(),
        }))),
      });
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

export async function sync() {
  if (!session()) return;
  if (state.busy) {
    again = true;
    return;
  }
  state.busy = true;
  state.error = '';
  notify();
  let pulled = 0;
  try {
    do {
      again = false;
      pulled += await exchange();
    } while (again);
    setPref('synced', new Date().toISOString());
  } catch (error) {
    if (error.status === 400 || error.status === 401) {
      signOut();
      state.error = 'Вход устарел. Войдите ещё раз.';
    } else {
      state.error = 'Нет связи с облаком. Записи на этом устройстве сохранены и отправятся позже.';
    }
  }
  state.busy = false;
  notify();
  if (pulled) dispatchEvent(new Event('flexyfit-pulled'));
}

export async function startSync() {
  let timer;
  addEventListener('flexyfit-saved', () => {
    clearTimeout(timer);
    timer = setTimeout(sync, 3000);
  });
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  await finishSignIn();
  sync();
}
