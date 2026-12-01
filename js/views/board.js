// The Grid status board (home page). Before the draw: who joined, and the counts.
// Never shows Santas, lockers, nameplate data or codes (the Worker never sends them).
import { h, fill } from '../dom.js';
import { api, errorText } from '../api.js';
import * as store from '../store.js';
import { lamp } from './lamp.js';

// "2026-12-10" -> "Thu, Dec 10" (read as a calendar date, never shifted by time zone).
export function formatDrawDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function renderBoard() {
  const datePlate = h('span', { class: 'plate', hidden: true });
  const band = h('div', { class: 'band board-band', 'aria-live': 'polite' }, h('span', { class: 'band-note' }, 'Reading the grid...'));
  const body = h('div', { class: 'board-body' });

  function showError(err) {
    const retry = h('button', { type: 'button', class: 'btn btn-band', onclick: load }, 'Try again');
    fill(band, h('span', { class: 'readout' }, lamp('red'), errorText(err)), h('span', { class: 'band-side' }, retry));
  }

  function showBoard(data) {
    const joined = Array.isArray(data.joined) ? data.joined : [];
    const total = Number(data.total) || 0;
    const waiting = Number(data.notAnsweredCount) || 0;
    const declined = Math.max(0, total - joined.length - waiting);

    const when = formatDrawDate(data.drawDate);
    fill(datePlate, when ? `Grid energizes ${when}` : 'Energize date to come');
    datePlate.hidden = false;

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

  async function load() {
    fill(band, h('span', { class: 'band-note' }, 'Reading the grid...'));
    try {
      showBoard(await api.get('/api/board'));
    } catch (err) {
      if (!err.handled) showError(err);
    }
  }

  const root = h('div', { class: 'board' },
    h('div', { class: 'board-head' },
      h('h1', { id: 'board-title' }, 'Grid status board'),
      h('span', { class: 'plates' }, h('span', { class: 'plate' }, 'Energy packets rated $25 max'), datePlate)),
    h('section', { class: 'panel board-panel', 'aria-labelledby': 'board-title' },
      band,
      body,
      h('p', { class: 'board-legend' }, lamp('on'),
        'Connected: joined the exchange. Secret Substations never show on the board.')));
  load();
  return root;
}
