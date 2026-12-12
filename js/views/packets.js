// The two halves of your switchboard after the draw: the packet you send as a Secret
// Substation, and the energy packet coming to you as a Node; and, for an admin, the Nodes they
// cover (took over as Santa). Each part redraws only itself after a change (so text typed in
// another part is kept) and hands the fresh view to onChange, so the screen around it stays
// current. Requests go through the switchboard's runner (runner.js): one busy guard for the
// screen, and it reloads on a stale 409.
import { h, fill, setNote, focusFirst } from '../dom.js?v=1.6';
import { api } from '../api.js?v=1.6';
import { MESSAGES } from '../messages.js?v=1.6';
import { makeRunner } from '../runner.js?v=1.6';
import { cleanPacket, LIMITS, SANTA_STATUSES, plateWords } from '../limits.js?v=1.6';
import { statusLabel, statusLamp } from '../status.js?v=1.6';
import { formatShortDate } from '../dates.js?v=1.6';
import { lamp } from './lamp.js?v=1.6';
import { textField, markErrors, confirmRow, formErrorText } from './fields.js?v=1.6';

const SAVE_HINT = 'Your Node sees the pickup code and notes.';

function rowsOf(pairs) {
  return h('dl', { class: 'summary' }, pairs.filter(Boolean).map(([term, value]) => h('div', { class: 'summary-row' },
    h('dt', {}, term), h('dd', {}, value))));
}

// A Node as its Santa sees them: the name (after `label` when given), the "Updated" mark when
// they changed their entries since, the nameplate data and the point of delivery, and the plate:
// the fixed "$25 max" when no gift limit is set; with one, "Gift limit: <text>", or no plate at
// all when `plate` is false (the Santa half, whose heading already says the gift limit).
function nodeDetails(node, { label = null, headingId = null, giftLimit = '', plate = true } = {}) {
  const facts = Array.isArray(node.facts) ? node.facts : [];
  const locker = node.locker || {};
  const updated = formatShortDate(node.updatedAt);
  return [
    h('div', { class: 'heading-row node-head' },
      h('h3', { class: 'node-name', id: headingId, tabindex: '-1' }, label && h('span', { class: 'node-label' }, label), String(node.name)),
      updated && h('span', { class: 'updated-mark', title: `${label ? 'Your Node' : 'This Node'} changed their entries on ${updated}.` }, lamp('wait'), `Updated ${updated}`)),
    rowsOf([
      ...facts.map((fact, i) => [`Nameplate data ${i + 1}`, String(fact)]),
      ['Point of delivery', String(locker.name ?? '')],
      ['Locker address', String(locker.address ?? '')],
      locker.note ? ['Note', String(locker.note)] : null,
    ]),
    (plate || !giftLimit) && plateLine(giftLimit),
  ];
}

// A Node's plate: the gift limit when set, else the fixed "$25 max".
function plateLine(giftLimit) {
  return h('p', { class: 'plate-line' },
    h('span', { class: `plate${giftLimit ? ' gift-limit' : ''}` }, plateWords(giftLimit)));
}

// The status controls and the pickup code and notes form of a packet the person sends or
// covers, saved with PUT /api/me/sending. `packet()` reads the packet as it is now; `extra` goes
// into every request body (a covered packet's nodeId); `take(next)` keeps the fresh view and
// returns false when this packet is gone from it (the screen redraws then); `suffix` keeps the
// ids unique when several packets are on the screen.
function packetEditor({ packet, extra = {}, take, run, suffix = '' }) {
  const titleId = `status-title${suffix}`;

  // The result note sits beside the "Packet status" heading, so it never pushes the buttons down.
  // The Santa sets Generating, In Transmission or Delivered. Received is the Node's to set: once
  // they confirm, it shows as a fixed state with the reason beside it and no buttons.
  const row = h('div', { class: 'status-row', role: 'group', 'aria-labelledby': titleId });
  const statusNote = h('span', { class: 'note', 'aria-live': 'polite' });
  function paintStatus() {
    const { status } = packet();
    if (status === 'energized') {
      setNote(statusNote, '');
      row.classList.add('status-fixed');
      fill(row,
        h('span', { class: 'readout' }, lamp(statusLamp(status)), h('strong', {}, statusLabel(status))),
        h('span', { class: 'note' }, MESSAGES.received));
      return;
    }
    row.classList.remove('status-fixed');
    fill(row, SANTA_STATUSES.map((key) => {
      const current = status === key;
      const button = h('button', { type: 'button', class: 'btn btn-small status-btn', 'aria-pressed': current ? 'true' : 'false' },
        lamp(current ? statusLamp(key) : 'off'), statusLabel(key));
      button.addEventListener('click', () => choose(key, button));
      return button;
    }));
  }
  async function choose(key, button) {
    if (packet().status === key) {
      setNote(statusNote, `Already ${statusLabel(key)}.`);
      return;
    }
    // A stale 409 (received: the Node confirmed since this screen loaded) reloads the switchboard.
    const res = await run(button, () => api.put('/api/me/sending', { status: key, ...extra }), { label: 'Saving...', note: statusNote });
    if (res.skipped) return; // skipped: another request from this screen is running, and busy left this button alone
    if (res.stale) return; // the switchboard is reloading
    if (res.ok && !take(res.value)) return;
    paintStatus(); // busy put back the button's text only, so the lamps are drawn again either way
    if (res.ok) {
      setNote(statusNote, 'Saved.', 'ok');
      focusFirst(row, '[aria-pressed="true"]');
    }
  }
  paintStatus();

  const code = textField({ id: `p-pickupCode${suffix}`, label: 'Pickup code', max: LIMITS.pickupCodeMax, value: packet().pickupCode });
  const notes = textField({
    id: `p-notes${suffix}`, label: 'Notes for your Node', max: LIMITS.packetNotesMax, value: packet().notes, tag: 'textarea', attrs: { rows: 3 },
  });
  const fields = { pickupCode: code, notes };
  const note = h('span', { class: 'note', 'aria-live': 'polite' }, SAVE_HINT);
  const save = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save');
  const hint = () => { if (!note.classList.contains('error')) setNote(note, SAVE_HINT); };
  code.control.addEventListener('input', hint);
  notes.control.addEventListener('input', hint);

  async function submit(event) {
    event.preventDefault();
    const clean = cleanPacket({ pickupCode: code.control.value, notes: notes.control.value });
    if (!clean.ok) {
      markErrors(fields, clean.errors);
      setNote(note, 'Fix the marked fields to save.', 'error');
      return;
    }
    markErrors(fields, {});
    const res = await run(save, () => api.put('/api/me/sending', { ...clean.value, ...extra }), {
      label: 'Saving...',
      note,
      onError: (err) => setNote(note, formErrorText(fields, err), 'error'),
    });
    if (res.skipped) {
      setNote(note, SAVE_HINT); // skipped: another request from this screen was running
      return;
    }
    if (!res.ok || !take(res.value)) return;
    paintStatus(); // the Node may have confirmed meanwhile
    code.control.value = packet().pickupCode;
    notes.control.value = packet().notes;
    code.counter();
    notes.counter();
    setNote(note, `Saved. ${SAVE_HINT}`, 'ok');
  }

  return [
    h('div', { class: 'sub-head' }, h('h4', { class: 'sub-title', id: titleId }, 'Packet status'), statusNote),
    row,
    h('h4', { class: 'sub-title' }, 'For your Node'),
    h('form', { class: 'packet-form', onsubmit: submit, novalidate: true },
      h('div', { class: 'fieldset' }, code.el, notes.el),
      h('div', { class: 'action-row' }, save, note)),
  ];
}

// ---------- The Santa half ----------

export function renderSending(me, { onChange = () => {}, run = makeRunner() } = {}) {
  let sending = me.sending;
  let giftLimit = me.giftLimit || '';
  const root = h('section', { class: 'half half-sending', 'aria-labelledby': 'sending-title' });

  // Keeps the latest view; false when this half is gone from it (the screen redraws then) or an
  // admin took the packet over meanwhile (this half redraws to say so). A gift limit changed
  // meanwhile updates the heading's note and the plate in place, so typed text stays.
  function take(next) {
    onChange(next);
    if (!next || !next.sending) return false;
    const takenOver = Boolean(next.sending.takenOver) && !sending.takenOver;
    const limitChanged = (next.giftLimit || '') !== giftLimit;
    sending = next.sending;
    giftLimit = next.giftLimit || '';
    if (takenOver) draw();
    else if (limitChanged) paintLimit();
    return !takenOver;
  }

  // Before Reveal. After Wire in, Take out or Hand back re-pointed the packet, the line says the
  // Node changed (Claude's call: in place of "Your Node is ready.").
  function covered() {
    const note = h('span', { class: 'note', 'aria-live': 'polite' });
    const reveal = h('button', { type: 'button', class: 'btn btn-primary' }, 'Reveal your Node');
    reveal.addEventListener('click', async () => {
      const res = await run(reveal, () => api.post('/api/me/reveal'), { label: 'Revealing...', note });
      if (!res.ok || !take(res.value)) return;
      draw();
      focusFirst(root, '.node-name');
    });
    const changed = formatShortDate(sending.changedAt);
    return [
      h('p', { class: 'lede' }, changed ? `Your Node changed on ${changed}. Reveal your new Node.` : 'Your Node is ready.'),
      h('div', { class: 'action-row' }, reveal, note),
    ];
  }

  function revealed() {
    return [
      nodeDetails(sending.node, { label: 'Your Node: ', giftLimit, plate: false }),
      packetEditor({ packet: () => sending, take, run }),
    ];
  }

  // The heading, with the gift limit an admin set beside it (nothing when none is set).
  const head = h('div', { class: 'heading-row' });
  function drawHead() {
    fill(head,
      h('h2', { class: 'half-title', id: 'sending-title' }, 'You are a Secret Substation'),
      giftLimit && h('span', { class: 'note gift-limit' }, plateWords(giftLimit)));
  }

  // After the gift limit changed: the heading's note, and the revealed Node's "$25 max" plate,
  // shown only while no limit is set (the heading says the limit).
  function paintLimit() {
    drawHead();
    const old = root.querySelector('.plate-line');
    if (old) old.remove();
    const summary = root.querySelector('.summary');
    if (!giftLimit && summary) summary.after(plateLine(''));
  }

  function draw() {
    let content;
    if (sending.takenOver) content = h('p', { class: 'lede' }, MESSAGES.taken_over);
    else content = sending.revealed && sending.node ? revealed() : covered();
    drawHead();
    fill(root, head, content);
  }

  draw();
  return root;
}

// ---------- Nodes you cover ----------

// The Nodes an admin took over as Santa (`me.covering`), one block each, already revealed, with
// the same status, pickup code and notes controls as the Santa half; each saves with its Node's
// id. Every id in a block ends in that id, so they stay unique beside the Santa half. `note`
// (when a Node was handed back meanwhile) shows under the heading, also when no Node is left.
export function renderCovering(me, { onChange = () => {}, run = makeRunner(), note = '' } = {}) {
  const items = Array.isArray(me.covering) ? me.covering : [];

  function block(first) {
    const nodeId = first.nodeId;
    let item = first;
    let giftLimit = me.giftLimit || '';
    const headingId = `cover-node-${nodeId}`;
    const details = nodeDetails(item.node, { headingId, giftLimit });
    // The plate is the last item and always shown here; a changed gift limit swaps it in place.
    let plate = details[details.length - 1];
    // A fresh view without this Node: onChange has redrawn the screen with the note. A gift limit
    // changed meanwhile repaints the plate alone, so typed text stays (as the Santa half does).
    const take = (next) => {
      onChange(next);
      const fresh = next && Array.isArray(next.covering) ? next.covering.find((c) => c.nodeId === nodeId) : null;
      if (!fresh) return false;
      item = fresh;
      if ((next.giftLimit || '') !== giftLimit) {
        giftLimit = next.giftLimit || '';
        const repainted = plateLine(giftLimit);
        plate.replaceWith(repainted);
        plate = repainted;
      }
      return true;
    };
    return h('section', { class: 'cover-block', 'aria-labelledby': headingId },
      details,
      packetEditor({ packet: () => item, extra: { nodeId }, take, run, suffix: `-${nodeId}` }));
  }

  return h('section', { class: 'half covering', 'aria-labelledby': 'covering-title' },
    // The note sits beside the heading, so it never pushes the blocks down.
    h('div', { class: 'heading-row' },
      h('h2', { class: 'half-title', id: 'covering-title' }, 'Nodes you cover'),
      note && h('span', { class: 'note caution cover-note', role: 'status' }, note)),
    items.length > 0 && h('p', { class: 'lede' }, 'You took over as Secret Substation for these Nodes. They are never told.'),
    items.map(block));
}

// ---------- The Node half ----------

// The Node can confirm once the packet has shipped (In Transmission or Delivered).
const CAN_CONFIRM = ['transmission', 'delivered'];

// The line after a loop change gave the Node a new Santa, with its OK and the note for a refused
// OK, as three siblings to sit in a row (the Switchboard's heading row and the Chat tab's Node box).
// Only the date: the Node is never told who the new Santa is. `onOk(view)` gets the view the Worker
// returns once OK went through. Null while there is nothing to show.
export function changedLine(changedAt, { run, onOk }) {
  const changed = formatShortDate(changedAt);
  if (!changed) return null;
  const note = h('span', { class: 'note', 'aria-live': 'polite' });
  const ok = h('button', { type: 'button', class: 'btn btn-small' }, 'OK');
  ok.addEventListener('click', async () => {
    const res = await run(ok, () => api.post('/api/me/santa-changed/ok'), { label: 'Saving...', note });
    if (res.ok) onOk(res.value);
  });
  return [h('span', { class: 'note caution' }, `Your Secret Substation changed on ${changed}. Your chat starts fresh.`), ok, note];
}

export function renderReceiving(me, { onChange = () => {}, run = makeRunner() } = {}) {
  let receiving = me.receiving;
  let confirming = false;
  const statusNote = h('span', { class: 'note', 'aria-live': 'polite' });
  const content = h('div', { class: 'half-content' });
  // The heading row: after Wire in, Take out or Switch changed the Santa, the line and its OK
  // sit beside the heading (never on their own line), with the date only: the Node is never told
  // who the new Santa is. OK clears the line for this Node alone.
  const head = h('div', { class: 'heading-row' });
  function drawHead() {
    fill(head,
      h('h2', { class: 'half-title', id: 'receiving-title' }, 'Your energy packet'),
      changedLine(receiving.santaChangedAt, {
        run,
        onOk: (value) => {
          onChange(value);
          if (!value || !value.receiving) return;
          receiving = value.receiving;
          drawHead();
          draw();
        },
      }));
  }
  const root = h('section', { class: 'half half-receiving', 'aria-labelledby': 'receiving-title' }, head, content);

  function confirmReceived() {
    if (!confirming) {
      const button = h('button', { type: 'button', class: 'btn btn-primary', onclick: () => {
        confirming = true;
        setNote(statusNote, '');
        draw();
        focusFirst(content, '.confirm .btn:not(.btn-primary)');
      } }, 'I received it');
      return h('div', { class: 'action-row' }, button);
    }
    const note = h('span', { class: 'note row-note', 'aria-live': 'polite' });
    const yes = h('button', { type: 'button', class: 'btn btn-primary' }, 'Yes, I received it');
    const cancel = h('button', { type: 'button', class: 'btn', onclick: () => {
      confirming = false;
      draw();
      focusFirst(content, '.pickup-row .btn');
    } }, 'Cancel');
    yes.addEventListener('click', async () => {
      const res = await run(yes, () => api.post('/api/me/picked-up'), { label: 'Saving...', note });
      if (!res.ok) return;
      onChange(res.value);
      if (!res.value || !res.value.receiving) return;
      receiving = res.value.receiving;
      confirming = false;
      draw();
      setNote(statusNote, 'Thanks. Your Secret Substation can see you received it.', 'ok');
    });
    return confirmRow({ question: 'Got your energy packet? It moves to Received.', yes, cancel, note, className: 'pickup-confirm' });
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

  drawHead();
  draw();
  return root;
}
