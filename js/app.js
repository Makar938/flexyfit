import { getAll } from './db.js';
import { showHistory } from './screens/history.js';
import { showExercises } from './screens/exercises.js';
import { showSettings } from './screens/settings.js';
import { leaveTemplate, showTemplates } from './screens/templates.js';
import { showWorkout } from './screens/workout.js';
import { cloudNote, startSync } from './sync.js';
import { keepAwake } from './timer.js';

const screens = {
  workout: ['Тренировка', ''],
  templates: ['Шаблоны', ''],
  exercises: ['Упражнения', ''],
  history: ['История', ''],
  settings: ['Настройки', ''],
};

let turn = 0;
let leave;

async function show() {
  const current = ++turn;
  // несохранённый шаблон: сначала вопрос, потом переход
  if (!await leaveTemplate() || current !== turn) return;
  const [wanted, ...rest] = location.hash.slice(1).split('/');
  const screen = document.getElementById('screen');
  let name = Object.hasOwn(screens, wanted) ? wanted : 'workout';
  // пока идёт тренировка, другие разделы закрыты (в том числе кнопкой «назад»)
  if (name !== 'workout') {
    const workouts = await getAll('workouts').catch(() => []);
    if (current !== turn) return;
    if (workouts.some((x) => !x.deleted && !x.finishedAt && !x.paused)) {
      history.replaceState(null, '', '#workout');
      name = 'workout';
    }
  }
  const [title] = screens[name];

  leave?.();
  leave = undefined;
  keepAwake(false);
  document.getElementById('title').textContent = title;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === `#${name}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  if (name === 'workout') {
    await showWorkout(screen, () => current === turn);
    return;
  }
  if (name === 'settings') {
    showSettings(screen);
    return;
  }
  if (name === 'templates') {
    await showTemplates(screen, decodeURIComponent(rest[0] ?? ''), rest[1] === 'plan', () => current === turn);
    return;
  }
  if (name === 'history') {
    await showHistory(screen, decodeURIComponent(rest[0] ?? ''), rest[1] ?? '', decodeURIComponent(rest[2] ?? ''), () => current === turn);
    return;
  }
  const [id = '', action = ''] = rest;
  const cleanup = await showExercises(screen, decodeURIComponent(id), action, () => current === turn);
  if (current === turn) leave = cleanup;
}

addEventListener('hashchange', show);
// новые записи из облака показываются сразу, если это не помешает вводу
function refresh() {
  const busy = location.hash.includes('/') || document.body.classList.contains('training')
    || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName) || document.querySelector('dialog[open]');
  if (!busy) show();
}
addEventListener('flexyfit-pulled', refresh);
// приложение открыли на следующий день: план должен заметить прошедшую тренировку
let shownOn = new Date().toDateString();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || shownOn === new Date().toDateString()) return;
  shownOn = new Date().toDateString();
  refresh();
});
// сообщение об облаке видно на всех экранах, кроме настроек: там оно подробнее
const showNote = () => {
  const note = document.getElementById('cloud-note');
  note.textContent = cloudNote();
  note.hidden = !note.textContent || location.hash.startsWith('#settings');
};
addEventListener('flexyfit-cloud', showNote);
addEventListener('hashchange', showNote);
showNote();
show();
startSync();

// На компьютере копия не нужна (мешает видеть изменения); для проверки: ?sw=1
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && (!local || location.search === '?sw=1')) {
  navigator.serviceWorker.register('sw.js');
}
