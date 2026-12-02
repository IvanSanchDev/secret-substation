// The two halves of your switchboard after the draw: the packet you send as a Secret
// Substation, and the energy packet coming to you as a Node. Each half redraws only itself
// after a change (so text typed in the other half is kept) and hands the fresh view to
// onChange, so the screen around it stays current.
import { h, fill, screenBusy, setNote } from '../dom.js';
import { api } from '../api.js';
import { messageFor, MESSAGES } from '../messages.js';
import { cleanPacket, LIMITS, SANTA_STATUSES } from '../limits.js';
import { statusLabel, statusLamp } from '../status.js';
import { lamp } from './lamp.js';

const SAVE_HINT = 'Your Node sees the pickup code and notes.';

// Errors that mean the screen is out of date (the draw was undone or the season closed while
// the page was open): the switchboard reloads instead of keeping a stale screen with an error.
const STALE = ['not_drawn'];

// "2026-12-02T15:45:00.000Z" -> "Dec 2" (the local calendar date), or null.
export function formatShortDate(iso) {
  if (typeof iso !== 'string' || !iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// Runs one request from a button through the screen's busy guard. Returns { next } with the
// new view, { failed } when the request failed (shown in `note`, or with `stale` set when the
// error is one of `stale` and onStale reloads the screen instead), or null when it was skipped
// because another request from the screen was running.
async function send({ busy, onStale }, button, note, request, label, stale = STALE) {
  let next;
  try {
    next = await busy(button, () => {
      setNote(note, '');
      return request();
    }, label);
  } catch (err) {
    if (err.handled) return { failed: err };
    if (onStale && stale.includes(err.code)) {
      onStale();
      return { failed: err, stale: true };
    }
    setNote(note, messageFor(err), 'error');
    return { failed: err };
  }
  return next ? { next } : null;
}

function rowsOf(pairs) {
  return h('dl', { class: 'summary' }, pairs.filter(Boolean).map(([term, value]) => h('div', { class: 'summary-row' },
    h('dt', {}, term), h('dd', {}, value))));
}

// A labelled text field with a counter near the limit and an error beside the label.
function textField(key, label, max, value, tag) {
  const control = h(tag, {
    id: `p-${key}`,
    maxlength: max + 20, // a little slack so the counter can warn instead of silently cutting text
    autocomplete: 'off',
    'aria-describedby': `pn-${key}`,
    ...(tag === 'input' ? { type: 'text' } : { rows: 3 }),
  });
  control.value = value || '';
  const count = h('span', { class: 'count-note' });
  const error = h('span', { class: 'error-note' });
  const side = h('span', { id: `pn-${key}`, class: 'field-note' }, count, error);
  const counter = () => {
    const len = control.value.trim().length;
    fill(count, len >= max * 0.8 ? `${len}/${max}` : '');
    count.className = `count-note${len > max ? ' over' : ''}`;
  };
  const setError = (message) => {
    if (message) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
    fill(error, message ? String(message) : '');
  };
  control.addEventListener('input', () => {
    if (control.getAttribute('aria-invalid')) setError('');
    counter();
  });
  counter();
  const el = h('div', { class: 'field' }, h('div', { class: 'field-head' }, h('label', { for: `p-${key}` }, label), side), control);
  return { el, control, setError, counter };
}

// ---------- The Santa half ----------

export function renderSending(me, { onChange = () => {}, busy = screenBusy(), onStale = null } = {}) {
  const ctx = { busy, onStale };
  let sending = me.sending;
  let paintStatus = () => {}; // redraws the status controls once they are on the screen
  const root = h('section', { class: 'half half-sending', 'aria-labelledby': 'sending-title' });

  // Keeps the latest view; false when this half is gone from it (the screen redraws then).
  function take(next) {
    onChange(next);
    if (!next || !next.sending) return false;
    sending = next.sending;
    return true;
  }

  function covered() {
    const note = h('span', { class: 'note', 'aria-live': 'polite' });
    const reveal = h('button', { type: 'button', class: 'btn btn-primary' }, 'Reveal your Node');
    reveal.addEventListener('click', async () => {
      const res = await send(ctx, reveal, note, () => api.post('/api/me/reveal'), 'Revealing...');
      if (!res || res.failed || !take(res.next)) return;
      draw();
      root.querySelector('.node-name')?.focus();
    });
    return [
      h('p', { class: 'lede' }, 'Your Node is ready.'),
      h('div', { class: 'action-row' }, reveal, note),
    ];
  }

  // The result note sits beside the "Packet status" heading, so it never pushes the buttons down.
  // The Santa sets Generating, In Transmission or Delivered. Received is the Node's to set: once
  // they confirm, it shows as a fixed state with the reason beside it and no buttons.
  function statusControls() {
    const row = h('div', { class: 'status-row', role: 'group', 'aria-labelledby': 'status-title' });
    const note = h('span', { class: 'note', 'aria-live': 'polite' });
    function paint() {
      if (sending.status === 'energized') {
        setNote(note, '');
        row.classList.add('status-fixed');
        fill(row,
          h('span', { class: 'readout' }, lamp(statusLamp(sending.status)), h('strong', {}, statusLabel(sending.status))),
          h('span', { class: 'note' }, MESSAGES.received));
        return;
      }
      row.classList.remove('status-fixed');
      const buttons = SANTA_STATUSES.map((key) => {
        const current = sending.status === key;
        const button = h('button', { type: 'button', class: 'btn btn-small status-btn', 'aria-pressed': current ? 'true' : 'false' },
          lamp(current ? statusLamp(key) : 'off'), statusLabel(key));
        button.addEventListener('click', () => choose(key, button));
        return button;
      });
      fill(row, buttons);
    }
    async function choose(key, button) {
      if (sending.status === key) {
        setNote(note, `Already ${statusLabel(key)}.`);
        return;
      }
      // received: the Node confirmed since this screen loaded, so it reloads to show Received.
      const res = await send(ctx, button, note, () => api.put('/api/me/sending', { status: key }), 'Saving...',
        [...STALE, 'received']);
      if (!res) return; // skipped: another request from this screen is running, and busy left this button alone
      if (res.stale) return; // the switchboard is reloading
      if (res.next && !take(res.next)) return;
      paint(); // busy put back the button's text only, so the lamps are drawn again either way
      if (res.next) {
        setNote(note, 'Saved.', 'ok');
        row.querySelector('[aria-pressed="true"]')?.focus();
      }
    }
    paintStatus = paint;
    paint();
    return [h('div', { class: 'sub-head' }, h('h4', { class: 'sub-title', id: 'status-title' }, 'Packet status'), note), row];
  }

  function packetForm() {
    const code = textField('pickupCode', 'Pickup code', LIMITS.pickupCodeMax, sending.pickupCode, 'input');
    const notes = textField('notes', 'Notes for your Node', LIMITS.packetNotesMax, sending.notes, 'textarea');
    const fields = { pickupCode: code, notes };
    const note = h('span', { class: 'note', 'aria-live': 'polite' }, SAVE_HINT);
    const save = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save');
    const hint = () => { if (!note.classList.contains('error')) setNote(note, SAVE_HINT); };
    code.control.addEventListener('input', hint);
    notes.control.addEventListener('input', hint);

    // Marks each field's problem; a problem with no field here comes back to show beside Save.
    function showErrors(errors) {
      let first = null;
      for (const [key, field] of Object.entries(fields)) {
        field.setError(errors[key]);
        if (errors[key] && !first) first = field.control;
      }
      first?.focus();
      const other = Object.keys(errors).find((key) => !fields[key] && errors[key]);
      return other ? String(errors[other]) : null;
    }

    async function submit(event) {
      event.preventDefault();
      const clean = cleanPacket({ pickupCode: code.control.value, notes: notes.control.value });
      if (!clean.ok) {
        showErrors(clean.errors);
        setNote(note, 'Fix the marked fields to save.', 'error');
        return;
      }
      showErrors({});
      const res = await send(ctx, save, note, () => api.put('/api/me/sending', clean.value), 'Saving...');
      if (!res) {
        setNote(note, SAVE_HINT); // skipped: another request from this screen was running
        return;
      }
      if (res.failed) {
        const err = res.failed;
        if (!err.handled && err.code === 'invalid' && err.data && err.data.errors) {
          setNote(note, showErrors(err.data.errors) || 'Fix the marked fields to save.', 'error');
        }
        return;
      }
      if (!take(res.next)) return;
      paintStatus(); // the Node may have confirmed meanwhile
      code.control.value = sending.pickupCode;
      notes.control.value = sending.notes;
      code.counter();
      notes.counter();
      setNote(note, `Saved. ${SAVE_HINT}`, 'ok');
    }

    return h('form', { class: 'packet-form', onsubmit: submit, novalidate: true },
      h('div', { class: 'fieldset' }, code.el, notes.el),
      h('div', { class: 'action-row' }, save, note));
  }

  function revealed() {
    const node = sending.node;
    const facts = Array.isArray(node.facts) ? node.facts : [];
    const locker = node.locker || {};
    const updated = formatShortDate(node.updatedAt);
    return [
      h('div', { class: 'heading-row node-head' },
        h('h3', { class: 'node-name', tabindex: '-1' }, h('span', { class: 'node-label' }, 'Your Node: '), String(node.name)),
        updated && h('span', { class: 'updated-mark', title: `Your Node changed their entries on ${updated}.` }, lamp('wait'), `Updated ${updated}`)),
      rowsOf([
        ...facts.map((fact, i) => [`Nameplate data ${i + 1}`, String(fact)]),
        ['Point of delivery', String(locker.name ?? '')],
        ['Locker address', String(locker.address ?? '')],
        locker.note ? ['Note', String(locker.note)] : null,
      ]),
      h('p', { class: 'plate-line' }, h('span', { class: 'plate' }, 'Energy packet rated $25 max')),
      statusControls(),
      h('h4', { class: 'sub-title' }, 'For your Node'),
      packetForm(),
    ];
  }

  function draw() {
    fill(root,
      h('h2', { class: 'half-title', id: 'sending-title' }, 'You are a Secret Substation'),
      sending.revealed && sending.node ? revealed() : covered());
  }

  draw();
  return root;
}

// ---------- The Node half ----------

// The Node can confirm once the packet has shipped (In Transmission or Delivered).
const CAN_CONFIRM = ['transmission', 'delivered'];

export function renderReceiving(me, { onChange = () => {}, busy = screenBusy(), onStale = null } = {}) {
  const ctx = { busy, onStale };
  let receiving = me.receiving;
  let confirming = false;
  const statusNote = h('span', { class: 'note', 'aria-live': 'polite' });
  const content = h('div', { class: 'half-content' });
  const root = h('section', { class: 'half half-receiving', 'aria-labelledby': 'receiving-title' },
    h('h2', { class: 'half-title', id: 'receiving-title' }, 'Your energy packet'),
    content);

  function confirmReceived() {
    if (!confirming) {
      const button = h('button', { type: 'button', class: 'btn btn-primary', onclick: () => {
        confirming = true;
        setNote(statusNote, '');
        draw();
        content.querySelector('.confirm .btn:not(.btn-primary)')?.focus();
      } }, 'I received it');
      return h('div', { class: 'action-row' }, button);
    }
    const note = h('span', { class: 'note row-note', 'aria-live': 'polite' });
    const yes = h('button', { type: 'button', class: 'btn btn-primary' }, 'Yes, I received it');
    const cancel = h('button', { type: 'button', class: 'btn', onclick: () => {
      confirming = false;
      draw();
      content.querySelector('.pickup-row .btn')?.focus();
    } }, 'Cancel');
    yes.addEventListener('click', async () => {
      const res = await send(ctx, yes, note, () => api.post('/api/me/picked-up'), 'Saving...');
      if (!res || res.failed) return;
      onChange(res.next);
      if (!res.next || !res.next.receiving) return;
      receiving = res.next.receiving;
      confirming = false;
      draw();
      setNote(statusNote, 'Thanks. Your Secret Substation can see you received it.', 'ok');
    });
    return h('div', { class: 'confirm pickup-confirm' },
      h('span', { class: 'confirm-text', role: 'alert' }, 'Got your energy packet? It moves to Received.'),
      h('span', { class: 'confirm-buttons' }, yes, cancel),
      note);
  }

  function draw() {
    const { status, pickupCode, notes } = receiving;
    fill(content,
      h('div', { class: 'packet-status' },
        h('span', { class: 'readout' }, lamp(statusLamp(status)), h('strong', {}, statusLabel(status))),
        statusNote),
      rowsOf([
        ['Pickup code', pickupCode
          ? h('span', { class: 'pickup-code' }, String(pickupCode))
          : h('span', { class: 'muted' }, 'No pickup code yet.')],
        notes ? ['Notes from your Secret Substation', String(notes)] : null,
      ]),
      CAN_CONFIRM.includes(status) && h('div', { class: 'pickup-row' }, confirmReceived()));
  }

  draw();
  return root;
}
