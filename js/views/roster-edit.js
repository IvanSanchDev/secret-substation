// The Roster tab's editing controls above the table: the Add Node button with its small form (Name
// and an optional email), and the Change/Edit Roster box (one line per person: a name, or a name
// and an address), which asks first, with a ticked checkbox per name, before adding names that are
// not on the roster yet.
import { h, fill, setNote, focusFirst } from '../dom.js?v=2.0';
import { api } from '../api.js?v=2.0';
import { messageFor } from '../messages.js?v=2.0';
import { cleanName, cleanEmail, parseAddressLines, LIMITS } from '../limits.js?v=2.0';
import { nameKey } from '../names.js?v=2.0';

const ADDED_NOTE = 'Added. They set their own switching key when they first sign in.';
const NEW_NAMES_TEXT = 'These names are not on the roster. Tick the ones to add as new Nodes.';

const list = (v) => (Array.isArray(v) ? v : []);

// A tab (two pasted columns) reads as a comma in a note.
const shownLine = (line) => line.replace(/\s*\t\s*/g, ', ');

// A line's name as the panel and the note show it: cleaned when it is a valid name, else as typed
// (the whole line when the name part is empty).
function displayName(entry) {
  const clean = cleanName(entry.name);
  return clean.ok ? clean.value : entry.name || entry.line;
}

// The panel's grouping: lines for one name (case and spaces ignored) share a checkbox, shown with
// the group's last spelling (the one the Worker stores, as the later line wins). A name that breaks
// the name rules has no name key, so it groups on its own text (a line never holds a "\n").
const groupKey = (entry) => nameKey(entry.name) || `\n${entry.name}`;

// The note beside Save after the Worker's answer, for example
// "1 added. 2 addresses saved. Not added: Zap Zoe. Not an address: Amp Ada, amp@."
function resultText(answer, entries) {
  const count = (v) => Number(v) || 0;
  const added = count(answer.added);
  const saved = count(answer.saved);
  const parts = [];
  if (added) parts.push(`${added} added.`);
  if (saved) parts.push(saved === 1 ? '1 address saved.' : `${saved} addresses saved.`);
  const entryOf = new Map(entries.map((e) => [e.line, e]));
  const names = new Map(); // one name per group (its last spelling), in the answer's order
  for (const line of list(answer.notAdded)) {
    const entry = entryOf.get(line) || { line, name: line };
    names.set(groupKey(entry), displayName(entry));
  }
  if (names.size) parts.push(`Not added: ${[...names.values()].join('; ')}.`);
  if (list(answer.invalid).length) parts.push(`Not an address: ${list(answer.invalid).map(shownLine).join('; ')}.`);
  if (list(answer.badName).length) parts.push(`Not a valid name: ${list(answer.badName).map(shownLine).join('; ')}.`);
  return parts.length ? parts.join(' ') : 'Nothing saved.';
}

// `getData()` gives the admin state; `run`, `refresh` and `rosterError` are the admin page's;
// `onAdded(person, note)` shows the note on the new row. The open forms, their typing, the box's
// note and an open panel live here, so they hold across the page's redraws. `row()` builds the
// buttons (called on each whole-page draw), `addWrap` and `editWrap` hold the form and the box
// under them, and `draw()` fills those two.
export function rosterEditor({ getData, run, refresh, rosterError, onAdded }) {
  const closedAdd = () => ({ open: false, name: '', email: '' });
  // confirm: null, or the panel's { entries, names: [{ key, label }], ticked: Set of keys }.
  const closedEdit = () => ({ open: false, text: '', note: null, confirm: null });
  let add = closedAdd();
  let edit = closedEdit();
  let addToggle = null;
  let editToggle = null;
  const addWrap = h('div', { class: 'add-wrap' });
  const editWrap = h('div', { class: 'roster-edit-wrap' });

  // The toggles keep what is typed; Cancel and Close clear it.
  function row() {
    // After the draw a new name can still be added, but it is not in the draw: say so beside the button.
    const idle = getData().phase === 'drawn' ? 'A new name can sign up and be wired in.' : '';
    addToggle = h('button', {
      type: 'button', id: 'a-add', class: 'btn btn-primary', 'aria-expanded': add.open ? 'true' : 'false', 'aria-controls': 'a-add-box',
      onclick: () => {
        add.open = !add.open;
        drawAdd();
        if (add.open) focusFirst(addWrap, '#a-add-name');
      },
    }, 'Add Node');
    editToggle = h('button', {
      type: 'button', class: 'btn', 'aria-expanded': edit.open ? 'true' : 'false', 'aria-controls': 'a-roster-box',
      onclick: () => {
        edit.open = !edit.open;
        drawEdit();
        if (edit.open) focusFirst(editWrap, '#a-roster-lines');
      },
    }, 'Change/Edit Roster');
    return h('div', { class: 'roster-tools' }, addToggle, editToggle, h('span', { id: 'a-add-note', class: 'note' }, idle));
  }

  function drawAdd() {
    if (addToggle) addToggle.setAttribute('aria-expanded', add.open ? 'true' : 'false');
    if (!add.open) {
      fill(addWrap);
      return;
    }
    const name = h('input', {
      id: 'a-add-name', type: 'text', autocomplete: 'off', maxlength: LIMITS.nameMax + 20, 'aria-describedby': 'a-add-save-note',
    });
    const email = h('input', {
      id: 'a-add-email', type: 'text', inputmode: 'email', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      maxlength: LIMITS.emailMax + 20, 'aria-describedby': 'a-add-save-note',
    });
    name.value = add.name;
    email.value = add.email;
    const note = h('span', { id: 'a-add-save-note', class: 'note', 'aria-live': 'polite' });
    const showError = (text, field) => {
      setNote(note, text, 'error');
      field.focus();
    };
    name.addEventListener('input', () => { add.name = name.value; setNote(note, ''); });
    email.addEventListener('input', () => { add.email = email.value; setNote(note, ''); });
    const save = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save');
    const cancel = h('button', { type: 'button', class: 'btn', onclick: () => {
      add = closedAdd();
      drawAdd();
      focusFirst(document, '#a-add');
    } }, 'Cancel');
    fill(addWrap, h('form', { class: 'add-node-form', id: 'a-add-box', novalidate: true, onsubmit: async (event) => {
      event.preventDefault();
      const cleanN = cleanName(name.value);
      if (!cleanN.ok) { showError(cleanN.error, name); return; }
      const cleanE = cleanEmail(email.value);
      if (!cleanE.ok) { showError(cleanE.error, email); return; }
      const res = await run(save, () => api.post('/api/admin/people', { name: cleanN.value, email: cleanE.value || '' }), {
        label: 'Adding...',
        onError: rosterError((err) => showError(messageFor(err), err.data && err.data.errors && err.data.errors.email ? email : name)),
      });
      if (!res.ok) return;
      add = closedAdd();
      drawAdd();
      if (!(await refresh())) return;
      onAdded(res.value, ADDED_NOTE);
      focusFirst(document, '#a-add');
    } },
    h('div', { class: 'add-fields' },
      h('div', { class: 'field' }, h('label', { for: 'a-add-name' }, 'Name'), name),
      h('div', { class: 'field' }, h('label', { for: 'a-add-email' }, 'Email (optional)'), email)),
    h('div', { class: 'action-row' }, save, cancel, note)));
  }

  // The box: one line per person. Save works out the names not on the roster (matched as sign-in
  // does) and, when there are any, asks first in the panel under the box. The note beside Save
  // says what happened; the lines that were not used (not added, a bad address, a bad name) stay
  // in the box to fix and send again, the rest are removed from it.
  function drawEdit() {
    if (editToggle) editToggle.setAttribute('aria-expanded', edit.open ? 'true' : 'false');
    if (!edit.open) {
      fill(editWrap);
      return;
    }
    const area = h('textarea', {
      id: 'a-roster-lines', rows: 6, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'a-roster-note',
      'aria-label': 'Roster lines', placeholder: 'One line per person: Name, or Name, address',
    });
    area.value = edit.text;
    const note = h('span', { id: 'a-roster-note', class: 'note', 'aria-live': 'polite' });
    const showNote = (text, tone) => {
      edit.note = text ? { text, tone } : null;
      setNote(note, text, tone);
    };
    if (edit.note) setNote(note, edit.note.text, edit.note.tone);
    const panelWrap = h('div');
    area.addEventListener('input', () => {
      edit.text = area.value;
      if (edit.note) showNote('');
      // The panel's names were for the text as it was: it closes, and Save asks again.
      if (edit.confirm) { edit.confirm = null; fill(panelWrap); }
    });

    // `entries` carry `add: true` on the lines whose new name the admin ticked.
    async function send(button, entries) {
      const sentText = edit.text;
      const res = await run(button, () => api.post('/api/admin/roster', { entries }), {
        label: 'Saving...', onError: (err) => showNote(messageFor(err), 'error'),
      });
      if (!res.ok) return;
      const a = res.value;
      const keep = new Set([...list(a.notAdded), ...list(a.invalid), ...list(a.badName)]);
      // Typing while the request was out is newer than the lines it answers for: it stays as typed.
      if (edit.text === sentText) edit.text = entries.filter((e) => keep.has(e.line)).map((e) => e.line).join('\n');
      edit.confirm = null;
      edit.note = { text: resultText(a, entries), tone: keep.size ? 'caution' : 'ok' };
      drawEdit();
      await refresh();
    }

    function panel() {
      const c = edit.confirm;
      const boxes = c.names.map((n, i) => {
        const box = h('input', { type: 'checkbox', id: `a-new-name-${i}`, checked: c.ticked.has(n.key) });
        box.addEventListener('change', () => { if (box.checked) c.ticked.add(n.key); else c.ticked.delete(n.key); });
        return h('li', {}, h('label', { for: `a-new-name-${i}` }, box, h('span', { class: 'new-name' }, n.label)));
      });
      const go = h('button', { type: 'button', class: 'btn btn-primary' }, 'Add selected and save');
      go.addEventListener('click', () => send(go,
        c.entries.map((e) => (c.ticked.has(groupKey(e)) ? { ...e, add: true } : e))));
      const cancel = h('button', { type: 'button', class: 'btn', onclick: () => {
        edit.confirm = null;
        drawEdit();
        focusFirst(editWrap, '#a-roster-lines');
      } }, 'Cancel');
      return h('div', { class: 'new-names', role: 'group', 'aria-labelledby': 'a-new-names-text' },
        h('p', { id: 'a-new-names-text', class: 'new-names-text' }, NEW_NAMES_TEXT),
        h('ul', { class: 'new-names-list' }, boxes),
        h('div', { class: 'action-row' }, go, cancel));
    }

    const save = h('button', { type: 'button', class: 'btn btn-primary' }, 'Save');
    const close = h('button', { type: 'button', class: 'btn', onclick: () => {
      edit = closedEdit();
      drawEdit();
    } }, 'Close');
    save.addEventListener('click', () => {
      const entries = parseAddressLines(area.value);
      const problem = !entries.length ? 'Paste at least one line first.'
        : entries.length > LIMITS.pasteLines ? `At most ${LIMITS.pasteLines} lines at a time.`
        : entries.some((e) => [e.line, e.name, e.email].some((x) => x.length > LIMITS.pasteLineMax))
          ? `A line is longer than ${LIMITS.pasteLineMax} characters. Shorten or remove it.` : null;
      if (problem) {
        edit.confirm = null;
        fill(panelWrap);
        showNote(problem, 'error');
        area.focus();
        return;
      }
      const known = new Set(getData().people.map((p) => nameKey(p.name)));
      const fresh = new Map(); // group key -> the name shown (its last spelling), in the box's order
      for (const e of entries) {
        // A line with a bad address is never added (the Worker marks it invalid first), so it is not offered.
        if (!known.has(nameKey(e.name)) && cleanEmail(e.email).ok) fresh.set(groupKey(e), displayName(e));
      }
      if (!fresh.size) {
        send(save, entries);
        return;
      }
      showNote('');
      edit.confirm = { entries, names: [...fresh].map(([key, label]) => ({ key, label })), ticked: new Set(fresh.keys()) };
      fill(panelWrap, panel());
      focusFirst(panelWrap, 'input[type="checkbox"]');
    });
    if (edit.confirm) fill(panelWrap, panel());
    fill(editWrap, h('div', { class: 'roster-box', id: 'a-roster-box' },
      area,
      h('div', { class: 'action-row' }, save, close, note),
      panelWrap));
  }

  function draw() {
    drawAdd();
    drawEdit();
  }

  return { row, addWrap, editWrap, draw };
}
