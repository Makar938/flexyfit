import { getAll, putAll } from '../db.js';
import { el, select, durationInput } from '../dom.js';
import { ALL_DAYS, BACKUP_PREFS, DAYS, DAYS_FULL, DEFAULT_PER_WEEK, parseDays, plural, makeBackup, parseBackup, planRestore } from '../logic.js';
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

const when = (iso) => new Date(iso).toLocaleString('ru', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const MAX_FILE_BYTES = 50 * 1024 * 1024;

async function readAll() {
  const [exercises, templates, workouts, plans] = await Promise.all(['exercises', 'templates', 'workouts', 'plans'].map(getAll));
  return { exercises, templates, workouts, plans };
}

function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = el('a', { href: url, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  // телефон может начать сохранение не сразу
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// restored вызывается после восстановления, чтобы показать новые настройки
function backupBox(restored, message = '') {
  const last = el('p', {});
  const status = el('p', { role: 'status', textContent: message });
  const error = el('p', { className: 'error', role: 'alert' });
  const question = el('div', { className: 'form', hidden: true });
  const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true });

  const drawLast = () => {
    const date = getPref('backup', '');
    last.textContent = date ? `Последняя копия: ${when(date)}` : 'Копию в файл вы ещё не делали.';
  };
  const clear = () => {
    status.textContent = '';
    error.textContent = '';
    question.hidden = true;
    question.replaceChildren();
  };

  const save = button('Сохранить копию в файл', async () => {
    clear();
    save.disabled = true;
    try {
      const now = new Date();
      const settings = Object.fromEntries(Object.keys(BACKUP_PREFS)
        .map((key) => [key, getPref(key, null)]).filter(([, value]) => value !== null));
      const text = JSON.stringify(makeBackup(await readAll(), settings, now.toISOString()));
      const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
      download(text, `flexyfit-${day}.json`);
      // копия сразу проверяется так же, как при восстановлении
      if (parseBackup(text).error) {
        error.textContent = 'Файл создан, но проверку не прошёл: восстановиться из него не получится.';
      } else {
        setPref('backup', now.toISOString());
        status.textContent = 'Файл передан на сохранение. Обычно он в папке «Загрузки».';
      }
      drawLast();
    } catch {
      error.textContent = 'Не удалось сделать копию. Попробуйте ещё раз.';
    }
    save.disabled = false;
  });

  const ask = async (backup) => {
    const { count } = planRestore(await readAll(), backup, new Date().toISOString());
    const confirm = button('Восстановить', async () => {
      confirm.disabled = true;
      cancel.disabled = true;
      try {
        // пока открыт вопрос, записи могли обновиться из облака
        const { records } = planRestore(await readAll(), backup, new Date().toISOString());
        await putAll(records);
      } catch {
        clear();
        error.textContent = 'Не удалось восстановить. Записи не изменились, попробуйте ещё раз.';
        return;
      }
      for (const [key, value] of Object.entries(backup.settings)) setPref(key, value);
      restored('Готово: записи восстановлены.');
    }, { className: 'primary' });
    const cancel = button('Отмена', clear);
    question.replaceChildren(
      el('p', { textContent: `Копия от ${when(backup.createdAt)}. Тренировок: ${backup.workouts.length}, шаблонов: ${backup.templates.length}, своих упражнений: ${backup.exercises.length}, планов на неделю: ${backup.plans.length}.` }),
      el('p', { textContent: `Будет добавлено: ${count.added}, заменено: ${count.changed}, без изменений: ${count.same}.` }),
      el('p', { textContent: 'Записи, которых нет в файле, останутся. Заменённые записи обновятся и в облаке, вернуть их прежний вид будет нельзя.' }),
      confirm, cancel);
    question.hidden = false;
    question.scrollIntoView({ block: 'nearest' });
  };

  file.addEventListener('change', async () => {
    const [chosen] = file.files;
    if (!chosen) return;
    clear();
    try {
      const { backup, error: problem } = chosen.size > MAX_FILE_BYTES
        ? { error: 'Файл слишком большой. Это не похоже на копию FlexyFit.' }
        : parseBackup(await chosen.text());
      if (problem) error.textContent = problem;
      else await ask(backup);
    } catch {
      error.textContent = 'Не удалось открыть файл. Попробуйте ещё раз.';
    }
    // чтобы тот же файл можно было выбрать снова
    file.value = '';
  });

  drawLast();
  return el('div', { className: 'form block' },
    el('h3', { textContent: 'Резервная копия' }),
    el('p', { textContent: 'Тренировки, шаблоны, планы, свои упражнения и настройки в одном файле.' }),
    last, save, button('Восстановить из файла', () => file.click()), file, question, status, error);
}

function cloud() {
  const box = el('div', { className: 'form block' });
  const draw = () => {
    const user = session();
    const synced = getPref('synced', '');
    const note = state.busy ? 'Синхронизация…'
      : state.error || (synced && `Сохранено в облаке: ${new Date(synced).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`);
    box.replaceChildren(
      el('h3', { textContent: 'Облако' }),
      el('p', { textContent: user ? `Вы вошли: ${user.email}` : 'Войдите, чтобы тренировки и шаблоны были на всех ваших устройствах.' }),
      note ? el('p', { textContent: note, role: 'status' }) : '',
      user && state.plansLocal ? el('p', { textContent: 'План на неделю пока хранится только на этом устройстве.' }) : '',
      ...(user
        ? [button('Синхронизировать сейчас', sync, { disabled: state.busy }), button('Выйти из аккаунта', signOut)]
        : [button('Войти через Google', signIn, { className: 'primary' })]));
  };
  const update = () => (box.isConnected ? draw() : removeEventListener('flexyfit-cloud', update));
  addEventListener('flexyfit-cloud', update);
  draw();
  return box;
}

// Сколько раз и в какие дни: от этого зависят места в плане на неделю
function weekBox() {
  const times = () => Number(getPref('perweek', DEFAULT_PER_WEEK));
  const days = () => parseDays(getPref('days', ALL_DAYS));
  const note = el('p', { role: 'status' });
  const buttons = DAYS.map((text, day) => button(text, () => {
    const chosen = days().includes(day) ? days().filter((x) => x !== day) : [...days(), day].sort();
    // хотя бы один день остаётся
    if (chosen.length) setPref('days', chosen.join(','));
    draw();
  }, { ariaLabel: DAYS_FULL[day] }));
  const draw = () => {
    buttons.forEach((node, day) => { node.ariaPressed = String(days().includes(day)); });
    const count = days().length;
    note.textContent = count < times()
      ? `Дней выбрано меньше, чем тренировок, поэтому в плане будет ${plural(count, 'место', 'места', 'мест')}.` : '';
  };
  draw();
  return el('div', { className: 'form block' }, el('h3', { textContent: 'План на неделю' }),
    el('label', {}, 'Сколько раз в неделю вы готовы ходить в зал',
      select('Сколько раз в неделю', String(times()), DAYS.map((_, i) => [String(i + 1), plural(i + 1, 'раз', 'раза', 'раз')]),
        (value) => { setPref('perweek', value); draw(); })),
    el('div', { role: 'group', ariaLabel: 'Дни для тренировок' }, el('span', { className: 'legend', textContent: 'В какие дни вы можете заниматься' }),
      el('div', { className: 'tiles days' }, ...buttons)),
    note);
}

export function showSettings(root, message) {
  const auto = el('input', { type: 'checkbox', checked: getPref('autorest', '0') === '1' });
  auto.addEventListener('change', () => setPref('autorest', auto.checked ? '1' : '0'));
  const box = el('div', { className: 'form' });
  box.append(
    weekBox(),
    el('div', { className: 'block' }, el('h3', { textContent: 'Язык' }),
      field('Названия упражнений', 'lang', 'ru', [['ru', 'Русский'], ['en', 'English']])),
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
    backupBox((text) => { if (root.contains(box)) showSettings(root, text); }, message),
    // авторы рисунков разрешают их использовать при условии видимой ссылки
    el('p', {}, 'Рисунки упражнений: ',
      el('a', { href: 'https://repdb.co', target: '_blank', rel: 'noopener', className: 'credit', textContent: 'Exercise data by RepDB (repdb.co)' }),
      ' и ',
      el('a', { href: 'https://github.com/everkinetic/data', target: '_blank', rel: 'noopener', className: 'credit', textContent: 'Everkinetic' }),
      ' (',
      el('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/', target: '_blank', rel: 'noopener', className: 'credit', textContent: 'CC BY-SA 4.0' }),
      ', фон изменён).'),
  );
  root.replaceChildren(box);
}
