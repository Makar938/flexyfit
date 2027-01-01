// Гранёный силуэт с подсвеченными мышцами для плана на неделю. Нарисован для FlexyFit, чужих картинок в нём нет.
// Нарисована правая половина (середина на x=0), левая получается зеркально.
// Цвета берутся из app.css: основные мышцы --accent, помогающие --help, остальное --body
import { el } from './dom.js';
import { names } from './catalog.js';

// [мышца как в MUSCLES или пусто, контур]; «traps|middle back»: подсвечивает любая из них
const HEAD = [['', 'M-0.5 2L13 3L20 11L21 27L24 29L22 41L18 43L14 54L7 61L-0.5 62Z']];
// в верхней половине рука обрезана, чтобы фигура была крупнее
const SHORT_ARM = [['forearms', 'M61 161L72 164L75 178L66 174Z'], ['forearms', 'M76 163L83 152L86 164L79 179Z']];
const ARM = [
  ['forearms', 'M61 161L72 164L80 196L74 198Z'], ['forearms', 'M76 163L83 152L91 178L88 196L83 196Z'],
  ['', 'M75 202L88 200L92 216L86 229L78 222Z'],
];
const FRONT = [
  ['', 'M-0.5 66L6 64L1 84L-0.5 84Z'], ['neck', 'M4 86L11 60L15 73L10 86Z'], ['traps', 'M18 71L24 79L46 87L14 88Z'],
  ['chest', 'M2 92L16 90L42 91L54 106L50 121L36 130L16 127L2 120Z'],
  ['shoulders', 'M46 89L59 90L67 124L57 107Z'], ['shoulders', 'M62 91L73 100L79 119L70 126Z'],
  ['biceps', 'M56 112L66 130L72 159L61 156L54 136Z'], ['biceps', 'M69 131L79 123L83 147L75 159Z'],
  ['lats', 'M47 127L51 123L51 142L43 163L41 152Z'], ['', 'M33 134L45 128L39 143Z'],
  ['abdominals', 'M2 125L16 131L28 133L25 144L2 141Z'], ['abdominals', 'M2 145L25 148L25 160L2 159Z'],
  ['abdominals', 'M2 163L25 164L24 177L2 178Z'], ['abdominals', 'M2 182L24 181L18 199L2 206Z'],
  ['abdominals', 'M31 137L37 146L39 161L29 162Z'], ['abdominals', 'M29 166L40 165L36 184L26 194L28 180Z'],
];
const BACK = [
  ['neck', 'M2 65L11 61L14 73L2 80Z'],
  ['traps', 'M2 84L16 75L25 81L48 88L34 96L21 105L2 110Z'], ['traps|middle back', 'M2 114L19 108L15 134L2 158Z'],
  ['shoulders', 'M51 89L62 90L74 100L79 118L66 115L42 99Z'],
  ['middle back', 'M38 100L63 117L51 126L24 116L23 108Z'],
  ['lats', 'M22 120L48 130L54 127L52 146L39 171L18 149L18 135Z'],
  ['lower back', 'M2 163L15 152L36 175L32 190L14 196L2 204Z'],
  ['triceps', 'M58 121L68 119L71 140L66 157L56 143Z'], ['triceps', 'M71 120L79 122L83 147L74 160L69 158L74 140Z'],
];
const FRONT_LEGS = [
  ['', 'M2 211L19 204L30 193L39 190L43 205L30 212L12 238L2 238Z'],
  ['abductors', 'M44 209L50 232L49 256L41 236L34 215Z'],
  ['adductors', 'M14 241L19 235L17 264L10 284L5 262L4 243Z'],
  ['quadriceps', 'M31 218L38 238L48 262L47 288L40 306L33 300L31 266Z'],
  ['quadriceps', 'M27 222L28 264L30 302L19 308L12 292L20 266L22 232Z'],
  ['', 'M17 312L30 306L38 311L36 326L20 326Z'],
  ['calves', 'M38 330L44 350L40 378L34 392L32 360Z'], ['', 'M24 331L34 331L29 360L31 396L24 396L20 360Z'],
  ['calves', 'M18 330L21 332L17 360L20 386L12 362L12 346Z'],
  ['', 'M21 400L33 400L42 416L18 416Z'],
];
const BACK_LEGS = [
  ['glutes', 'M2 209L15 201L34 195L44 214L46 238L35 249L14 250L2 242Z'],
  ['hamstrings', 'M7 254L21 255L23 300L14 310L8 290Z'], ['hamstrings', 'M25 255L38 253L47 244L48 280L41 308L28 303Z'],
  ['', 'M17 314L27 308L39 313L37 324L19 324Z'],
  ['calves', 'M16 328L26 328L26 374L18 366L11 346Z'], ['calves', 'M30 328L39 328L46 348L41 368L30 375Z'],
  ['', 'M20 373L28 380L38 374L34 396L23 396Z'], ['', 'M22 400L35 400L40 414L20 414Z'],
];
// что рисовать, сколько места занимает фигура в ширину и какая часть по высоте видна
const PARTS = {
  upper: { front: [...HEAD, ...SHORT_ARM, ...FRONT], back: [...HEAD, ...SHORT_ARM, ...BACK], width: 180, top: -4, height: 216 },
  lower: { front: FRONT_LEGS, back: BACK_LEGS, width: 112, top: 184, height: 238 },
  full: { front: [...HEAD, ...ARM, ...FRONT, ...FRONT_LEGS], back: [...HEAD, ...ARM, ...BACK, ...BACK_LEGS], width: 196, top: -4, height: 426 },
};

// view: что вернула bodyView из logic.js. Фигур одна или две: спереди и сзади
export function bodyPicture({ muscles, helpers, part, sides }) {
  const { width, top, height, ...figures } = PARTS[part];
  const mark = (key) => {
    const any = (list) => key.split('|').some((x) => list.includes(x));
    return any(muscles) ? ' class="work"' : any(helpers) ? ' class="help"' : '';
  };
  const figure = (side, i) => {
    const half = figures[side].map(([key, d]) => `<path d="${d}"${mark(key)}/>`).join('');
    return `<g transform="translate(${width * (i + 0.5)} 0)">${half}<g transform="scale(-1 1)">${half}</g></g>`;
  };
  const box = el('span', { className: 'body-picture', role: 'img', ariaLabel: muscles.length ? `Мышцы: ${names(muscles)}${helpers.length ? `, помогают: ${names(helpers)}` : ''}` : 'Тренировка' });
  box.innerHTML = `<svg viewBox="0 ${top} ${width * sides.length} ${height}" aria-hidden="true">${sides.map(figure).join('')}</svg>`;
  return box;
}
