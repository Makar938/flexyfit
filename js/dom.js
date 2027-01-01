export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// Кнопка с рисунком; path — линии внутри поля 24×24
export function icon(label, path, text = '') {
  const node = el('button', { type: 'button', className: 'icon', ariaLabel: label });
  node.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  node.append(text);
  return node;
}

export function select(label, value, options, onChange) {
  const node = el('select', { ariaLabel: label },
    ...options.map(([key, text]) => el('option', { value: key, textContent: text })));
  node.value = value;
  if (onChange) node.addEventListener('change', () => onChange(node.value));
  return node;
}

// Время в двух полях: минуты и секунды
export function durationInput(seconds, onChange) {
  const two = (value) => String(value).padStart(2, '0');
  const field = (label, value) => el('input', {
    value: two(value), inputMode: 'numeric', maxLength: 2, autocomplete: 'off', ariaLabel: label,
  });
  const minutes = field('Минуты отдыха', Math.floor(seconds / 60));
  const rest = field('Секунды отдыха', seconds % 60);
  for (const input of [minutes, rest]) {
    // выделение после касания, чтобы новые цифры заменяли старые
    input.addEventListener('focus', () => setTimeout(() => input.select()));
    input.addEventListener('input', () => {
      input.value = input.value.replace(/\D/g, '');
      onChange(Number(minutes.value) * 60 + Number(rest.value));
    });
    input.addEventListener('blur', () => { input.value = two(input.value); });
  }
  return el('span', { className: 'duration' }, minutes, ':', rest);
}

// Кнопка, которой нужно второе нажатие, если ask() вернул вопрос: он появляется прямо на ней.
// content: надпись или рисунок
export function confirmButton(content, ask, action, props) {
  let armed = 0;
  let timer;
  const node = el('button', { type: 'button', ...props }, content);
  node.reset = () => {
    armed = 0;
    clearTimeout(timer);
    node.classList.remove('armed');
    node.replaceChildren(content);
  };
  node.addEventListener('click', () => {
    // случайное двойное касание не считается подтверждением
    if (armed && Date.now() - armed < 350) return;
    const question = armed ? '' : ask();
    if (question) {
      armed = Date.now();
      node.textContent = question;
      node.classList.add('armed');
      node.focus();
      timer = setTimeout(node.reset, 5000);
      return;
    }
    node.reset();
    action();
  });
  // нажали в другом месте: значит, передумали
  node.addEventListener('blur', () => { if (armed) node.reset(); });
  return node;
}

export function deleteButton(onConfirm) {
  const remove = confirmButton('Удалить', () => 'Уверены? Вернуть будет нельзя', async () => {
    remove.disabled = true;
    try {
      await onConfirm();
    } catch {
      remove.disabled = false;
      remove.textContent = 'Не удалось удалить. Ещё раз';
    }
  }, { className: 'danger' });
  return remove;
}
