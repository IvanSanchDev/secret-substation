// The admin page's Control Center: every person's answer and entries in one table, with each
// Node's Secret Substation (who sends to them) and their packet's status and pickup code. The
// draw columns always show; before the draw (and for people outside it) their cells are empty,
// which the CSS shows as a dash. Above the table, "Show" filters by status, and a "Sort by
// status" toggle beside it sorts by status, as the Status header does on a computer (on phones
// the card layout hides the header, so the toggle is the way there).
// Above the table, "Email reminders": per list a mail link (recipients in BCC), "Copy addresses"
// and a gray note; the app sends nothing itself.
// After the draw the last column, Actions, changes the loop: Wire in, Take out, Take over and
// Hand back, each through a one-step confirm in its cell, with the result noted beside the row.
import { h, fill, setNote, focusFirst } from '../dom.js';
import { api } from '../api.js';
import { messageFor } from '../messages.js';
import { statusLabel, statusLamp } from '../status.js';
import { formatNumericDate } from '../dates.js';
import { MAILTO_MAX, reminderLists, mailtoFor } from '../reminders.js';
import { SHOW_OPTIONS, controlRows, isWaiting } from '../control.js';
import { lamp } from './lamp.js';
import { confirmRow, copyText } from './fields.js';

// The row notes key for a note about the whole table (a person id is never this string).
const TABLE_NOTE = 'table';

// The four loop changes, keyed by their Worker route: the button, the confirm (Claude's call on
// the words), the busy label and the row note after a 200.
const ACTIONS = {
  'wire-in': {
    button: 'Wire in',
    question: (name) => `Wire ${name} into the loop? A random Santa who has not shipped gives to them, and they give to that Santa's Node.`,
    yes: 'Yes, wire in',
    busy: 'Wiring in...',
    done: 'Wired in.',
  },
  'take-out': {
    button: 'Take out',
    question: (name) => `Take ${name} out of the loop? Their Santa gives to their Node instead, and their answer becomes No.`,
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
  'hand-back': {
    button: 'Hand back',
    question: (name) => `Hand ${name} back to their Secret Substation? They reveal the Node again, and your pickup code and notes stay with the packet.`,
    yes: 'Yes, hand back',
    busy: 'Handing back...',
    done: 'Handed back.',
  },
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

// The link people get in a reminder: this page's own address.
const siteUrl = () => {
  const loc = globalThis.location;
  return loc ? `${loc.origin ?? ''}${loc.pathname ?? ''}` : '';
};

const TOO_LONG = 'Too many for a mail link, so this copies the addresses. Paste them into Bcc.';

// One reminder list: its main button, "Copy addresses" and the notes beside them. The main button
// is a mail link; with nobody to write to it is a disabled button, and when the link would be too
// long it is a button that copies the addresses instead.
function reminderItem(list) {
  const withEmail = list.people.filter((q) => q.email);
  const without = list.people.filter((q) => !q.email);
  const addresses = withEmail.map((q) => q.email);
  const href = addresses.length ? mailtoFor({ bcc: addresses, subject: list.subject, body: list.body }) : '';
  const tooLong = href.length > MAILTO_MAX;
  const feedback = h('span', { class: 'note', 'aria-live': 'polite' });
  // Where the addresses are selected when the clipboard is not available (hidden until then).
  const fallback = h('input', { type: 'text', readonly: '', 'aria-label': `${list.label} addresses`, class: 'rem-copy', hidden: '' });
  fallback.value = addresses.join('; ');
  const copy = () => copyText({ text: fallback.value, input: fallback, note: feedback, selected: 'The addresses are selected' });
  const main = href && !tooLong
    ? h('a', { class: 'btn btn-small', href }, list.label)
    : h('button', { type: 'button', class: 'btn btn-small', 'data-main': '', disabled: !href, onclick: copy }, list.label);
  const n = list.people.length;
  const parts = [n === 1 ? '1 person' : `${n} people`];
  if (without.length) parts.push(`${without.length} ${without.length === 1 ? 'has' : 'have'} no email: ${without.map((q) => q.name).join(', ')}`);
  const counts = h('span', { class: 'note' }, parts.join(', '), tooLong && ` ${TOO_LONG}`);
  return h('div', { class: 'rem-item', 'data-reminder': list.key },
    main,
    h('button', { type: 'button', class: 'btn btn-small', disabled: !addresses.length, onclick: copy }, 'Copy addresses'),
    counts, feedback, fallback);
}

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
  let confirming = null; // { id, kind } while a row's confirm shows (one row at a time)
  // Closes this row's confirm, and only this row's: another row may have opened its own since.
  const closeConfirm = (id) => { if (confirming && confirming.id === id) confirming = null; };
  // A note about the whole table (its row is gone), beside Show.
  const tableKept = rowNotes.get(TABLE_NOTE);
  const tableNote = h('span', { id: 'cc-note', class: `note${tableKept ? ` ${tableKept.tone}` : ''}`, 'aria-live': 'polite', tabindex: '-1' },
    tableKept ? tableKept.text : '');
  // Who sends to each Node, by the names on the roster now (so a rename shows).
  const nameOf = new Map(people.map((q) => [q.id, q.name]));
  const santaName = (p) => (p.santaId == null ? '' : String(nameOf.get(p.santaId) ?? ''));

  // The actions a row offers: none before the draw (nobody is waiting or in a packet then); Wire
  // in for a Yes outside the loop; Take out for a Node in it, but a Node an admin covers only Hand back (Take out
  // would always be refused), else Take over (never on the signed-in admin's own Node or one they already send).
  const actionsOf = (p) => {
    if (isWaiting(p, data.phase)) return ['wire-in'];
    if (!p.inDraw) return [];
    if (p.covered) return ['hand-back'];
    const mine = String(p.id) === myId || (p.santaId != null && String(p.santaId) === myId);
    return mine ? ['take-out'] : ['take-out', 'take-over'];
  };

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

  function actionsCell(p) {
    const kinds = actionsOf(p);
    const kept = rowNotes.get(p.id);
    if (!kinds.length && !kept) return h('td', { 'data-label': 'Actions', class: 'cell-actions cell-empty' });
    const note = h('span', { class: `note row-note${kept ? ` ${kept.tone}` : ''}`, 'aria-live': 'polite', tabindex: '-1' }, kept ? kept.text : '');
    const td = h('td', { 'data-label': 'Actions', class: 'cell-actions', 'data-actions': p.id });

    if (confirming && confirming.id === p.id) {
      const kind = confirming.kind;
      const action = ACTIONS[kind];
      const yes = h('button', { type: 'button', class: `btn btn-small ${kind === 'take-out' ? 'btn-danger' : 'btn-primary'}` }, action.yes);
      const cancel = h('button', { type: 'button', class: 'btn btn-small', 'data-k': 'cancel', onclick: () => {
        closeConfirm(p.id);
        drawRow(p.id);
        focusFirst(tbody, `[data-actions="${p.id}"] [data-kind="${kind}"]`);
      } }, 'Cancel');
      yes.addEventListener('click', async () => {
        const res = await ctx.run(yes, () => api.post(`/api/admin/people/${p.id}/${kind}`), {
          label: action.busy,
          // A refusal that is not stale: say why beside the row, with no state load. A missing
          // name (removed by another admin meanwhile) reads the page again first, as the Roster
          // does, and says so beside the table, since the row is gone.
          onError: (err) => {
            closeConfirm(p.id);
            if (err.code === 'not_found') {
              rowNotes.delete(p.id);
              return refreshWith(TABLE_NOTE, messageFor(err), 'caution');
            }
            rowNotes.set(p.id, { text: messageFor(err), tone: 'error' });
            drawRow(p.id);
            focusFirst(tbody, `[data-actions="${p.id}"] button`);
          },
          // Stale (the loop or the covers changed meanwhile): the page is read again first.
          onStale: (err) => {
            closeConfirm(p.id);
            return refreshWith(p.id, messageFor(err), 'error');
          },
        });
        if (!res.ok) return;
        closeConfirm(p.id);
        await refreshWith(p.id, action.done, 'ok');
      });
      td.append(confirmRow({ question: action.question(p.name), yes, cancel, note }));
      return td;
    }

    const buttons = kinds.map((kind) => h('button', {
      type: 'button', class: 'btn btn-small', 'data-kind': kind, onclick: () => {
        // Opening a confirm closes the one open on another row (only these two rows redraw).
        const prev = confirming;
        confirming = { id: p.id, kind };
        rowNotes.delete(p.id);
        rowNotes.delete(TABLE_NOTE);
        setNote(tableNote, '');
        if (prev && prev.id !== p.id) drawRow(prev.id);
        drawRow(p.id);
        focusFirst(tbody, `[data-actions="${p.id}"] [data-k="cancel"]`);
      },
    }, ACTIONS[kind].button));
    td.append(h('div', { class: 'row-actions' }, buttons, note));
    return td;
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

  const reminders = h('div', { class: 'reminders' },
    h('strong', { class: 'reminders-title' }, 'Email reminders'),
    reminderLists(data, ctx.siteUrl ?? siteUrl()).map(reminderItem));

  return h('div', { class: 'control-center' },
    reminders,
    h('div', { class: 'inline-row cc-tools' }, h('label', { for: 'cc-show' }, 'Show'), select, sortToggle, note, tableNote),
    h('div', { class: 'answers-wrap' }, table));
}
