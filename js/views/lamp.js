// A breaker-style status lamp. Kinds: on (green, connected), wait (amber), off (gray), red,
// yellow (In Transmission) and rainbow (Received: a moving Christmas rainbow with a neon glow).
import { h } from '../dom.js?v=1.7';

export function lamp(kind, index) {
  const style = index === undefined ? undefined : { '--i': Math.min(index, 30) };
  return h('span', { class: `lamp lamp-${kind}`, 'aria-hidden': 'true', style });
}
