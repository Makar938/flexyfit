// Мелкие настройки на этом устройстве
export function getPref(key, fallback) {
  try {
    return localStorage.getItem(`flexyfit.${key}`) ?? fallback;
  } catch {
    return fallback;
  }
}

export function setPref(key, value) {
  try {
    localStorage.setItem(`flexyfit.${key}`, value);
  } catch {
    // без хранилища выбор просто не запомнится
  }
}
