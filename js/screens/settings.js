import { el, select, durationInput } from '../dom.js';
import { getPref, setPref } from '../prefs.js';
import { REST_ENABLED } from '../timer.js';

const field = (text, key, fallback, options) =>
  el('label', {}, text, select(text, getPref(key, fallback), options, (value) => setPref(key, value)));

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
  ));
}
