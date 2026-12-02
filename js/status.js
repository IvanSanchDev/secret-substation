// Energy packet statuses: the words and the lamp for each key. No DOM here, so Node tests
// (and any view) can import it. The keys and their order are PACKET_STATUSES in limits.js.
// The keys stay as stored; only the words changed at the v1.1 hands-on check: "energized"
// reads Received and only the Node sets it, by confirming they received the packet.
// Lamps (changed at the second hands-on round, 2026-12-02): green Generating, yellow In
// Transmission, red Delivered, and a moving Christmas rainbow once Received.

export const STATUS = Object.freeze({
  generating: Object.freeze({ label: 'Generating', lamp: 'on' }),
  transmission: Object.freeze({ label: 'In Transmission', lamp: 'yellow' }),
  delivered: Object.freeze({ label: 'Delivered', lamp: 'red' }),
  energized: Object.freeze({ label: 'Received', lamp: 'rainbow' }),
});

const known = (key) => typeof key === 'string' && Object.hasOwn(STATUS, key);

// The words for a status key; an unknown key reads "Unknown".
export function statusLabel(key) {
  return known(key) ? STATUS[key].label : 'Unknown';
}

// The lamp kind for a status key; an unknown key gets the gray "off" lamp.
export function statusLamp(key) {
  return known(key) ? STATUS[key].lamp : 'off';
}

// How many of the board's nodes are at each status: all four statuses in order, each with its
// words, lamp and count (0 when none). Nodes with an unknown status are not counted.
export function statusCounts(nodes) {
  const list = Array.isArray(nodes) ? nodes : [];
  return Object.entries(STATUS).map(([key, { label, lamp }]) => ({
    key, label, lamp, count: list.filter((n) => n && n.status === key).length,
  }));
}
