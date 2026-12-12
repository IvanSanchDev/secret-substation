// The admin page's Control Center: every person's answer and entries in one table, with each
// Node's Secret Substation (who sends to them) and their packet's status and pickup code. The
// draw columns always show; before the draw (and for people outside it) their cells are empty,
// which the CSS shows as a dash. Above the table, "Show" filters by status, and a "Sort by
// status" toggle beside it sorts by status, as the Status header does on a computer (on phones
// the card layout hides the header, so the toggle is the way there).
// After the draw the last column, Actions, changes the loop: Wire in, Take out, Take over, Switch
// and Hand back, each through a confirm in a window in the middle of the screen (Switch, on a
// Node's row, first asks there for the Node's new Substation, then confirms), with the result
// noted beside the row.
import { h, fill, setNote, focusFirst } from '../dom.js?v=1.6';
import { api } from '../api.js?v=1.6';
import { messageFor } from '../messages.js?v=1.6';
import { statusLabel, statusLamp } from '../status.js?v=1.6';
import { formatNumericDate } from '../dates.js?v=1.6';
import { SHOW_OPTIONS, controlRows, isWaiting } from '../control.js?v=1.6';
import { lamp } from './lamp.js?v=1.6';
import { byName } from '../names.js?v=1.6';
import { actionIcon } from '../icons.js?v=1.6';

// The row notes key for a note about the whole table (a person id is never this string).
const TABLE_NOTE = 'table';

// The five loop changes, keyed by their Worker route: the button, the confirm (Claude's call on
// the words), the busy label and the row note after a 200.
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
    // cleared and who sees the change; `node` is that row, null when a cover hides it.
    question: (name, node) => `Take ${name} out of the loop? Their Santa gives to their Node instead, and their answer becomes No. ${node ? node.name : 'Their Node'}'s chat is cleared and they see that their Secret Substation changed.`,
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
    done: 'Switched.',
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

// The acting Santa; a Node an admin took over shows that admin with a small "Covering" badge on
// its own line under the name, so the badge never wraps.
const santaCell = (p, c) => {
  const name = c.santaName(p);
  if (!name) return cell('Secret Substation', '');
  // One wrapper, so the phone card layout keeps the name and badge together in the value column.
  return h('td', { 'data-label': 'Secret Substation' },
    h('span', { class: 'santa-stack' }, h('span', {}, name), p.covered && h('span', { class: 'badge badge-quiet' }, 'Covering')));
};

// The one list of columns: the header row and every body row come from it, in this order, each cell
// carrying its label as `data-label` (the CSS widths and the phone cards key on it). `ctx` is
// { data, santaName(p), actionsCell(p) } from the table being drawn.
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
  // Worker's { changes } for it).
  let confirming = null;
  let win = null; // that window: { dialog, body, id, kind, busy }
  // A note about the whole table (its row is gone), beside Show.
  const tableKept = rowNotes.get(TABLE_NOTE);
  const tableNote = h('span', { id: 'cc-note', class: `note${tableKept ? ` ${tableKept.tone}` : ''}`, 'aria-live': 'polite', tabindex: '-1' },
    tableKept ? tableKept.text : '');
  // Who sends to each Node, by the names on the roster now (so a rename shows).
  const nameOf = new Map(people.map((q) => [q.id, q.name]));
  const santaName = (p) => (p.santaId == null ? '' : String(nameOf.get(p.santaId) ?? ''));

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
  // The Worker's preview as a small table: one row per change, names from the admin state by id.
  const switchTable = (preview) => h('table', { class: 'cc-switch-table' },
    h('caption', { class: 'sr-only' }, 'The three changes this switch makes'),
    h('thead', {}, h('tr', {}, ['Node', 'Old Substation', 'New Substation'].map((label) => h('th', { scope: 'col' }, label)))),
    h('tbody', {}, preview.changes.map((c) => h('tr', {},
      [c.nodeId, c.oldSantaId, c.newSantaId].map((id) => h('td', {}, String(nameOf.get(id))))))));
  // Every id the preview names must be a person this page has; else the page is out of date.
  const previewNamed = (preview) => preview.changes.every((c) => [c.nodeId, c.oldSantaId, c.newSantaId].every((id) => nameOf.has(id)));
  // The Substations the select offers Node N: everyone in the loop but N and N's current
  // Substation R, by name (a choice whose move would be refused is still listed; the Worker's
  // refusal says why).
  const switchChoices = (n) => people.filter((q) => q.inDraw && q.id !== n.id && q.id !== n.santaId).sort(byName);

  // After a 200, a stale refusal or a missing name: the note is kept (under the person's id, or
  // TABLE_NOTE when their row is gone) and the page read again, so it shows on the fresh table.
  // The focus goes to that row's first action, else its note (after Take out the row has no
  // buttons left), else the table's note.
  async function refreshWith(id, text, tone) {
    rowNotes.set(id, { text, tone });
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
      class: 'btn btn-small btn-icon',
      'data-kind': kind,
      'aria-label': ACTIONS[kind].button,
      title: ACTIONS[kind].button,
      onclick: () => openWindow(p, kind),
    }, actionIcon(kind)));
    return h('td', { 'data-label': 'Actions', class: 'cell-actions', 'data-actions': p.id },
      h('div', { class: 'row-actions' }, buttons, note));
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
    const note = h('span', { class: 'note cc-window-note', 'aria-live': 'polite' });
    const say = (words) => setNote(note, words, words ? 'error' : null, 'cc-window-note');
    const cancel = h('button', { type: 'button', class: 'btn', onclick: () => closeWindow() }, 'Cancel');

    if (step === 'pick') {
      // Switch, step one: which Substation Node N gets. Next stays off until one is chosen.
      const selectId = `cc-switch-${p.id}`;
      const choose = h('select', { id: selectId },
        h('option', { value: '' }, 'Choose a Substation'),
        switchChoices(p).map((q) => h('option', { value: String(q.id) }, String(q.name))));
      const next = h('button', { type: 'button', class: 'btn btn-primary', disabled: true }, 'Next');
      choose.addEventListener('change', () => {
        next.disabled = !choose.value;
        say('');
      });
      next.addEventListener('click', async () => {
        const picked = Number(choose.value);
        if (!picked || here.busy) return;
        // The Worker picks the third Santa and names the three changes; nothing is written. A
        // refusal says why here on the picker (another Substation can be picked).
        here.busy = true;
        cancel.disabled = true;
        say('');
        const res = await ctx.run(next, () => api.post(`/api/admin/people/${picked}/switch`, { nodeId: p.id, preview: true }),
          windowRunOptions(p, kind, 'Checking...', (err) => say(switchWords(err))));
        here.busy = false;
        cancel.disabled = false;
        if (res.ok && win === here) {
          const changes = res.value && res.value.changes;
          if (!Array.isArray(changes) || !changes.length) return say(messageFor({ code: 'switch_busy' }));
          // A name this page does not have (someone added or wired in meanwhile): read the page again.
          if (!previewNamed(res.value)) {
            closeWindow();
            return refreshWith(p.id, messageFor({ code: 'switch_moved' }), 'error');
          }
          confirming = { ...confirming, step: 'confirm', santaId: picked, preview: res.value };
          drawWindow(p);
        } else if (res.handled || (res.error && res.error.code === 'not_admin')) {
          closeWindow();
        }
      });
      here.dialog.removeAttribute('aria-describedby');
      fill(here.body,
        h('label', { for: selectId }, `Give ${p.name} a new Substation:`),
        choose,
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
      // The words in the window (beside the row if the browser closed the window meanwhile).
      const refuse = (err) => {
        const words = kind === 'switch' ? switchWords(err) : messageFor(err);
        if (win === here) return say(words);
        rowNotes.set(p.id, { text: words, tone: 'error' });
        return drawRow(p.id);
      };
      const res = await ctx.run(yes, () => api.post(`/api/admin/people/${target}/${kind}`, body),
        windowRunOptions(p, kind, action.busy, refuse));
      here.busy = false;
      cancel.disabled = false;
      if (res.ok) {
        closeWindow();
        // A Switch changes three Nodes' Substations: all three rows note it (the picked row's
        // note is set by refreshWith below; the others are kept across the same reload).
        if (kind === 'switch') {
          for (const c of preview.changes) if (c.nodeId !== p.id) rowNotes.set(c.nodeId, { text: action.done, tone: 'ok' });
        }
        await refreshWith(p.id, action.done, 'ok');
      } else if (res.handled || (res.error && res.error.code === 'not_admin')) {
        closeWindow(); // the page has gone (to sign-in, or "Admins only.")
      } else if (win === here) {
        cancel.focus(); // the refusal is in the window: Cancel closes it, Yes can be tried again
      }
    });
    here.dialog.setAttribute('aria-describedby', 'cc-window-text');
    fill(here.body,
      kind === 'switch' && switchTable(preview),
      h('p', { id: 'cc-window-text', class: 'cc-window-text' }, action.question(p.name, kind === 'take-out' ? outgoing(p) : null)),
      h('div', { class: 'action-row cc-window-buttons' }, yes, cancel, note));
    cancel.focus();
  }

  const cellCtx = { data, santaName, actionsCell };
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
