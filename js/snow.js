// Falling snow behind the page. The page draws it itself (no outside files), so the
// Content-Security-Policy stays strict: every per-flake value is a CSS custom property set
// through style.setProperty (CSSOM, which the CSP allows), never a style attribute, and the
// falling is a CSS @keyframes animation. Under prefers-reduced-motion the CSS keeps the
// flakes still, scattered at their --y height.
import { h } from './dom.js?v=2.0';

export const FLAKES_WIDE = 40;
export const FLAKES_NARROW = 18; // under 600 px wide
const NARROW_QUERY = '(max-width: 599.98px)';

export function flakeCount(narrow) {
  return narrow ? FLAKES_NARROW : FLAKES_WIDE;
}

const between = (random, min, max) => min + random() * (max - min);
const fixed = (n, digits = 2) => Number(n.toFixed(digits));

// The custom properties of one flake: where it starts across (and, held still, down) the
// screen, its size and brightness, how far it drifts sideways, how long one fall takes, and
// a negative delay so the sky is already full of snow when the page opens. Sizes run 5 to
// 10 px (a few big ones) so the flakes read on the pale light page too. The still height
// (--y, used only under reduced motion) keeps clear of the very top and bottom edges.
export function flakeProps(random = Math.random) {
  const size = random() < 0.2 ? between(random, 8, 10) : between(random, 5, 7.5);
  const duration = between(random, 10, 20);
  return {
    '--x': `${fixed(between(random, 0, 100))}%`,
    '--y': `${fixed(between(random, 2, 96))}%`,
    '--size': `${fixed(size, 1)}px`,
    '--o': String(fixed(between(random, 0.55, 0.95))),
    '--drift': `${Math.round(between(random, -50, 50))}px`,
    '--dur': `${fixed(duration, 1)}s`,
    '--delay': `${fixed(-between(random, 0, duration), 1)}s`,
  };
}

function fillLayer(layer, count, random) {
  const flakes = [];
  for (let i = 0; i < count; i += 1) flakes.push(h('span', { class: 'flake', style: flakeProps(random) }));
  layer.replaceChildren(...flakes);
}

// Fills `layer` (the fixed div.snowfall behind main) with flakes: 40, or 18 on screens under
// 600 px wide. Turning a phone or resizing across 600 px refills it with the right count.
export function startSnow(layer, { random = Math.random } = {}) {
  if (!layer) return;
  const query = typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_QUERY) : null;
  const narrow = () => (query ? query.matches : window.innerWidth < 600);
  let current = flakeCount(narrow());
  fillLayer(layer, current, random);
  if (query && typeof query.addEventListener === 'function') {
    query.addEventListener('change', () => {
      const next = flakeCount(narrow());
      if (next !== current) {
        current = next;
        fillLayer(layer, current, random);
      }
    });
  }
}
