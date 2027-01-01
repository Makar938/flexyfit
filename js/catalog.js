// Полный список упражнений: база плюс свои
import { getAll } from './db.js';
import { MUSCLES, EQUIPMENT } from './labels.js';
import { fixMuscles, ownExercises } from './logic.js';
import { usePhotos } from './pictures.js';
import { getPref } from './prefs.js';
import { POPULAR } from './popular.js';

let library;

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

function loadLibrary() {
  library ??= Promise.all(['data/exercises.json', 'data/names-ru.json', 'data/instructions-ru.json'].map(json))
    .then(([list, namesRu, stepsRu]) => list.map(fixMuscles).map((x) => ({
      ...x,
      nameRu: namesRu[x.id],
      // в исходной базе встречаются пустые шаги
      instructions: x.instructions.filter(Boolean),
      instructionsRu: stepsRu[x.id]?.filter(Boolean),
    })))
    .catch((error) => {
      library = undefined;
      throw error;
    });
  return library;
}

export async function loadExercises() {
  const [list, own] = await Promise.all([loadLibrary(), getAll('exercises')]);
  const mine = ownExercises(own);
  usePhotos(mine);
  return [...list, ...mine];
}

export const lang = () => getPref('lang', 'ru');
export const title = (x) => (lang() === 'ru' && x.nameRu) || x.name;
export const byTitle = (a, b) => title(a).localeCompare(title(b), lang(), { ignorePunctuation: true });
const rank = (x) => (POPULAR.indexOf(x.id) + 1) || POPULAR.length + 1;
export const isPopular = (x) => POPULAR.includes(x.id);
export const byPopular = (a, b) => rank(a) - rank(b) || byTitle(a, b);
export const names = (keys) => keys.map((key) => MUSCLES[key] ?? key).join(', ');
export const muscleLines = (x) => [
  x.primaryMuscles.length ? `Основные: ${names(x.primaryMuscles)}` : '',
  x.secondaryMuscles.length ? `Вспомогательные: ${names(x.secondaryMuscles)}` : '',
].filter(Boolean);
export const summary = (x) => [names(x.primaryMuscles), EQUIPMENT[x.equipment], x.custom ? 'своё' : '']
  .filter(Boolean).join(' · ');
