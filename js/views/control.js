// The admin page's Control Center: every person's answer and entries in one table, with each
// Node's Secret Substation (who sends to them) and their packet's status and pickup code. The
// draw columns always show; before the draw (and for people outside it) their cells are empty,
// which the CSS shows as a dash. Above the table, "Show" filters by status, and a "Sort by
// status" toggle beside it sorts by status, as the Status header does on a computer (on phones
// the card layout hides the header, so the toggle is the way there).
// After the draw the last column, Actions, changes the loop: Wire in, Take out, Take over, Switch
// and Hand back, each through a confirm in a window in the middle of the screen (Switch, on a
// Node's row, first asks there for the Node's new Substation, then confirms), with the result
// noted beside the row (a Switch's result shows as the "Switched" badges instead).
import { h, fill, setNote, focusFirst } from '../dom.js?v=2.0';
import { api } from '../api.js?v=2.0';
import { messageFor } from '../messages.js?v=2.0';
import { statusLabel, statusLamp } from '../status.js?v=2.0';
import { formatNumericDate } from '../dates.js?v=2.0';
import { SPONSOR_LOCKED } from '../limits.js?v=2.0';
import { SHOW_OPTIONS, controlRows, isWaiting } from '../control.js?v=2.0';
import { lamp } from './lamp.js?v=2.0';
import { byName } from '../names.js?v=2.0';
import { actionIcon } from '../icons.js?v=2.0';

// The row notes key for a note about the whole table (a person id is never this string).
const TABLE_NOTE = 'table';

// The five loop changes, keyed by their Worker route: the button, the confirm (Claude's call on
// the words; with `points`, what will happen as a list under the question), the busy label and the
// row note after a 200 (none for a Switch: v1.7 shows the "Switched" badge on the changed rows
// instead).
const ACTIONS = {
  'wire-in': {
    button: 'Wire in',
    question: (name) => `Wire ${name} into the loop? A random Santa who has not shipped gives to them, and they give to that Santa's Node. That Node's chat is cleared and they see that their Secret Substation changed.`,
    yes: 'Yes, wire in',
    busy: 'Wiring in...',
    done: 'Wired in.',
  },
  'take-out': {
    button: 'Take out',
    // Taking X out turns "W to X, X to Y" into "W to Y", so it is Y (X's Node) whose chat is
    // cleared and who sees the change; `node` is that row, null when a cover hides it. v2.0: when
    // the Project Sponsor claimed or bought X's gift (`sponsor` on X's row), the request goes with
    // X, so the last point says to cancel or return the order.
    question: (name) => `Take ${name} out of the loop?`,
    points: (name, node, sponsor) => {
      const theirNode = node ? node.name : 'Their Node';
      return [
        'Their Santa gives to their Node instead.',
        'Their answer becomes No.',
        `${theirNode}'s chat is cleared.`,
        `${theirNode} sees that their Secret Substation changed.`,
        SPONSOR_LOCKED.includes(sponsor)
          && `The Project Sponsor has claimed or already bought ${name}'s gift. Cancel or return the Amazon order.`,
      ].filter(Boolean);
    },
    yes: 'Yes, take out',
    busy: 'Taking out...',
    done: 'Taken out. Their answer is now No.',
  },
  'take-over': {
    button: 'Take over',
    question: (name) => `Take over as Secret Substation for ${name}? Their Santa stops seeing them.`,
    yes: 'Yes, take over',
    busy: 'Taking over...',
    done: 'You now cover this Node. It is on your switchboard.',
  },
  // The Switch asks for the Node's new Substation first (a select), then shows the Worker's
  // preview as a table of the three changes (Node, Old Substation, New Substation) above `question`.
  switch: {
    button: 'Switch',
    question: () => "Their Substations' reveals are cleared, and these Nodes get a fresh chat and see that their Secret Substation changed.",
    yes: 'Yes, switch',
    busy: 'Switching...',
  },
  'hand-back': {
    button: 'Hand back',
    question: (name) => `Hand ${name} back to their Secret Substation? They reveal the Node again, and your pickup code and notes stay with the packet.`,
    yes: 'Yes, hand back',
    busy: 'Handing back...',
    done: 'Handed back.',
  },
};

// A Switch refused as `shipped` says so in words that fit a switch (the shared `shipped` words
// are for Take out: "Keep them in.").
const SWITCH_SHIPPED = 'One of these Santas already shipped, so this switch cannot be made.';
// A Switch refused as `covered` can name the Santa's own packet or the picked Substation's, so
// the words fit both. The Worker flags `covered` stale, but for a Switch it is a plain refusal
// shown in the window (no reload), so the admin can hand it back or pick another Substation.
const SWITCH_COVERED = 'An admin covers one of the packets this switch would move. Hand it back first, or pick another Substation.';
// What describes the window while a Switch refusal explains itself: the explanation block (heading,
// table and lines). The window's note stays empty then, so it is not named.
const REFUSAL_DESCRIBED = 'cc-switch-refused';
const switchWords = (err) => {
  if (err.code === 'shipped') return SWITCH_SHIPPED;
  return err.code === 'covered' ? SWITCH_COVERED : messageFor(err);
};

const answerCell = (p) => (p.answer === 'yes'
  ? h('span', { class: 'ans ans-yes' }, lamp('on'), 'Yes')
  : p.answer === 'no'
    ? h('span', { class: 'ans ans-no' }, lamp('off'), 'No')
    : h('span', { class: 'ans ans-none' }, lamp('wait'), 'Pending'));

// A text cell; an empty value gets the dash.
const cell = (label, value) => h('td', { 'data-label': label, class: value ? '' : 'cell-empty' }, value ? String(value) : '');

// A Node's packet status; after the draw, a Yes person outside the loop is waiting to be wired in.
const statusCell = (p, c) => {
  if (p.receiving) {
    return h('td', { 'data-label': 'Status' },
      h('span', { class: 'ans' }, lamp(statusLamp(p.receiving.status)), statusLabel(p.receiving.status)));
  }
  if (isWaiting(p, c.data.phase)) {
    return h('td', { 'data-label': 'Status' }, h('span', { class: 'ans' }, lamp('wait'), 'Waiting to be wired in'));
  }
  return h('td', { 'data-label': 'Status', class: 'cell-empty' });
};

// A quiet badge in the Secret Substation column (v1.7). With `words`, its quick tooltip (.tip in
// app.css, opening below the badge) shows them; it takes the keyboard focus (so the tooltip shows
// on focus too), and hidden text inside it (.sr-only) gives screen readers the same words (an
// aria-label on a plain span is read unreliably). Without words it is a plain badge.
const badge = (label, words) => (words
  ? h('span', { class: 'badge badge-quiet tip', tabindex: '0', 'data-tip': words },
    label, h('span', { class: 'sr-only' }, `, ${words}`))
  : h('span', { class: 'badge badge-quiet' }, label));

// A Node whose Santa the last Switch replaced: a "Switched" badge naming the previous Substation,
// by the roster's name now. Deleting a person clears every prevSantaId naming them in the Worker,
// so an id naming nobody shows no badge.
const switchedBadge = (p, c) => {
  const name = p.prevSantaId == null ? '' : c.nameAt(p.prevSantaId);
  return name ? badge('Switched', `Previous Substation: ${name}`) : null;
};

// A Node an admin took over: a "Covering" badge naming the Substation the admin stands in for (the
// packet's own Santa, coveredSantaId). It shows whenever the packet is covered; with no name for
// that Santa it carries no tooltip.
const coveringBadge = (p, c) => {
  if (!p.covered) return null;
  const name = p.coveredSantaId == null ? '' : c.nameAt(p.coveredSantaId);
  return badge('Covering', name ? `Covering for: ${name}` : '');
};

// The acting Santa; a Node an admin took over shows that admin with a small "Covering" badge on
// its own line under the name, so the badge never wraps. A switched Node's "Switched" badge
// comes next, on its own line too; both may show.
const santaCell = (p, c) => {
  const name = c.santaName(p);
  if (!name) return cell('Secret Substation', '');
  // One wrapper, so the phone card layout keeps the name and badges together in the value column.
  return h('td', { 'data-label': 'Secret Substation' },
    h('span', { class: 'santa-stack' }, h('span', {}, name), coveringBadge(p, c), switchedBadge(p, c)));
};

// The one list of columns: the header row and every body row come from it, in this order, each cell
// carrying its label as `data-label` (the CSS widths and the phone cards key on it). `ctx` is
// { data, santaName(p), nameAt(id), actionsCell(p) } from the table being drawn.
export const CC_COLUMNS = [
  { key: 'node', label: 'Node', cell: (p) => h('td', { 'data-label': 'Node', class: 'cell-name' }, String(p.name)) },
  { key: 'answer', label: 'Answer', cell: (p) => h('td', { 'data-label': 'Answer' }, answerCell(p)) },
  { key: 'santa', label: 'Secret Substation', cell: santaCell },
  { key: 'status', label: 'Status', cell: statusCell },
  { key: 'pickup', label: 'Pickup code', cell: (p) => cell('Pickup code', p.receiving && p.receiving.pickupCode) },
  { key: 'fact1', label: 'Nameplate data 1', cell: (p) => cell('Nameplate data 1', p.answer === 'yes' && p.facts[0]) },
  { key: 'fact2', label: 'Nameplate data 2', cell: (p) => cell('Nameplate data 2', p.answer === 'yes' && p.facts[1]) },
  { key: 'fact3', label: 'Nameplate data 3', cell: (p) => cell('Nameplate data 3', p.answer === 'yes' && p.facts[2]) },
  { key: 'delivery', label: 'Point of delivery', cell: (p) => cell('Point of delivery', p.answer === 'yes' && p.locker.name) },
  { key: 'address', label: 'Address', cell: (p) => cell('Address', p.answer === 'yes' && p.locker.address) },
  { key: 'note', label: 'Note', cell: (p) => cell('Note', p.answer === 'yes' && p.locker.note) },
  { key: 'updated', label: 'Updated', cell: (p) => cell('Updated', p.answer ? formatNumericDate(p.updatedAt) : '') },
  { key: 'actions', label: 'Actions', cell: (p, c) => c.actionsCell(p) },
];

// `ctx.view` is { byStatus, show } (missing fields read as name order, All). A change of sort or
// filter redraws the rows here (so the select and the Status button keep the focus) and is
// passed to `ctx.onView(next)`, so the admin page hands it back on its next redraw.
// The Actions column uses the admin page's `ctx.run` (its runner), `ctx.refresh()` (reads the
// page again and redraws it, this table included; resolves false when that failed),
// `ctx.rowNotes` (person id -> { text, tone }, kept across that redraw) and `ctx.myId` (the
// signed-in admin's id: they never take over their own Node or one they already send).
export function renderControlCenter(data, ctx = {}) {
  const view = { byStatus: false, show: 'all', ...ctx.view };
  const people = Array.isArray(data.people) ? data.people : [];
  const rowNotes = ctx.rowNotes || new Map();
  const myId = String(ctx.myId ?? '');
  // While a row's window is open (one at a time): { id, kind, step, santaId, preview }, step 'pick'
  // for the Switch's picker, else 'confirm' (santaId is the Switch's picked Substation, preview the
  // Worker's { changes } for it). On the picker, `refusal` is a shipped or covered refusal that
  // explains itself (see refusalOf), shown until another pick, and `choice` the pick that cleared it.
  let confirming = null;
  let win = null; // that window: { dialog, body, id, kind, busy }
  // A note about the whole table (its row is gone), beside Show.
  const tableKept = rowNotes.get(TABLE_NOTE);
  const tableNote = h('span', { id: 'cc-note', class: `note${tableKept ? ` ${tableKept.tone}` : ''}`, 'aria-live': 'polite', tabindex: '-1' },
    tableKept ? tableKept.text : '');
  // Who sends to each Node, by the names on the roster now (so a rename shows).
  const nameOf = new Map(people.map((q) => [q.id, q.name]));
  const nameAt = (id) => String(nameOf.get(id) ?? '');
  const santaName = (p) => (p.santaId == null ? '' : nameAt(p.santaId));

  // The Node a person sends to: the row whose acting Santa is them and whose packet no admin
  // covers (a covered packet shows the covering admin as its santaId, not the real Santa).
  const outgoing = (s) => people.find((q) => q.santaId === s.id && !q.covered);
  const generating = (q) => Boolean(q && q.receiving && q.receiving.status === 'generating');

  // The actions a row offers: none before the draw (nobody is waiting or in a packet then); Wire
  // in for a Yes outside the loop; Take out for a Node in it, but a Node an admin covers only Hand back (Take out
  // would always be refused), else Take over (never on the signed-in admin's own Node or one they already send).
  const actionsOf = (p) => {
    if (isWaiting(p, data.phase)) return ['wire-in'];
    if (!p.inDraw) return [];
    // Switch is on the Node's row (N): N's own incoming packet must be Generating and covered by
    // no admin (a covered row offers Hand back only). The Worker picks the third Santa itself.
    if (p.covered) return ['hand-back'];
    const canSwitch = generating(p);
    const mine = String(p.id) === myId || (p.santaId != null && String(p.santaId) === myId);
    const kinds = mine ? ['take-out'] : ['take-out', 'take-over'];
    if (canSwitch) kinds.push('switch');
    return kinds;
  };
  // The Worker's three changes as a small table: one row per change, names from the admin state by
  // id. The confirm shows the preview's; a refusal that explains itself shows the ones it would make.
  const switchTable = (changes, caption = 'The three changes this switch makes') => h('table', { class: 'cc-switch-table' },
    h('caption', { class: 'sr-only' }, caption),
    h('thead', {}, h('tr', {}, ['Node', 'Old Substation', 'New Substation'].map((label) => h('th', { scope: 'col' }, label)))),
    h('tbody', {}, changes.map((c) => h('tr', {},
      [c.nodeId, c.oldSantaId, c.newSantaId].map((id) => h('td', {}, String(nameOf.get(id))))))));
  // Every id the changes name must be a person this page has; else the page is out of date.
  const changesNamed = (changes) => changes.every((c) => [c.nodeId, c.oldSantaId, c.newSantaId].every((id) => nameOf.has(id)));

  // v1.7: a Switch refused as `shipped` or `covered` by a v1.7 Worker carries the three changes it
  // would make (`changes`, absent when there is no third Santa either) and the packets standing in
  // the way (`blocking`). One line per blocking packet, named from the admin state; null when the
  // refusal carries none, or names a reason or a person this page does not know (an older Worker,
  // or the roster changed meanwhile), and the window then keeps the plain words.
  const blockingLine = (b) => {
    if (!b || typeof b !== 'object') return null;
    if (b.reason === 'shipped' && nameOf.has(b.nodeId) && nameOf.has(b.santaId)) {
      return `${nameAt(b.nodeId)}'s Substation, ${nameAt(b.santaId)}, already shipped (${statusLabel(b.status)}).`;
    }
    if (b.reason === 'covered' && nameOf.has(b.nodeId) && nameOf.has(b.coverId)) {
      return `An admin, ${nameAt(b.coverId)}, covers ${nameAt(b.nodeId)}'s packet. Hand it back first.`;
    }
    return null;
  };
  // A refusal that explains itself, worked out once: { code, changes, lines }, else null.
  const refusalOf = (err) => {
    const data = (err && err.data) || {};
    if (!['shipped', 'covered'].includes(err && err.code) || !Array.isArray(data.blocking) || !data.blocking.length) return null;
    const { changes } = data;
    if (changes !== undefined && !(Array.isArray(changes) && changes.length === 3 && changesNamed(changes))) return null;
    const lines = data.blocking.map(blockingLine);
    return lines.every(Boolean) ? { code: err.code, changes, lines } : null;
  };
  // The explanation itself: a short heading, the table of the changes it would make, and the lines.
  // Each line starts with a red "Reason:". The note beside the buttons stays empty while it shows,
  // and the window is described by it (REFUSAL_DESCRIBED), so a screen reader reads why on arrival.
  const refusalBlock = (refusal) => h('div', { id: 'cc-switch-refused', class: 'cc-switch-refused' },
    h('h3', { class: 'cc-switch-refused-title' }, 'This switch cannot be made'),
    Array.isArray(refusal.changes) && switchTable(refusal.changes, 'The three changes this switch would make'),
    refusal.lines.map((line) => h('p', { class: 'cc-refused-line' }, h('span', { class: 'cc-refused-reason' }, 'Reason:'), ' ', line)));
  // The Substations the select offers Node N: everyone in the loop but N and N's current
  // Substation R, by name (a choice whose move would be refused is still listed; the Worker's
  // refusal says why).
  const switchChoices = (n) => people.filter((q) => q.inDraw && q.id !== n.id && q.id !== n.santaId).sort(byName);

  // After a 200, a stale refusal or a missing name: the note is kept (under the person's id, or
  // TABLE_NOTE when their row is gone) and the page read again, so it shows on the fresh table.
  // With no `text` (a Switch's 200: its badges say it) no note is kept. The focus goes to that
  // row's first action, else its note (after Take out the row has no buttons left), else the
  // table's note.
  async function refreshWith(id, text, tone) {
    if (text) rowNotes.set(id, { text, tone });
    else rowNotes.delete(id);
    if (!ctx.refresh || !(await ctx.refresh())) return;
    const doc = globalThis.document;
    focusFirst(doc, `[data-actions="${id}"] button`, `[data-actions="${id}"] .row-note`, '#cc-note');
  }

  // The runner options the window's requests share (the Switch's preview and every Yes), for row
  // `p` and action `kind`, with the busy `label`; `refuse(err)` says why in the window.
  // - A refusal that is not stale: `refuse`, with no state load. A missing name (removed by
  //   another admin meanwhile) closes the window and reads the page again first, as the Roster
  //   does, and says so beside the table, since the row is gone.
  // - Stale (the loop or the covers changed meanwhile, so the window may be about something that
  //   is no longer so): the window closes, the page is read again, and the words show beside the
  //   row. A Switch's `covered` is flagged stale but is a plain refusal: `refuse`, no reload.
  function windowRunOptions(p, kind, label, refuse) {
    return {
      label,
      onError: (err) => {
        if (err.code === 'not_found') {
          closeWindow();
          rowNotes.delete(p.id);
          return refreshWith(TABLE_NOTE, messageFor(err), 'caution');
        }
        return refuse(err);
      },
      onStale: (err) => {
        if (kind === 'switch' && err.code === 'covered') return refuse(err);
        closeWindow();
        return refreshWith(p.id, messageFor(err), 'error');
      },
    };
  }

  // The row's buttons (icon only: the name is the tooltip and the screen reader label), and its
  // note (a done note, or a refusal kept across a reload). Each button opens its confirm in the
  // window.
  function actionsCell(p) {
    const kinds = actionsOf(p);
    const kept = rowNotes.get(p.id);
    if (!kinds.length && !kept) return h('td', { 'data-label': 'Actions', class: 'cell-actions cell-empty' });
    const note = h('span', { class: `note row-note${kept ? ` ${kept.tone}` : ''}`, 'aria-live': 'polite', tabindex: '-1' }, kept ? kept.text : '');
    const buttons = kinds.map((kind) => h('button', {
      type: 'button',
      class: 'btn btn-small btn-icon tip',
      'data-kind': kind,
      'aria-label': ACTIONS[kind].button,
      'data-tip': ACTIONS[kind].button,   // the quick tooltip (.tip in app.css), not a slow native title
      onclick: () => openWindow(p, kind),
    }, actionIcon(kind)));
    return h('td', { 'data-label': 'Actions', class: 'cell-actions', 'data-actions': p.id },
      h('div', { class: 'row-actions' }, h('span', { class: 'row-buttons' }, buttons), note));
  }

  // The window every confirm opens in (v1.5 hands-on: the Actions cell is too narrow to read
  // them): a native modal dialog in the middle of the screen, so the page behind waits and Tab
  // stays inside it. Its steel blue band names the action and the Node. Opening it marks the row
  // and clears the row's and the table's notes; one window at a time.
  function openWindow(p, kind) {
    closeWindow();
    confirming = { id: p.id, kind, step: kind === 'switch' ? 'pick' : 'confirm' };
    rowNotes.delete(p.id);
    rowNotes.delete(TABLE_NOTE);
    setNote(tableNote, '');
    drawRow(p.id);
    const body = h('div', { class: 'cc-window-body' });
    const dialog = h('dialog', { class: 'cc-window', 'aria-labelledby': 'cc-window-title' },
      h('div', { class: 'band' },
        h('h2', { id: 'cc-window-title', class: 'cc-window-title' }, `${ACTIONS[kind].button}: ${p.name}`)),
      body);
    const here = { dialog, body, id: p.id, kind, busy: false };
    win = here;
    // Escape closes it as Cancel does, but not while Yes runs (its answer is on the way).
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (win === here && !here.busy) closeWindow();
    });
    // The browser may still close it itself (it lets a page hold Escape back only so often).
    dialog.addEventListener('close', () => { if (win === here) closeWindow(); });
    center.append(dialog);
    dialog.showModal();
    drawWindow(p);
  }

  // Closes the open window (posting nothing), unmarks its row and puts the focus back on the
  // button that opened it, else the row's first button or note. A reload after it moves the focus
  // on to the fresh table (refreshWith).
  function closeWindow() {
    const here = win;
    if (!here) return;
    win = null;
    confirming = null;
    if (here.dialog.open) here.dialog.close();
    here.dialog.remove();
    drawRow(here.id);
    const row = `[data-actions="${here.id}"]`;
    focusFirst(tbody, `${row} [data-kind="${here.kind}"]`, `${row} button`, `${row} .row-note`);
  }

  // The window's body for the open step: the Switch's picker (the focus on its select), else the
  // question with Yes and Cancel (the focus on Cancel). A refusal shows in its note, beside the
  // buttons, and the window stays open.
  function drawWindow(p) {
    const here = win;
    const { kind, step, santaId } = confirming;
    const action = ACTIONS[kind];
    const note = h('span', { id: 'cc-window-note', class: 'note cc-window-note', 'aria-live': 'polite' });
    const say = (words) => setNote(note, words, words ? 'error' : null, 'cc-window-note');
    const cancel = h('button', { type: 'button', class: 'btn', onclick: () => closeWindow() }, 'Cancel');
    // One request's refusal handler (`catcher.refuse`): a Switch refusal that explains itself is
    // kept in `catcher.refusal` for the picker to draw; any other says its words in the window, or
    // through `away(words)`, when given, once the window is gone.
    const refusalCatcher = (away) => {
      const catcher = { refusal: null };
      catcher.refuse = (err) => {
        if (kind === 'switch' && win === here) catcher.refusal = refusalOf(err);
        if (catcher.refusal) return undefined;
        const words = kind === 'switch' ? switchWords(err) : messageFor(err);
        return win !== here && away ? away(words) : say(words);
      };
      return catcher;
    };

    if (step === 'pick') {
      // Switch, step one: which Substation Node N gets. Next stays off until one is chosen. After
      // a refusal that explains itself (`confirming.refusal`, from the preview or the Yes), the
      // explanation shows above the buttons (the note stays empty), until another pick, which
      // draws the picker again without it (keeping the pick).
      const selectId = `cc-switch-${p.id}`;
      const choose = h('select', { id: selectId },
        h('option', { value: '' }, 'Choose a Substation'),
        switchChoices(p).map((q) => h('option', { value: String(q.id) }, String(q.name))));
      if (confirming.choice) choose.value = confirming.choice;
      const next = h('button', { type: 'button', class: 'btn btn-primary', disabled: !choose.value }, 'Next');
      const why = confirming.refusal ? refusalBlock(confirming.refusal) : null;
      choose.addEventListener('change', () => {
        next.disabled = !choose.value;
        say('');
        if (!why) return;
        confirming = { ...confirming, refusal: null, choice: choose.value };
        drawWindow(p);
      });
      next.addEventListener('click', async () => {
        const picked = Number(choose.value);
        if (!picked || here.busy) return;
        // The Worker picks the third Santa and names the three changes; nothing is written. A
        // refusal says why here on the picker (another Substation can be picked): a shipped or
        // covered one that carries its changes and blocking packets draws the picker again with
        // the explanation.
        here.busy = true;
        cancel.disabled = true;
        say('');
        const catcher = refusalCatcher();
        const res = await ctx.run(next, () => api.post(`/api/admin/people/${picked}/switch`, { nodeId: p.id, preview: true }),
          windowRunOptions(p, kind, 'Checking...', catcher.refuse));
        here.busy = false;
        cancel.disabled = false;
        if (catcher.refusal && win === here) {
          confirming = { ...confirming, refusal: catcher.refusal, choice: '' };
          drawWindow(p);
        } else if (res.ok && win === here) {
          const changes = res.value && res.value.changes;
          if (!Array.isArray(changes) || !changes.length) return say(messageFor({ code: 'switch_busy' }));
          // A name this page does not have (someone added or wired in meanwhile): read the page again.
          if (!changesNamed(changes)) {
            closeWindow();
            return refreshWith(p.id, messageFor({ code: 'switch_moved' }), 'error');
          }
          confirming = { ...confirming, step: 'confirm', santaId: picked, preview: res.value, refusal: null, choice: '' };
          drawWindow(p);
        } else if (res.handled || (res.error && res.error.code === 'not_admin')) {
          closeWindow();
        }
      });
      if (why) here.dialog.setAttribute('aria-describedby', REFUSAL_DESCRIBED);
      else here.dialog.removeAttribute('aria-describedby');
      fill(here.body,
        h('label', { for: selectId }, `Give ${p.name} a new Substation:`),
        choose,
        why,
        h('div', { class: 'action-row cc-window-buttons' }, next, cancel, note));
      choose.focus();
      return;
    }

    const { preview } = confirming;
    const yes = h('button', { type: 'button', class: `btn ${kind === 'take-out' ? 'btn-danger' : 'btn-primary'}` }, action.yes);
    yes.addEventListener('click', async () => {
      if (win !== here || here.busy) return;
      // The Switch posts to the picked Substation's id, with this row's Node and the changes the
      // preview named; the Worker refuses (switch_moved) if it would now differ.
      const body = kind === 'switch' ? { nodeId: p.id, expect: preview.changes } : undefined;
      const target = kind === 'switch' ? santaId : p.id;
      here.busy = true;
      cancel.disabled = true;
      say('');
      // The words in the window (beside the row if the browser closed the window meanwhile). A
      // Switch's shipped or covered refusal that carries its changes and blocking packets takes
      // the window back to the picker with the explanation (no Yes: this switch cannot be made).
      const catcher = refusalCatcher((words) => {
        rowNotes.set(p.id, { text: words, tone: 'error' });
        drawRow(p.id);
      });
      const res = await ctx.run(yes, () => api.post(`/api/admin/people/${target}/${kind}`, body),
        windowRunOptions(p, kind, action.busy, catcher.refuse));
      here.busy = false;
      cancel.disabled = false;
      if (res.ok) {
        closeWindow();
        // A Switch notes nothing: the fresh state shows the "Switched" badge on its three rows.
        await refreshWith(p.id, kind === 'switch' ? '' : action.done, 'ok');
      } else if (res.handled || (res.error && res.error.code === 'not_admin')) {
        closeWindow(); // the page has gone (to sign-in, or "Admins only.")
      } else if (catcher.refusal && win === here) {
        confirming = { id: p.id, kind, step: 'pick', refusal: catcher.refusal };
        drawWindow(p);
      } else if (win === here) {
        cancel.focus(); // the refusal is in the window: Cancel closes it, Yes can be tried again
      }
    });
    here.dialog.setAttribute('aria-describedby', 'cc-window-text');
    const said = { id: 'cc-window-text', class: 'cc-window-text' };
    const question = action.question(p.name);
    fill(here.body,
      kind === 'switch' && switchTable(preview.changes),
      action.points
        ? h('div', said, h('p', {}, question), h('ul', {}, action.points(p.name, outgoing(p), p.sponsor).map((point) => h('li', {}, point))))
        : h('p', said, question),
      h('div', { class: 'action-row cc-window-buttons' }, yes, cancel, note));
    cancel.focus();
  }

  const cellCtx = { data, santaName, nameAt, actionsCell };
  const row = (p) => h('tr', { 'data-row': String(p.id), class: confirming && confirming.id === p.id ? 'editing' : null },
    CC_COLUMNS.map((c) => c.cell(p, cellCtx)));

  const tbody = h('tbody');
  const note = h('span', { id: 'cc-show-note', class: 'note', 'aria-live': 'polite' });
  const sortButton = h('button', { type: 'button', id: 'cc-sort', class: 'sort-btn' }, 'Status');
  const statusHead = h('th', { scope: 'col' }, sortButton);
  const sortToggle = h('button', { type: 'button', id: 'cc-sort-toggle', class: 'btn btn-small cc-sort-toggle' }, 'Sort by status');
  const select = h('select', { id: 'cc-show', 'aria-describedby': 'cc-show-note' },
    SHOW_OPTIONS.map((o) => h('option', { value: o.value }, o.label)));

  function drawRows() {
    const rows = controlRows(people, { ...view, phase: data.phase });
    statusHead.setAttribute('aria-sort', view.byStatus ? 'ascending' : 'none');
    sortToggle.setAttribute('aria-pressed', view.byStatus ? 'true' : 'false');
    select.value = view.show;
    // Only while a filter is on: how many of everyone the table shows, or that none match.
    const filtered = view.show === 'all' ? '' : `${rows.length} of ${people.length} shown`;
    setNote(note, filtered && !rows.length ? 'No Nodes match this filter.' : filtered);
    fill(tbody, rows.map(row));
  }

  // One row again (a confirm opened or closed, a refusal noted): only that `tr` is replaced, so the
  // other rows keep their nodes. A row the filter hides is not on the page, so nothing happens.
  function drawRow(id) {
    const person = people.find((q) => q.id === id);
    const old = Array.from(tbody.children).find((r) => r.getAttribute('data-row') === String(id));
    if (person && old) old.replaceWith(row(person));
  }

  function change(next) {
    Object.assign(view, next);
    drawRows();
    if (typeof ctx.onView === 'function') ctx.onView({ ...view });
  }

  for (const button of [sortButton, sortToggle]) button.addEventListener('click', () => change({ byStatus: !view.byStatus }));
  select.addEventListener('change', () => change({ show: select.value }));

  const table = h('table', { class: 'grid-table answers' },
    h('caption', { class: 'sr-only' }, 'Control Center'),
    h('thead', {}, h('tr', {}, CC_COLUMNS.map((c) => (c.key === 'status' ? statusHead : h('th', { scope: 'col' }, c.label))))),
    tbody);
  drawRows();

  // The window, while open, hangs here (outside the table), so a redraw of the page takes it too.
  const center = h('div', { class: 'control-center' },
    h('div', { class: 'inline-row cc-tools' }, h('label', { for: 'cc-show' }, 'Show'), select, sortToggle, note, tableNote),
    h('div', { class: 'answers-wrap' }, table));
  return center;
}
