import { el, select, durationInput } from '../dom.js';
import { getPref, setPref } from '../prefs.js';
import { REST_ENABLED } from '../timer.js';
import { session, signIn, signOut, state, sync } from '../sync.js';

const field = (text, key, fallback, options) =>
  el('label', {}, text, select(text, getPref(key, fallback), options, (value) => setPref(key, value)));

const button = (textContent, onClick, props = {}) => {
  const node = el('button', { type: 'button', textContent, ...props });
  node.addEventListener('click', onClick);
  return node;
};

function cloud() {
  const box = el('div', { className: 'form' });
  const draw = () => {
    const user = session();
    const synced = getPref('synced', '');
    const note = state.busy ? 'Синхронизация…'
      : state.error || (synced && `Сохранено в облаке: ${new Date(synced).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`);
    box.replaceChildren(
      el('h3', { textContent: 'Облако' }),
      el('p', { textContent: user ? `Вы вошли: ${user.email}` : 'Войдите, чтобы тренировки и шаблоны были на всех ваших устройствах.' }),
      note ? el('p', { textContent: note, role: 'status' }) : '',
      ...(user
        ? [button('Синхронизировать сейчас', sync, { disabled: state.busy }), button('Выйти из аккаунта', signOut)]
        : [button('Войти через Google', signIn, { className: 'primary' })]));
  };
  const update = () => (box.isConnected ? draw() : removeEventListener('flexyfit-cloud', update));
  addEventListener('flexyfit-cloud', update);
  draw();
  return box;
}

export function showSettings(root) {
  const auto = el('input', { type: 'checkbox', checked: getPref('autorest', '0') === '1' });
  auto.addEventListener('change', () => setPref('autorest', auto.checked ? '1' : '0'));
  root.replaceChildren(el('div', { className: 'form' },
    field('Названия упражнений', 'lang', 'ru', [['ru', 'Русский'], ['en', 'English']]),
    ...(REST_ENABLED ? [
      el('h3', { textContent: 'Таймер отдыха' }),
      el('div', { className: 'rest-default' }, el('span', { textContent: 'Время отдыха (мин : сек)' }),
        durationInput(Number(getPref('rest', '120')), (value) => setPref('rest', value))),
      el('label', { className: 'check' }, auto, 'Запускать автоматически после подхода'),
      field('Сигнал в конце отдыха', 'signal', 'vibrate', [
        ['vibrate', 'Вибрация'], ['alarm', 'Будильник (звук и вибрация)'],
      ]),
    ] : []),
    cloud(),
  ));
}
