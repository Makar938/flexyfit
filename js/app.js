const screens = {
  workout: ['Тренировка', 'Здесь будет запись подходов.'],
  templates: ['Шаблоны', 'Здесь будут ваши шаблоны тренировок.'],
  exercises: ['Упражнения', 'Здесь будет библиотека упражнений.'],
  history: ['История', 'Здесь будут прошлые тренировки.'],
  settings: ['Настройки', 'Здесь будут настройки и резервная копия.'],
};

function show() {
  const wanted = location.hash.slice(1);
  const name = Object.hasOwn(screens, wanted) ? wanted : 'workout';
  const [title, text] = screens[name];

  document.getElementById('title').textContent = title;
  document.getElementById('screen').textContent = text;

  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === `#${name}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

addEventListener('hashchange', show);
show();

// На компьютере копия не нужна (мешает видеть изменения); для проверки: ?sw=1
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && (!local || location.search === '?sw=1')) {
  navigator.serviceWorker.register('sw.js');
}
