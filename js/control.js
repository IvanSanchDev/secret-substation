// The Control Center's view choices, with no DOM (so Node tests import it): the Show options
// and the order and filter of its rows. The admin page keeps the choice across its redraws, not
// across visits (Claude's call: no saving).
import { PACKET_STATUSES } from './limits.js';
import { statusLabel } from './status.js';

const statusOf = (person) => (person && person.receiving ? person.receiving.status : null);

// After the draw, a person who said Yes but is in no packet: an admin can wire them in.
export const isWaiting = (person, phase) => phase === 'drawn' && person.answer === 'yes' && !person.inDraw;

// The "Show" select: All, then one option per packet status, then the people waiting to be
// wired in. Each option says which people it keeps; `phase` is there for options that depend on it.
export const SHOW_OPTIONS = [
  { value: 'all', label: 'All', match: () => true },
  ...PACKET_STATUSES.map((key) => ({
    value: key,
    label: statusLabel(key),
    match: (person) => statusOf(person) === key,
  })),
  { value: 'waiting', label: 'Waiting to be wired in', match: isWaiting },
];

// Generating first, Received last; no status (or an unknown one) after Received.
const rank = (person) => {
  const at = PACKET_STATUSES.indexOf(statusOf(person));
  return at < 0 ? PACKET_STATUSES.length : at;
};
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' });

// The rows to show: the people the Show option keeps (an unknown value shows all), by name, or
// by status then name when `byStatus`. Returns a new list.
export function controlRows(people, { byStatus = false, show = 'all', phase } = {}) {
  const option = SHOW_OPTIONS.find((o) => o.value === show) || SHOW_OPTIONS[0];
  const order = byStatus ? (a, b) => rank(a) - rank(b) || byName(a, b) : byName;
  return (Array.isArray(people) ? people : []).filter((p) => option.match(p, phase)).sort(order);
}
