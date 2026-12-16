// Line icons for the Control Center's row buttons, a chat message's x and the Project Sponsor
// tab's Reload, drawn as SVG through
// createElementNS (never innerHTML). Each is 24 x 24, drawn with the button's text color
// (stroke="currentColor"); the button carries the name in aria-label and its tooltip, so the icon
// itself is hidden from readers.
const NS = 'http://www.w3.org/2000/svg';

// One or more path strings per action.
const PATHS = {
  // A plug going in.
  'wire-in': ['M9 2v6', 'M15 2v6', 'M6 8h12v4a6 6 0 0 1-12 0z', 'M12 18v4'],
  // The same plug with a slash through it.
  'take-out': ['M9 2v6', 'M15 2v6', 'M6 8h12v4a6 6 0 0 1-12 0z', 'M12 18v4', 'M3 3l18 18'],
  // An open hand.
  'take-over': ['M18 11V6a2 2 0 0 0-4 0', 'M14 10V4a2 2 0 0 0-4 0v2', 'M10 10.5V6a2 2 0 0 0-4 0v8',
    'M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.5 0-4-1-5.5-2.5L3 15.6a2 2 0 0 1 3-2.6l2 2'],
  // Two arrows going opposite ways.
  switch: ['M4 8h15', 'M15 4l4 4-4 4', 'M20 16H5', 'M9 12l-4 4 4 4'],
  // An undo arrow.
  'hand-back': ['M9 14L4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11'],
  // An x.
  x: ['M6 6l12 12', 'M18 6L6 18'],
  // An arrow going round.
  reload: ['M21 12a9 9 0 1 1-9-9c2.5 0 4.9 1 6.7 2.7L21 8', 'M21 3v5h-5'],
};

export function actionIcon(kind) {
  const svg = document.createElementNS(NS, 'svg');
  const attrs = {
    viewBox: '0 0 24 24', width: '18', height: '18', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': 'true', focusable: 'false',
  };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
  for (const d of PATHS[kind]) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
