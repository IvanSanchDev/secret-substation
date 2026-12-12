// The Grid status board (home page). Before the draw: who joined, and the counts. After the
// draw: each Node in the draw with their energy packet's status lamp, and the totals.
// Never shows lockers, nameplate data or codes (the Worker never sends them). Santas show only
// when the Worker sends them, which it does for a signed-in admin alone.
import { h, fill, plural } from '../dom.js?v=1.6';
import { plateWords } from '../limits.js?v=1.6';
import { api } from '../api.js?v=1.6';
import * as store from '../store.js?v=1.6';
import { statusLabel, statusLamp, statusCounts } from '../status.js?v=1.6';
import { formatDrawDate } from '../dates.js?v=1.6';
import { lamp } from './lamp.js?v=1.6';
import { loadErrorBand } from './band.js?v=1.6';

// The studio label above the title, as on Pulse Check's start page (shown in capitals by CSS).
function presents() {
  return h('p', { class: 'presents' },
    h('img', { class: 'presents-logo', src: 'assets/manyhats-logo-christmas-small.svg', alt: '', width: 24, height: 24 }),
    'ManyHats Studios™ Presents');
}

export function renderBoard() {
  const datePlate = h('span', { class: 'plate', hidden: true });
  // The first plate: the gift limit an admin set, else the fixed "$25 max" (as before v1.6). Shown
  // once the board is read, so a grid with a gift limit never shows the $25 first.
  const limitPlate = h('span', { class: 'plate', hidden: true });
  const band = h('div', { class: 'band board-band', 'aria-live': 'polite' }, h('span', { class: 'band-note' }, 'Reading the grid...'));
  const body = h('div', { class: 'board-body' });
  const legend = h('p', { class: 'board-legend' });

  function showSignup(data) {
    const joined = Array.isArray(data.joined) ? data.joined : [];
    const total = Number(data.total) || 0;
    const waiting = Number(data.notAnsweredCount) || 0;
    const declined = Math.max(0, total - joined.length - waiting);

    const when = formatDrawDate(data.drawDate);
    fill(datePlate, when ? `Grid energizes ${when}` : 'Energize date to come');
    datePlate.hidden = false;
    fill(legend, h('span', { class: 'legend-item' }, lamp('on'), 'Connected: joined the exchange.'));

    fill(band,
      h('span', { class: 'readout' }, lamp('on'),
        h('strong', { class: 'count' }, String(joined.length)), ` of ${plural(total, 'Node')} connected`),
      h('span', { class: 'band-side' },
        h('span', { class: 'readout-small' }, lamp('wait'), `${waiting} not answered yet`),
        declined > 0 && h('span', { class: 'readout-small' }, lamp('off'), `${declined} locked out, tagged out`)));

    if (!joined.length) {
      const signedIn = Boolean(store.get('token'));
      fill(body, h('div', { class: 'empty' },
        h('p', { class: 'empty-title' }, 'No Nodes connected yet.'),
        h('p', { class: 'empty-line' },
          signedIn ? 'Open your switchboard to join the exchange.' : 'Sign in to be the first on the grid.',
          ' ',
          h('a', { class: 'btn btn-primary', href: signedIn ? '#/me' : '#/signin' }, signedIn ? 'Your switchboard' : 'Sign in'))));
      return;
    }
    fill(body, h('ul', { class: 'feeders' },
      joined.map((node, i) => h('li', { class: 'feeder' }, lamp('on', i), h('span', { class: 'feeder-name' }, String(node.name))))));
  }

  // After the draw: the board only has `nodes` once the grid is energized. The band shows how
  // many Nodes are in the draw and a count for each of the four statuses (counted here from
  // `nodes`); the legend has one entry per status with its lamp, and for an admin a note at the
  // line's right end that the names beside the lamps show to admins only.
  function showDrawn(data) {
    const nodes = data.nodes;
    const counts = statusCounts(nodes);
    // The Worker adds each Node's Santa (`santa`) only for a signed-in admin.
    const withSantas = nodes.some((node) => typeof node.santa === 'string');

    fill(datePlate, 'Grid energized');
    datePlate.hidden = false;
    fill(legend,
      counts.map((s) => h('span', { class: 'legend-item' }, lamp(s.lamp), s.label)),
      withSantas && h('span', { class: 'legend-note' }, 'Secret Substation names show to admins only.'));

    fill(band,
      h('span', { class: 'readout' }, h('strong', { class: 'count' }, String(nodes.length)), ` ${nodes.length === 1 ? 'Node' : 'Nodes'} in the draw`),
      h('span', { class: 'band-side' },
        counts.map((s) => h('span', { class: 'readout-small status-count' }, lamp(s.lamp), `${s.label} `, h('strong', {}, String(s.count))))));

    if (!nodes.length) {
      fill(body, h('div', { class: 'empty' }, h('p', { class: 'empty-title' }, 'No Nodes in the draw.')));
      return;
    }
    fill(body, h('ul', { class: 'feeders' },
      nodes.map((node, i) => h('li', { class: 'feeder' },
        lamp(statusLamp(node.status), i),
        h('span', { class: 'feeder-name' }, String(node.name)),
        h('span', { class: 'feeder-status' }, statusLabel(node.status)),
        typeof node.santa === 'string' && h('span', { class: 'feeder-status feeder-santa' }, `From: ${node.santa}`)))));
  }

  function showBoard(data) {
    const giftLimit = typeof data.giftLimit === 'string' ? data.giftLimit : '';
    fill(limitPlate, plateWords(giftLimit, { plural: true }));
    limitPlate.classList.toggle('gift-limit', Boolean(giftLimit));
    limitPlate.hidden = false;
    if (Array.isArray(data.nodes)) showDrawn(data);
    else showSignup(data);
  }

  async function load() {
    fill(band, h('span', { class: 'band-note' }, 'Reading the grid...'));
    try {
      showBoard(await api.get('/api/board'));
    } catch (err) {
      if (!err.handled) loadErrorBand(band, err, load);
    }
  }

  const root = h('div', { class: 'board' },
    presents(),
    h('div', { class: 'board-head' },
      h('h1', { id: 'board-title' }, 'Grid status board'),
      h('span', { class: 'plates' }, limitPlate, datePlate)),
    h('section', { class: 'panel board-panel', 'aria-labelledby': 'board-title' },
      band,
      body,
      legend));
  load();
  return root;
}
