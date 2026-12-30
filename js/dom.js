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
