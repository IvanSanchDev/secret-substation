// Plain words for every error code the Worker sends (and "offline" from api.js), in one place.
// No DOM here, so Node tests can import it. A text is a string, or a function of the error's data.
import { DRAW_MIN } from './limits.js?v=1.7';
import { formatUntil } from './dates.js?v=1.7';

const GENERIC = 'Something went wrong on the grid. Try again in a moment.';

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
  owner: "That is the grid's owner. Only the owner can change that.",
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

  // Changes to the loop after the draw
  not_yes: 'They have not said Yes. They sign up Yes first, then you can wire them in.',
  in_loop: 'They are already in the loop.',
  not_in_loop: 'They are not in the loop.',
  no_room: 'Every Santa has shipped, so there is no place to wire in a newcomer. Take over a Node instead, or wire them in next season.',
  wire_busy: 'Someone changed the loop at the same moment. Try Wire in again.',
  santa_shipped: 'Their Santa already shipped. Take over their Node instead, so the Node still gets a packet, or keep them in.',
  santa_covered: 'An admin covers the packet coming to them. Hand it back first, then take them out.',
  shipped: 'They already shipped to their Node. Keep them in.',
  covering: 'Hand back the Nodes they cover first.',
  loop_too_small: `Taking them out would leave fewer than ${DRAW_MIN} in the loop, and then everyone could work out their Santa. Keep them in.`,
  takeout_busy: 'Someone changed the loop at the same moment. Try Take out again.',
  self_node: 'A Santa cannot give to themselves.',
  already_node: 'They already give to that Node.',
  switch_busy: 'The loop was changing at the same moment. Try again.',
  switch_stuck: 'Every Santa between them has already shipped, so this switch cannot keep one loop. Pick another Substation.',
  switch_moved: 'The loop changed while you were choosing, so this switch would now change other Santas. Look at it again and switch once more.',
  own_node: 'That is your own Node: you would be your own Secret Substation. Another admin can take it over.',
  already_yours: 'You already send or cover this packet.',
  covered: 'Another admin already covers this Node. Hand it back first.',
  not_covered: 'Nobody covers this Node any more.',

  // Energy packets
  not_revealed: 'Reveal your Node first.',
  not_shipped: 'The energy packet is still Generating, so it cannot be marked received yet.',
  received: 'Your Node has already confirmed they received it.',
  taken_over: 'An admin has taken over as Santa for your Node. You have nothing to send this season.',
  not_covering: 'You no longer cover that Node.',

  // Chat
  not_in_chat: 'This chat is no longer yours. The page now shows your chats as they are.',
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

// A 409 means the screen is out of date (the draw, a reveal, the loop or a Take over changed
// while the page was open) when the Worker flags it with `stale: true` (worker/src/http.js
// STALE_CODES). The screen reloads instead of keeping a stale view with an error under it.
export function isStale(err) {
  return Boolean(err) && err.status === 409 && Boolean(err.data) && err.data.stale === true;
}
