// The only way views build DOM. Strings always become text nodes (never parsed as HTML).
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'innerHTML' || key === 'outerHTML') throw new Error('h(): HTML is not allowed');
    if (key.startsWith('on')) {
      if (typeof value !== 'function') throw new Error(`h(): ${key} must be a function`);
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'class') {
      el.className = value;
    } else if (key === 'style') {
      for (const [prop, v] of Object.entries(value)) el.style.setProperty(prop, String(v));
    } else {
      el.setAttribute(key, value === true ? '' : String(value));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === true) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

// Replaces an element's children (same rules as h).
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

// Disables the button and shows a busy label until the promise settles, so a second
// click cannot send the request twice. Returns the promise's result.
export async function busy(button, promise, label = 'Working...') {
  const text = button.textContent;
  const wasDisabled = button.disabled;
  button.style.minWidth = `${button.offsetWidth}px`;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.textContent = label;
  try {
    return await promise;
  } finally {
    button.textContent = text;
    button.disabled = wasDisabled;
    button.removeAttribute('aria-busy');
    button.style.minWidth = '';
  }
}

// Shows a status message in a note element: class "note" plus an optional tone
// (for example "error" or "ok"), and the text (empty clears it).
export function setNote(el, text, tone, extraClass) {
  el.className = ['note', extraClass, tone].filter(Boolean).join(' ');
  fill(el, text || '');
}
