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

// "1 Node", "3 Nodes": a count and a word that takes an "s" when the count is not 1.
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Replaces an element's children (same rules as h).
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

// One per screen. The returned function runs one request from a button: it disables the button,
// shows a busy label and holds its width until the request settles, and returns the result (a
// failure is thrown on to the caller). While any request from the same screen is running, a
// further call returns undefined without starting `run`, so a double click sends one request.
export function screenBusy() {
  let running = false;
  return async function busy(button, run, label = 'Working...') {
    if (running) return undefined;
    running = true;
    const text = button.textContent;
    const wasDisabled = button.disabled;
    button.style.minWidth = `${button.offsetWidth}px`;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = label;
    try {
      return await run();
    } finally {
      button.textContent = text;
      button.disabled = wasDisabled;
      button.removeAttribute('aria-busy');
      button.style.minWidth = '';
      running = false;
    }
  };
}

// Shows a status message in a note element: class "note" plus an optional tone
// (for example "error" or "ok"), and the text (empty clears it).
export function setNote(el, text, tone, extraClass) {
  el.className = ['note', extraClass, tone].filter(Boolean).join(' ');
  fill(el, text || '');
}

// The observer that keeps each CSS variable, by its name: { el, observer }.
const tracked = new Map();

// Keeps the CSS variable `name` on the page at `el`'s real height while it is on the page: what
// sticks or scrolls under a frozen bar needs it, and a bar can wrap. One observer per variable: a
// redraw that tracks a new element in its place stops the old one's, and the same element again
// changes nothing. The variable is set only when the height changed. No observer, no variable:
// app.css has a fallback for each.
export function trackHeight(el, name) {
  if (!el || typeof ResizeObserver !== 'function') return;
  const old = tracked.get(name);
  if (old && old.el === el) return;
  if (old) old.observer.disconnect();
  const root = document.documentElement;
  const observer = new ResizeObserver(() => {
    if (!el.offsetHeight) return;
    const value = `${el.offsetHeight}px`;
    if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
  });
  observer.observe(el);
  tracked.set(name, { el, observer });
}

// Focuses the first element found under `root` for the selectors, tried in order, and returns it.
// With no match it returns null and focuses nothing.
export function focusFirst(root, ...selectors) {
  for (const selector of selectors) {
    const el = root && root.querySelector(selector);
    if (el) {
      el.focus();
      return el;
    }
  }
  return null;
}
