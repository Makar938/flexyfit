import { getPref, setPref } from '../prefs.js';

export function showSettings(root) {
  const label = document.createElement('label');
  label.textContent = 'Названия упражнений';
  const select = document.createElement('select');
  select.append(new Option('Русский', 'ru'), new Option('English', 'en'));
  select.value = getPref('lang', 'ru');
  select.addEventListener('change', () => setPref('lang', select.value));
  label.append(select);
  root.replaceChildren(label);
}
