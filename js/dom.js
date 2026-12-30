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
