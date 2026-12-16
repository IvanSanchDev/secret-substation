// How names are ordered everywhere (the Worker's lists and the site's): without regard to case
// or accents, and the key a name is matched on. Imports only limits.js (no DOM), so the Worker
// and Node tests can import it.
import { cleanName } from './limits.js?v=2.0';

export const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' });

// The name key the roster matches on: the name as cleanName cleans it, lower-cased. The same
// rule the Worker stores in people.name_key. '' when the name is not a valid one.
export const nameKey = (name) => {
  const c = cleanName(name);
  return c.ok ? c.value.toLowerCase() : '';
};
