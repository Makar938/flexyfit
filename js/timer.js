// Таймер отдыха, сигнал и удержание экрана
import { getPref } from './prefs.js';

// Таймер отдыха временно выключен. Чтобы вернуть, замените false на true.
export const REST_ENABLED = false;

export const restSeconds = () => Number(getPref('rest', '120'));
export const autoRest = () => getPref('autorest', '0') === '1';

let audio;
let armed;
let waiting;
let repeating;
let banner;

// Звук разрешён только после касания, поэтому готовим его заранее
export function prime() {
  try {
    audio ??= new AudioContext();
    audio.resume();
  } catch {
    // без звука останутся вибрация и текст
  }
}

function beep() {
  if (audio?.state !== 'running') return;
  for (const delay of [0, 0.25, 0.5]) {
    const tone = audio.createOscillator();
    tone.type = 'square';
    tone.frequency.value = 880;
    tone.connect(audio.destination);
    tone.start(audio.currentTime + delay);
    tone.stop(audio.currentTime + delay + 0.15);
  }
}

function quiet() {
  clearInterval(repeating);
  if (!banner) return;
  navigator.vibrate?.(0);
  banner.remove();
  banner = undefined;
}

function ring() {
  quiet();
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.textContent = 'Понятно';
  stop.addEventListener('click', quiet);
  const text = document.createElement('p');
  text.textContent = 'Пора делать следующий подход';
  banner = document.createElement('div');
  banner.className = 'alarm';
  banner.role = 'alert';
  banner.append(text, stop);
  document.body.append(banner);

  const vibrate = () => navigator.vibrate?.([500, 200, 500]);
  vibrate();
  if (getPref('signal', 'vibrate') !== 'alarm') return;
  let left = 60; // будильник сам замолкает через минуту
  beep();
  repeating = setInterval(() => {
    if (--left <= 0) {
      clearInterval(repeating);
      return;
    }
    beep();
    vibrate();
  }, 1200);
}

// end — когда кончается отдых (мс); без него сигнал отменяется
export function arm(end) {
  if (end === armed) return;
  armed = end;
  clearTimeout(waiting);
  quiet();
  // давно прошедший отдых не должен звенеть при открытии приложения
  if (!end || end < Date.now() - 60000) return;
  waiting = setTimeout(ring, Math.max(0, end - Date.now()));
}

let awake = false;
let lock;

async function request() {
  if (!awake || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
  try {
    lock = await navigator.wakeLock?.request('screen');
    if (!awake) lock?.release();
  } catch {
    // телефон может отказать, например при низком заряде
  }
}

export function keepAwake(value) {
  awake = value;
  if (value) request();
  else lock?.release().catch(() => {});
}

// Система снимает блокировку, когда приложение свёрнуто
document.addEventListener('visibilitychange', request);
