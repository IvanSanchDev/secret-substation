// Plain words for every error code the Worker sends (and "offline" from api.js), in one place.
// No DOM here, so Node tests can import it. A text is a string, or a function of the error's data.
import { DRAW_MIN } from './limits.js';

const GENERIC = 'Something went wrong on the grid. Try again in a moment.';

// "2026-12-02T15:45:00.000Z" -> "3:45 PM" today, or "Thu, Dec 10, 3:45 PM" on another day.
function formatUntil(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
}

const plural = (n, one, many) => (n === 1 ? one : many);

export const MESSAGES = {
  // Any screen
  offline: 'Cannot reach the grid. Check your connection and try again.',
  bad_grid_code: 'That grid code does not match. Check the invite, or ask an admin.',
  not_signed_in: 'Please sign in again.',
  not_admin: 'Only admins can do that.',
  too_large: 'That is more than the grid can carry. Shorten it and try again.',
  not_found: 'That name is no longer on the roster. The list has been refreshed.',

  // Sign-in
  wrong_key: (data) => {
    const raw = data ? data.triesLeft : null;
    const left = raw == null ? NaN : Number(raw);
    return Number.isFinite(left)
      ? `That key does not match. ${left} ${plural(left, 'try', 'tries')} left.`
      : 'That key does not match.';
  },
  locked: (data) => {
    const until = data && data.lockedUntil ? formatUntil(data.lockedUntil) : null;
    return until
      ? `Too many wrong keys. This name is locked until ${until}.`
      : 'Too many wrong keys. This name is locked for a while.';
  },
  already_claimed: 'Someone just set up that name. Enter its switching key, or ask an admin to reset it.',
  not_claimed: 'That name has not set up a switching key yet.',

  // Your switchboard
  closed: 'Sign-up has closed, so the answer cannot change.',

  // Admin: roster
  last_admin: 'There must always be at least one admin. Make someone else an admin first.',
  is_admin: 'Remove their admin rights first, then reset the key. Make them admin again once they set a new key.',
  duplicate_name: 'Another Node already has that name.',
  in_draw: 'That Node is in the draw, so they cannot be removed while the grid is energized.',
  demo_exists: 'The demo Nodes are already on the roster.',

  // The draw
  busy: 'Answers kept changing while the grid was energizing, so nothing was drawn. Try again.',
  too_few: (data) => {
    const raw = data ? data.count : null;
    const count = raw == null ? NaN : Number(raw);
    if (!Number.isFinite(count)) return `The grid needs at least ${DRAW_MIN} Nodes who said Yes to energize.`;
    if (count === 0) return `No Node has said Yes yet. The grid needs at least ${DRAW_MIN} to energize.`;
    return `Only ${count} ${plural(count, 'Node', 'Nodes')} said Yes. The grid needs at least ${DRAW_MIN} to energize.`;
  },
  already_drawn: 'The grid is already energized.',
  not_drawn: 'The grid is not energized yet.',
  opened: 'A Secret Substation has already revealed their Node, so the draw cannot be undone.',

  // Energy packets
  not_revealed: 'Reveal your Node first.',
  not_shipped: 'The energy packet is still Generating, so it cannot be marked received yet.',
  received: 'Your Node has already confirmed they received it.',
};

// The words to show for an error. An `invalid` error with field messages gives its first one;
// a code without words here gives `fallback`, or the generic line.
export function messageFor(err, fallback) {
  const code = err && typeof err.code === 'string' ? err.code : '';
  const data = (err && err.data) || {};
  if (code === 'invalid' && data.errors && typeof data.errors === 'object') {
    const first = Object.values(data.errors).find(Boolean);
    if (first) return String(first);
  }
  const text = Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : null;
  if (typeof text === 'function') return text(data);
  if (text) return text;
  return fallback || GENERIC;
}
