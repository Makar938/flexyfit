export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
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

// Кнопка, которой нужно второе нажатие, если ask() вернул вопрос
export function confirmButton(text, ask, action, props) {
  let armed = false;
  const node = el('button', { type: 'button', textContent: text, ...props });
  node.reset = () => { armed = false; node.textContent = text; };
  node.addEventListener('click', () => {
    const question = armed ? '' : ask();
    if (question) {
      armed = true;
      node.textContent = question;
      node.focus();
      return;
    }
    action();
  });
  return node;
}

// Удаление в два нажатия: второе подтверждает
export function deleteButton(question, onConfirm, label = 'Удалить') {
  const remove = el('button', { type: 'button', className: 'danger', textContent: label });
  const cancel = el('button', { type: 'button', textContent: 'Оставить', hidden: true });
  const warning = el('p', { className: 'error', role: 'alert' });
  let confirming = false;
  const setConfirming = (value) => {
    confirming = value;
    remove.textContent = value ? 'Да, удалить навсегда' : label;
    cancel.hidden = !value;
    warning.textContent = value ? question : '';
  };
  cancel.addEventListener('click', () => setConfirming(false));
  remove.addEventListener('click', async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    remove.disabled = true;
    try {
      await onConfirm();
    } catch {
      remove.disabled = false;
      warning.textContent = 'Не удалось удалить. Попробуйте ещё раз.';
    }
  });
  return [warning, remove, cancel];
}
