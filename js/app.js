import { showExercises } from './screens/exercises.js';
import { showSettings } from './screens/settings.js';
import { showTemplates } from './screens/templates.js';
import { showWorkout } from './screens/workout.js';

const screens = {
  workout: ['Тренировка', ''],
  templates: ['Шаблоны', ''],
  exercises: ['Упражнения', ''],
  history: ['История', 'Здесь будут прошлые тренировки.'],
  settings: ['Настройки', ''],
};

let turn = 0;
let leave;

async function show() {
  const [wanted, ...rest] = location.hash.slice(1).split('/');
  const name = Object.hasOwn(screens, wanted) ? wanted : 'workout';
  const [title, text] = screens[name];
  const screen = document.getElementById('screen');
  const current = ++turn;

  leave?.();
  leave = undefined;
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
    await showTemplates(screen, decodeURIComponent(rest[0] ?? ''), () => current === turn);
    return;
  }
  if (name !== 'exercises') {
    screen.textContent = text;
    return;
  }
  const [id = '', action = ''] = rest;
  const cleanup = await showExercises(screen, decodeURIComponent(id), action, () => current === turn);
  if (current === turn) leave = cleanup;
}

addEventListener('hashchange', show);
show();

// На компьютере копия не нужна (мешает видеть изменения); для проверки: ?sw=1
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && (!local || location.search === '?sw=1')) {
  navigator.serviceWorker.register('sw.js');
}
