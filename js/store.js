// What the browser remembers: gridCode, token, personId, isAdmin, name.
// Every localStorage call is wrapped: when storage is blocked or throws, values live in
// memory for this visit only, so the site still works (it just forgets on reload).
const PREFIX = 'secret-substation.';
const memory = new Map();

export function get(name) {
  try {
    const value = globalThis.localStorage.getItem(PREFIX + name);
    if (value !== null) return value;
  } catch {
    // Storage unavailable: fall back to memory.
  }
  return memory.has(name) ? memory.get(name) : null;
}

export function set(name, value) {
  memory.set(name, String(value));
  try {
    globalThis.localStorage.setItem(PREFIX + name, String(value));
  } catch {
    // Remembered for this visit only.
  }
}

export function remove(name) {
  memory.delete(name);
  try {
    globalThis.localStorage.removeItem(PREFIX + name);
  } catch {
    // Nothing more to clear.
  }
}

// Ends the signed-in state in this browser: token, person and admin flag.
export function clearSession() {
  remove('token');
  remove('personId');
  remove('isAdmin');
  remove('name');
}

// The admin flag is kept as '1' (set) or absent (not set).
export function setAdmin(isAdmin) {
  if (isAdmin) set('isAdmin', '1');
  else remove('isAdmin');
}

export function isAdmin() {
  return get('isAdmin') === '1';
}

// Remembers who is signed in: the token when given, then the person's id, admin flag and name.
export function saveSession({ token, me }) {
  if (token !== undefined && token !== null) set('token', token);
  set('personId', me.id);
  setAdmin(me.isAdmin);
  set('name', me.name);
}
