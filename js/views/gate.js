// The grid code gate: asked once per browser before anything else shows.
import { h, setNote } from '../dom.js';
import { api } from '../api.js';
import { messageFor } from '../messages.js';
import { makeRunner } from '../runner.js';
import { cleanGridCode, LIMITS } from '../limits.js';
import * as store from '../store.js';
import { lamp } from './lamp.js';

export function renderGate({ note, onConnected }) {
  const input = h('input', {
    id: 'grid-code',
    name: 'gridCode',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    maxlength: LIMITS.gridCodeMax,
    'aria-describedby': 'gate-status',
  });
  const button = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Connect');
  const status = h('span', { id: 'gate-status', class: 'note', 'aria-live': 'polite' });

  const run = makeRunner();
  const show = (text, tone) => setNote(status, text, tone);
  if (note) show(note, 'caution');

  async function connect(event) {
    event.preventDefault();
    if (button.disabled) return;
    const code = cleanGridCode(input.value);
    if (!code.ok) {
      show(code.error, 'error');
      input.focus();
      return;
    }
    const res = await run(button, () => api.get('/api/board', { gridCode: code.value }), {
      label: 'Connecting...',
      note: status,
      onError: (err) => {
        show(messageFor(err), 'error');
        input.select();
      },
    });
    if (!res || res.error) return; // skipped (a request from this screen was running), or shown beside Connect
    store.set('gridCode', code.value);
    onConnected();
  }

  const root = h('section', { class: 'panel gate', 'aria-labelledby': 'gate-title' },
    h('div', { class: 'band' }, lamp('wait'), 'This device is not on the grid yet'),
    h('div', { class: 'panel-body' },
      h('h1', { id: 'gate-title' }, 'Enter the grid code'),
      h('p', { class: 'lede' }, 'It came with the invite link. Each phone or computer asks for it once.'),
      h('form', { class: 'gate-form', onsubmit: connect, novalidate: true },
        h('label', { for: 'grid-code' }, 'Grid code'),
        input,
        h('div', { class: 'action-row' }, button, status))));
  queueMicrotask(() => input.focus());
  return root;
}
