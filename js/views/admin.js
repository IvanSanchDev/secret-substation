// The admin page: in test mode the demo Nodes panel, then the grid code and energize date, the
// draw (Energize the grid, Undo draw), two tabs (Roster: add, rename, remove, admins, key resets;
// Control Center: every answer in one table, with each Node's Secret Substation and their
// packet's status and pickup code after the draw), and Close season at the bottom.
import { h, fill, screenBusy, setNote, plural } from '../dom.js';
import { api } from '../api.js';
import { messageFor, MESSAGES } from '../messages.js';
import { cleanName, cleanGridCode, LIMITS, CLOSE_PHRASE, DRAW_MIN } from '../limits.js';
import * as store from '../store.js';
import { statusLabel, statusLamp } from '../status.js';
import { lamp } from './lamp.js';
import { loadErrorBand } from './band.js';

const when = (iso, withTime) => {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return null;
  const day = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return withTime ? `${day}, ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : day;
};

const RESET_ADMIN_NOTE = MESSAGES.is_admin;

// Beside the demo buttons while the grid is energized (the Worker refuses both then).
const DEMO_DRAWN_NOTE = 'The grid is energized. Undo the draw or close the season first.';

// The words for an error from a control that is not about the roster. A 404 there is not a
// missing name, so it never gets the roster's "no longer on the roster" text.
const plainMessage = (err) => (err && err.code === 'not_found' ? messageFor(null) : messageFor(err));

const isLocked = (p) => Boolean(p.lockedUntil) && new Date(p.lockedUntil).getTime() > Date.now();

export function renderAdmin({ go, refreshHeader }) {
  let data = null;
  let renaming = null;            // person id being renamed
  let confirming = null;          // { id, kind: 'remove' | 'reset' | 'demote' }
  const rowNotes = new Map();     // person id -> { text, tone }
  let drawConfirm = null;         // 'energize' | 'undo' while its one-step confirm shows
  let tab = 'control';            // the open tab; kept across this page's redraws, not across visits
  const notes = new Map();        // 'demo' | 'draw' | 'close' -> { text, tone }, kept across redraws
  const busy = screenBusy();

  const band = h('div', { class: 'band', 'aria-live': 'polite' }, h('span', { class: 'band-note' }, 'Reading the control room...'));
  const body = h('div', { class: 'panel-body admin-body' });
  const root = h('section', { class: 'panel admin', 'aria-labelledby': 'admin-title' }, band, body);

  const myId = () => String(store.get('personId') || '');
  const isMe = (p) => String(p.id) === myId();

  function signOutLocally() {
    store.clearSession();
    refreshHeader();
  }

  function denied() {
    fill(band, h('span', { class: 'readout' }, lamp('off'), 'Restricted'));
    fill(body,
      h('h1', { id: 'admin-title' }, 'Admins only.'),
      h('p', { class: 'lede' }, 'This page is for the people who run the exchange.'),
      h('p', { class: 'quiet' }, h('a', { class: 'btn', href: '#/' }, 'Back to the board')));
  }

  // The server says this person is not an admin (any more): hide the admin link and show "Admins only."
  function handleNotAdmin() {
    store.setAdmin(false);
    refreshHeader();
    denied();
  }

  // ---------- shared bits ----------

  // Runs one request from a control. Returns the result, or undefined after showing the error
  // through `onError` (beside the control). A 403 turns the whole page into "Admins only."
  // Roster controls (the default) refresh the list on not_found: that name is gone.
  async function run(button, start, label, onError, { roster = true } = {}) {
    try {
      return await busy(button, start, label);
    } catch (err) {
      if (err.handled) return undefined;
      if (err.code === 'not_admin') {
        handleNotAdmin();
        return undefined;
      }
      onError(err);
      if (roster && err.code === 'not_found') refresh();
      return undefined;
    }
  }

  // A note kept across redraws (the draw and Close season sections are rebuilt after each change).
  function keptNote(key, attrs = {}) {
    const kept = notes.get(key);
    return h('span', { ...attrs, class: `note${kept ? ` ${kept.tone}` : ''}`, 'aria-live': 'polite' }, kept ? kept.text : '');
  }
  function keepNote(key, el, text, tone) {
    if (text) notes.set(key, { text, tone });
    else notes.delete(key);
    if (el) setNote(el, text, tone);
  }

  // The admin state, in one request. After the draw each person in it carries their Santa's id
  // (santaId) for the Control Center's Secret Substation column; only admins get it.
  async function reload() {
    try {
      data = await api.get('/api/admin/state');
    } catch (err) {
      if (err.handled) return false;
      if (err.code === 'not_admin') {
        handleNotAdmin();
        return false;
      }
      throw err;
    }
    return true;
  }

  // ---------- settings ----------

  function settingsSection() {
    const codeInput = h('input', {
      id: 'a-code', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      maxlength: LIMITS.gridCodeMax + 20, 'aria-describedby': 'a-code-note',
    });
    codeInput.value = data.gridCode || '';
    const codeNote = h('span', { id: 'a-code-note', class: 'note', 'aria-live': 'polite' });
    const codeSave = h('button', { type: 'button', class: 'btn btn-primary' }, 'Save code');
    const copyBtn = h('button', { type: 'button', class: 'btn' }, 'Copy');
    const codeNoteSet = (text, tone) => setNote(codeNote, text, tone);

    copyBtn.addEventListener('click', async () => {
      const text = data.gridCode || codeInput.value;
      try {
        await navigator.clipboard.writeText(text);
        codeNoteSet('Copied', 'ok');
      } catch {
        codeInput.focus();
        codeInput.select();
        codeNoteSet('Copy is not available here. The code is selected, so press Ctrl+C.', 'caution');
      }
    });
    codeInput.addEventListener('input', () => codeNoteSet(''));

    codeSave.addEventListener('click', async () => {
      const clean = cleanGridCode(codeInput.value);
      if (!clean.ok) { codeNoteSet(clean.error, 'error'); codeInput.focus(); return; }
      if (clean.value === data.gridCode) { codeNoteSet('That is already the grid code.', 'caution'); return; }
      const res = await run(codeSave, () => api.put('/api/admin/settings', { gridCode: clean.value }), 'Saving...',
        (err) => codeNoteSet(messageFor(err), 'error'));
      if (!res) return;
      data.gridCode = res.gridCode;
      store.set('gridCode', res.gridCode); // this browser keeps working with the new code
      codeInput.value = res.gridCode;
      codeNoteSet('Saved. Share the new code with the group, the old one stops working.', 'ok');
    });

    const dateInput = h('input', { id: 'a-date', type: 'date', 'aria-describedby': 'a-date-note' });
    dateInput.value = data.drawDate || '';
    const dateNote = h('span', { id: 'a-date-note', class: 'note', 'aria-live': 'polite' });
    const dateSave = h('button', { type: 'button', class: 'btn btn-primary' }, 'Save date');
    const dateClear = h('button', { type: 'button', class: 'btn' }, 'Clear');
    const dateNoteSet = (text, tone) => setNote(dateNote, text, tone);
    dateInput.addEventListener('input', () => dateNoteSet(''));

    async function saveDate(button, value) {
      const res = await run(button, () => api.put('/api/admin/settings', { drawDate: value }), 'Saving...',
        (err) => dateNoteSet(messageFor(err), 'error'));
      if (!res) return;
      data.drawDate = res.drawDate;
      dateInput.value = res.drawDate || '';
      dateNoteSet(res.drawDate ? 'Saved. It shows on the board.' : 'Cleared. The board says the date is to come.', 'ok');
    }
    dateSave.addEventListener('click', () => {
      if (!dateInput.value) { dateNoteSet('Pick a date, or use Clear.', 'error'); dateInput.focus(); return; }
      saveDate(dateSave, dateInput.value);
    });
    dateClear.addEventListener('click', () => saveDate(dateClear, null));

    return h('div', { class: 'settings' },
      h('div', { class: 'setting' },
        h('label', { for: 'a-code' }, 'Grid code'),
        h('div', { class: 'inline-row' }, codeInput, copyBtn, codeSave, codeNote)),
      h('div', { class: 'setting' },
        h('label', { for: 'a-date' }, 'Energize date'),
        h('div', { class: 'inline-row' }, dateInput, dateSave, dateClear, dateNote)));
  }

  // ---------- roster ----------

  function addForm() {
    const input = h('input', {
      id: 'a-add', type: 'text', autocomplete: 'off', maxlength: LIMITS.nameMax + 20,
      placeholder: 'Name of a new Node', 'aria-label': 'Name of a new Node', 'aria-describedby': 'a-add-note',
    });
    // After the draw a new name can still be added, but it is not in the draw: say so beside the button.
    const idle = data.phase === 'drawn' ? 'Sign-up has closed, so a new name is not in the draw.' : '';
    const note = h('span', { id: 'a-add-note', class: 'note', 'aria-live': 'polite' }, idle);
    const button = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Add Node');
    const noteSet = (text, tone) => setNote(note, text || idle, text ? tone : undefined);
    input.addEventListener('input', () => noteSet(''));
    const form = h('form', { class: 'add-form', novalidate: true, onsubmit: async (event) => {
      event.preventDefault();
      const clean = cleanName(input.value);
      if (!clean.ok) { noteSet(clean.error, 'error'); input.focus(); return; }
      const created = await run(button, () => api.post('/api/admin/people', { name: clean.value }), 'Adding...',
        (err) => { noteSet(messageFor(err), 'error'); input.focus(); });
      if (!created) return;
      if (!(await refresh())) return;
      rowNotes.set(created.id, { text: 'Added. They set their own switching key when they first sign in.', tone: 'ok' });
      drawRoster();
      const fresh = document.getElementById('a-add');
      if (fresh) { fresh.value = ''; fresh.focus(); }
    } }, input, button, note);
    return form;
  }

  // Reloads the people and redraws the band, the draw, roster and Control Center (not the
  // settings, so their notes stay; the open tab stays too). When the phase changed (energized,
  // undone, closed) the whole page redraws and the draw, Close season and row notes go (they
  // were about the old phase; a control that changed the phase sets its own note after this).
  async function refresh() {
    const phase = data && data.phase;
    try {
      if (!(await reload())) return false;
      if (data.phase !== phase) {
        drawConfirm = null;
        notes.clear();
        rowNotes.clear(); // for example "in the draw" after an Undo
        drawAll();
        return true;
      }
      drawBand();
      drawDemo();
      drawDraw();
      drawRoster();
      drawAnswers();
      return true;
    } catch (err) {
      loadErrorBand(band, err, load);
      return false;
    }
  }

  const rosterWrap = h('div', { class: 'roster-wrap' });
  const answersWrap = h('div', { class: 'answers-wrap' });

  function setRowNote(id, text, tone) {
    if (text) rowNotes.set(id, { text, tone });
    else rowNotes.delete(id);
  }

  function nameCell(p) {
    if (renaming !== p.id) {
      return h('span', { class: 'person-name' }, String(p.name),
        p.isAdmin && h('span', { class: 'badge' }, 'Admin'),
        isMe(p) && h('span', { class: 'badge badge-quiet' }, 'You'));
    }
    const input = h('input', { type: 'text', maxlength: LIMITS.nameMax + 20, autocomplete: 'off', 'aria-label': `New name for ${p.name}` });
    input.value = p.name;
    const save = h('button', { type: 'submit', class: 'btn btn-primary btn-small' }, 'Save');
    const cancel = h('button', { type: 'button', class: 'btn btn-small', onclick: () => { renaming = null; setRowNote(p.id); drawRoster(); } }, 'Cancel');
    input.addEventListener('input', () => { if (rowNotes.has(p.id)) { setRowNote(p.id); const n = rosterWrap.querySelector(`[data-note="${p.id}"]`); if (n) fill(n, ''); } });
    queueMicrotask(() => { input.focus(); input.select(); });
    return h('form', { class: 'rename-form', novalidate: true, onsubmit: async (event) => {
      event.preventDefault();
      const clean = cleanName(input.value);
      const showNote = (text) => {
        setRowNote(p.id, text, 'error');
        const n = rosterWrap.querySelector(`[data-note="${p.id}"]`);
        if (n) setNote(n, text, 'error', 'row-note');
        input.focus();
      };
      if (!clean.ok) { showNote(clean.error); return; }
      if (clean.value === p.name) { renaming = null; drawRoster(); return; }
      const res = await run(save, () => api.patch(`/api/admin/people/${p.id}`, { name: clean.value }), 'Saving...',
        (err) => showNote(messageFor(err)));
      if (!res) return;
      renaming = null;
      if (await refresh()) { setRowNote(p.id, 'Renamed.', 'ok'); drawRoster(); }
    } }, input, save, cancel);
  }

  function actionCell(p) {
    const noteEl = h('span', { class: `note row-note${rowNotes.has(p.id) ? ` ${rowNotes.get(p.id).tone}` : ''}`, 'data-note': p.id, 'aria-live': 'polite' },
      rowNotes.has(p.id) ? rowNotes.get(p.id).text : '');
    const showNote = (text, tone = 'error') => { setRowNote(p.id, text, tone); setNote(noteEl, text, tone, 'row-note'); };

    if (confirming && confirming.id === p.id) {
      const kind = confirming.kind;
      const question = {
        remove: isMe(p)
          ? `Remove yourself, ${p.name}? You will be signed out and your entries deleted.`
          : `Remove ${p.name}? Their entries are deleted too.`,
        reset: `Reset the key for ${p.name}? They choose a new one at sign-in.`,
        demote: `Take admin rights away from yourself? You will leave this page.`,
      }[kind];
      const yes = h('button', { type: 'button', class: `btn btn-small ${kind === 'reset' ? 'btn-primary' : 'btn-danger'}` },
        { remove: 'Yes, remove', reset: 'Yes, reset key', demote: 'Yes, demote me' }[kind]);
      yes.addEventListener('click', async () => {
        const request = {
          remove: () => api.del(`/api/admin/people/${p.id}`),
          reset: () => api.post(`/api/admin/people/${p.id}/reset-key`),
          demote: () => api.patch(`/api/admin/people/${p.id}`, { isAdmin: false }),
        }[kind];
        const res = await run(yes, () => request().then((r) => r ?? true), 'Working...', (err) => {
          confirming = null;
          // in_draw: the grid was energized since the page loaded. Reload first (the whole page
          // turns to the drawn view), then say why beside the row.
          if (err.code === 'in_draw') { reloadThenInDraw(p.id); return; }
          setRowNote(p.id, messageFor(err), err.code === 'not_found' ? 'caution' : 'error');
          drawRoster();
        });
        if (res === undefined) return;
        confirming = null;
        if (isMe(p) && kind === 'remove') {
          signOutLocally();
          go('#/signin', 'You have been removed from the exchange.');
          return;
        }
        if (isMe(p) && kind === 'demote') {
          store.setAdmin(false);
          refreshHeader();
          go('#/me');
          return;
        }
        if (await refresh()) {
          setRowNote(p.id, kind === 'reset' ? 'Key reset.' : '', 'ok');
          if (kind === 'remove') rowNotes.delete(p.id);
          drawRoster();
        }
      });
      const no = h('button', { type: 'button', class: 'btn btn-small', onclick: () => { confirming = null; drawRoster(); } }, 'Cancel');
      return h('div', { class: 'confirm' }, h('span', { class: 'confirm-text', role: 'alert' }, question), h('span', { class: 'confirm-buttons' }, yes, no), noteEl);
    }

    const toggleAdmin = h('button', { type: 'button', class: 'btn btn-small' }, p.isAdmin ? 'Remove admin' : 'Make admin');
    toggleAdmin.addEventListener('click', async () => {
      if (p.isAdmin && isMe(p)) { confirming = { id: p.id, kind: 'demote' }; drawRoster(); return; }
      const res = await run(toggleAdmin, () => api.patch(`/api/admin/people/${p.id}`, { isAdmin: !p.isAdmin }), 'Saving...',
        (err) => showNote(messageFor(err)));
      if (!res) return;
      if (await refresh()) { setRowNote(p.id, p.isAdmin ? 'No longer an admin.' : 'Now an admin.', 'ok'); drawRoster(); }
    });
    const rename = h('button', { type: 'button', class: 'btn btn-small', onclick: () => { renaming = p.id; confirming = null; setRowNote(p.id); drawRoster(); } }, 'Rename');
    // An admin's key cannot be reset (the server refuses too), so the button is off and the reason sits beside it.
    const reset = h('button', {
      type: 'button', class: 'btn btn-small', disabled: p.isAdmin, 'aria-describedby': p.isAdmin ? `reset-hint-${p.id}` : null,
      onclick: () => { confirming = { id: p.id, kind: 'reset' }; renaming = null; setRowNote(p.id); drawRoster(); },
    }, 'Reset key');
    // A Node in the draw cannot be removed (the loop would break): say so beside the row, no
    // confirm. The page is read again first, as another admin may have undone the draw since.
    const askRemove = () => { confirming = { id: p.id, kind: 'remove' }; setRowNote(p.id); drawRoster(); };
    const remove = h('button', { type: 'button', class: 'btn btn-small btn-danger-line', 'data-remove': p.id, onclick: async () => {
      renaming = null;
      if (!p.inDraw) { askRemove(); return; }
      confirming = null;
      if (!(await busy(remove, () => refresh(), 'Checking...'))) return;
      const now = data.people.find((q) => q.id === p.id);
      if (!now) return; // removed elsewhere: the refreshed roster already shows it
      if (now.inDraw) showInDraw(p.id);
      else askRemove();
    } }, 'Remove');
    return h('div', { class: 'row-actions' }, rename, toggleAdmin, reset, remove,
      p.isAdmin && h('span', { id: `reset-hint-${p.id}`, class: 'note row-note' }, RESET_ADMIN_NOTE), noteEl);
  }

  // The in_draw note beside a row, set after any redraw so it stays, with focus on that Remove.
  function showInDraw(id) {
    setRowNote(id, MESSAGES.in_draw, 'caution');
    drawRoster();
    const button = rosterWrap.querySelector(`[data-remove="${id}"]`);
    if (button) button.focus();
  }

  async function reloadThenInDraw(id) {
    if (await refresh()) showInDraw(id);
  }

  function setupCell(p) {
    const setAt = when(p.keySetAt, false);
    return h('span', { class: 'setup' },
      p.keySetAt ? lamp('on') : lamp('wait'),
      p.keySetAt ? `Set up${setAt ? ` ${setAt}` : ''}` : 'Not set up',
      isLocked(p) && h('span', { class: 'locked-mark' }, lamp('red'), `Locked until ${when(p.lockedUntil, true)}`));
  }

  function drawRoster() {
    const people = data.people;
    fill(rosterWrap,
      h('table', { class: 'grid-table roster' },
        h('caption', { class: 'sr-only' }, 'Roster'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Node'), h('th', { scope: 'col' }, 'Switching key'), h('th', { scope: 'col' }, 'Actions'))),
        h('tbody', {}, people.map((p) => h('tr', { class: renaming === p.id || (confirming && confirming.id === p.id) ? 'editing' : '' },
          h('td', { 'data-label': 'Node', class: 'cell-name' }, nameCell(p)),
          h('td', { 'data-label': 'Switching key' }, setupCell(p)),
          h('td', { 'data-label': 'Actions', class: 'cell-actions' }, actionCell(p)))))),
      !people.length && h('p', { class: 'empty-line' }, 'No Nodes yet. Add the first one above.'));
  }

  // ---------- Control Center ----------

  // Every person's answer and entries in one table. After the draw it also names each Node's
  // Secret Substation (who sends to them) and how their packet is going.
  function drawAnswers() {
    const rows = data.people;
    const drawn = data.phase === 'drawn';
    const answerCell = (p) => (p.answer === 'yes'
      ? h('span', { class: 'ans ans-yes' }, lamp('on'), 'Yes')
      : p.answer === 'no'
        ? h('span', { class: 'ans ans-no' }, lamp('off'), 'No')
        : h('span', { class: 'ans ans-none' }, lamp('wait'), 'Not answered'));
    // After the draw: who sends to each Node (names as on the roster now, so a rename shows) and
    // how the packet coming to them is going. People outside the draw get a dash.
    const nameOf = new Map(rows.map((q) => [q.id, q.name]));
    const santaName = (p) => (p.santaId == null ? '' : String(nameOf.get(p.santaId) ?? ''));
    const statusCell = (p) => (p.receiving
      ? h('td', { 'data-label': 'Status' },
        h('span', { class: 'ans' }, lamp(statusLamp(p.receiving.status)), statusLabel(p.receiving.status)))
      : h('td', { 'data-label': 'Status', class: 'cell-empty' }));
    fill(answersWrap,
      h('table', { class: `grid-table answers${drawn ? ' answers-drawn' : ''}` },
        h('caption', { class: 'sr-only' }, 'Control Center'),
        h('thead', {}, h('tr', {},
          ['Node', 'Answer', ...(drawn ? ['Secret Substation', 'Status', 'Pickup code'] : []),
            'Nameplate data 1', 'Nameplate data 2', 'Nameplate data 3', 'Point of delivery', 'Address', 'Note', 'Updated']
            .map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, rows.map((p) => {
          const yes = p.answer === 'yes';
          const cell = (label, value) => h('td', { 'data-label': label, class: value ? '' : 'cell-empty' }, value ? String(value) : '');
          return h('tr', {},
            h('td', { 'data-label': 'Node', class: 'cell-name' }, String(p.name)),
            h('td', { 'data-label': 'Answer' }, answerCell(p)),
            drawn && cell('Secret Substation', santaName(p)),
            drawn && statusCell(p),
            drawn && cell('Pickup code', p.receiving && p.receiving.pickupCode),
            cell('Nameplate data 1', yes && p.facts[0]),
            cell('Nameplate data 2', yes && p.facts[1]),
            cell('Nameplate data 3', yes && p.facts[2]),
            cell('Point of delivery', yes && p.locker.name),
            cell('Address', yes && p.locker.address),
            cell('Note', yes && p.locker.note),
            cell('Updated', p.answer ? when(p.updatedAt, true) : ''));
        }))));
  }

  // ---------- the draw ----------

  const drawWrap = h('div', { class: 'draw-wrap' });

  // Focus a control of the draw section after it was rebuilt: the first of `selectors` found.
  const focusDraw = (...selectors) => {
    for (const selector of selectors) {
      const el = drawWrap.querySelector(selector);
      if (el) { el.focus(); return; }
    }
  };

  // Shows a note beside the draw controls once the page is current: after a refresh when
  // `reloadFirst` (the counts or the phase changed), then focuses the section's main control.
  async function drawResult(text, tone, reloadFirst) {
    drawConfirm = null;
    if (reloadFirst && !(await refresh())) return;
    keepNote('draw', null, text, tone);
    drawDraw();
    // After the draw with a Node revealed there is no Undo, so focus stays in the section on its status line.
    focusDraw('[data-k="energize"]', '[data-k="undo"]', '.draw-status');
  }

  // A one-step confirm in place of the draw buttons: the question, Yes and Cancel, and the note.
  function drawConfirmRow(question, yes, note) {
    const cancel = h('button', { type: 'button', class: 'btn', 'data-k': 'cancel', onclick: () => {
      const was = drawConfirm;
      drawConfirm = null;
      drawDraw();
      focusDraw(`[data-k="${was}"]`);
    } }, 'Cancel');
    return h('div', { class: 'confirm draw-confirm' },
      h('span', { class: 'confirm-text', role: 'alert' }, question),
      h('span', { class: 'confirm-buttons' }, yes, cancel),
      note);
  }

  function beforeDraw() {
    const yesCount = data.people.filter((p) => p.answer === 'yes').length;
    const note = keptNote('draw');
    // Fewer than DRAW_MIN Yes: a gray note beside the button says why the grid will refuse.
    if (!notes.has('draw') && yesCount < DRAW_MIN) {
      fill(note, `The grid needs at least ${DRAW_MIN} Nodes who said Yes. ${yesCount} so far.`);
    }
    if (drawConfirm === 'energize') {
      const yes = h('button', { type: 'button', class: 'btn btn-primary' }, 'Yes, energize');
      yes.addEventListener('click', async () => {
        // too_few and already_drawn: the counts or the phase changed, so show them as they are now.
        const res = await run(yes, () => api.post('/api/admin/draw'), 'Energizing...',
          (err) => drawResult(plainMessage(err), 'error', ['too_few', 'already_drawn'].includes(err.code)), { roster: false });
        if (!res) return;
        drawResult(`Energized. ${plural(Number(res.count) || 0, 'Secret Substation')} can now reveal their Node.`, 'ok', true);
      });
      return drawConfirmRow(`Energize with ${plural(yesCount, 'Node')}? Sign-ups close.`, yes, note);
    }
    // The confirm names how many Nodes go in, so the counts are read again first.
    const energize = h('button', { type: 'button', class: 'btn btn-primary', 'data-k': 'energize', onclick: async () => {
      notes.delete('draw');
      if (!(await busy(energize, () => refresh(), 'Checking...'))) return;
      if (data.phase !== 'signup') return; // energized elsewhere: refresh() already shows it
      drawConfirm = 'energize';
      drawDraw();
      focusDraw('[data-k="cancel"]');
    } }, 'Energize the grid');
    return h('div', { class: 'inline-row' }, energize, note);
  }

  function afterDraw() {
    const opened = Number(data.openedCount) || 0;
    const count = Number(data.drawCount) || 0;
    const at = when(data.drawnAt, true);
    const status = h('p', { class: 'draw-status', tabindex: '-1' }, lamp('red'),
      h('span', {}, `Energized${at ? ` ${at}` : ''}. ${opened} of ${count} Secret Substations have revealed their Node.`));
    const note = keptNote('draw');

    if (drawConfirm === 'undo') {
      const yes = h('button', { type: 'button', class: 'btn btn-danger' }, 'Yes, undo draw');
      yes.addEventListener('click', async () => {
        // opened: a Santa revealed since (Undo goes away); not_drawn: it was undone elsewhere.
        const res = await run(yes, () => api.post('/api/admin/undraw'), 'Undoing...',
          (err) => drawResult(plainMessage(err), 'error', ['opened', 'not_drawn'].includes(err.code)), { roster: false });
        if (!res) return;
        drawResult('Draw undone. Every pairing is gone and sign-up is open again.', 'ok', true);
      });
      return [status, drawConfirmRow('Undo the draw? Every pairing is deleted and sign-up opens again.', yes, note)];
    }

    const undo = opened === 0 && h('button', { type: 'button', class: 'btn', 'data-k': 'undo', onclick: () => {
      drawConfirm = 'undo';
      notes.delete('draw');
      drawDraw();
      focusDraw('[data-k="cancel"]');
    } }, 'Undo draw');
    return [status, h('div', { class: 'inline-row' }, undo, note)];
  }

  function drawDraw() {
    fill(drawWrap, data.phase === 'drawn' ? afterDraw() : beforeDraw());
  }

  // ---------- test mode ----------

  // Only on a Worker in test mode (never live): add or remove the 16 demo Nodes, who all share
  // one switching key, so an admin can sign in as any of them and try both halves.
  const demoWrap = h('div', { class: 'demo-panel' });

  // Shows a note beside the demo buttons once the page is current (after a refresh when
  // `reloadFirst`), then focuses the button that now does something.
  async function demoResult(text, tone, reloadFirst) {
    if (reloadFirst && !(await refresh())) return;
    keepNote('demo', null, text, tone);
    drawDemo();
    const next = demoWrap.querySelector('button:not([disabled])');
    if (next) next.focus();
  }

  function drawDemo() {
    if (!data.testMode) return;
    const count = Number(data.demoCount) || 0;
    const drawn = data.phase === 'drawn';
    // While the grid is energized neither button works (the Worker refuses too): say why beside them.
    const note = keptNote('demo');
    if (!notes.has('demo') && drawn) fill(note, DEMO_DRAWN_NOTE);
    const add = h('button', { type: 'button', class: 'btn btn-primary', 'data-k': 'demo-add', disabled: drawn || count > 0 }, 'Add 16 demo Nodes');
    const remove = h('button', { type: 'button', class: 'btn btn-danger-line', 'data-k': 'demo-remove', disabled: drawn || count === 0 }, 'Remove demo Nodes');
    // already_drawn, demo_exists and last_admin: the page is out of date, so show it as it is now.
    const failed = (err) => (err.code === 'already_drawn'
      ? demoResult(DEMO_DRAWN_NOTE, 'caution', true)
      : demoResult(plainMessage(err), 'error', ['demo_exists', 'last_admin'].includes(err.code)));
    add.addEventListener('click', async () => {
      notes.delete('demo');
      const res = await run(add, () => api.post('/api/admin/demo'), 'Adding...', failed, { roster: false });
      if (!res) return;
      demoResult(`Added ${plural(Number(res.added) || 0, 'demo Node')}. Sign in as any of them with the demo switching key.`, 'ok', true);
    });
    remove.addEventListener('click', async () => {
      notes.delete('demo');
      const res = await run(remove, () => api.del('/api/admin/demo'), 'Removing...', failed, { roster: false });
      if (!res) return;
      const n = Number(res.removed) || 0;
      demoResult(n ? `Removed ${plural(n, 'demo Node')} and their sign-ins.` : 'There were no demo Nodes to remove.', 'ok', true);
    });
    fill(demoWrap, h('div', { class: 'inline-row' },
      add, remove,
      h('span', { class: 'demo-facts' },
        h('span', {}, `Demo Nodes on the roster: ${count}`),
        h('span', {}, 'Demo switching key: ', h('strong', { class: 'demo-key' }, String(data.demoKey || '')))),
      note));
  }

  // ---------- close season ----------

  function closeSection() {
    const input = h('input', {
      id: 'a-close', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
      maxlength: CLOSE_PHRASE.length + 20, 'aria-describedby': 'a-close-what a-close-note',
    });
    const button = h('button', { type: 'button', class: 'btn btn-danger', disabled: true }, 'Close season');
    const note = keptNote('close', { id: 'a-close-note' });
    input.addEventListener('input', () => {
      button.disabled = input.value !== CLOSE_PHRASE;
      keepNote('close', note, '');
    });
    button.addEventListener('click', async () => {
      if (input.value !== CLOSE_PHRASE) return;
      const res = await run(button, () => api.post('/api/admin/close-season', { confirm: CLOSE_PHRASE }), 'Closing...',
        (err) => keepNote('close', note, plainMessage(err), 'error'), { roster: false });
      if (!res) return;
      notes.clear();
      rowNotes.clear();
      const demoGone = Number(res.demoRemoved) || 0;
      keepNote('close', null, demoGone
        ? `Season closed and ${plural(demoGone, 'demo Node')} removed. Sign-up is open again.`
        : 'Season closed. Sign-up is open again.', 'ok');
      drawConfirm = null;
      // Everything changed (answers, entries, the energize date), so the whole page redraws.
      try {
        if (await reload()) drawAll();
      } catch (err) {
        loadErrorBand(band, err, load);
        return;
      }
      const fresh = document.getElementById('a-close');
      if (fresh) fresh.focus();
    });
    return h('div', { class: 'close-season' },
      h('p', { class: 'note caution', id: 'a-close-what' },
        'Clears every answer, entry, point of delivery, pickup code and note, the pairings and the energize date. ',
        data.testMode && 'In test mode it also removes the demo Nodes and their sign-ins. ',
        'Keeps names, switching keys and admins. Sign-up opens again.'),
      h('label', { for: 'a-close' }, `Type ${CLOSE_PHRASE} to confirm`),
      h('div', { class: 'inline-row' }, input, button, note));
  }

  // ---------- tabs: Roster and Control Center ----------

  // Two tabs; the selected one's table shows below and the other's is hidden. Arrow keys, Home
  // and End move between them (and select), as in a standard tab list.
  const TABS = [
    { key: 'roster', label: 'Roster', id: 'tab-roster', panel: 'panel-roster' },
    { key: 'control', label: 'Control Center', id: 'tab-control', panel: 'panel-control' },
  ];

  function tabsSection() {
    const buttons = TABS.map((t) => {
      const selected = tab === t.key;
      return h('button', {
        type: 'button', class: 'admin-tab', role: 'tab', id: t.id, 'aria-controls': t.panel,
        'aria-selected': selected ? 'true' : 'false', tabindex: selected ? '0' : '-1',
        onclick: () => select(t.key),
      }, t.label);
    });
    const panels = {
      roster: [addForm(), rosterWrap],
      control: [answersWrap],
    };
    const panelEls = TABS.map((t) => h('div', {
      id: t.panel, role: 'tabpanel', 'aria-labelledby': t.id, class: 'admin-tab-panel',
      tabindex: t.key === 'control' ? '0' : null, hidden: tab !== t.key,
    }, panels[t.key]));

    function select(key, focus) {
      tab = key;
      TABS.forEach((t, i) => {
        const selected = t.key === key;
        buttons[i].setAttribute('aria-selected', selected ? 'true' : 'false');
        buttons[i].setAttribute('tabindex', selected ? '0' : '-1');
        panelEls[i].hidden = !selected;
      });
      if (focus) buttons[TABS.findIndex((t) => t.key === key)].focus();
    }

    const list = h('div', { class: 'admin-tabs', role: 'tablist', 'aria-label': 'Nodes' }, buttons);
    list.addEventListener('keydown', (event) => {
      const at = TABS.findIndex((t) => t.key === tab);
      const next = {
        ArrowLeft: (at + TABS.length - 1) % TABS.length,
        ArrowRight: (at + 1) % TABS.length,
        Home: 0,
        End: TABS.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(TABS[next].key, true);
    });
    return h('div', { class: 'admin-tabs-wrap' }, list, panelEls);
  }

  // ---------- whole page ----------

  function drawBand() {
    const people = data.people;
    const yes = people.filter((p) => p.answer === 'yes').length;
    const no = people.filter((p) => p.answer === 'no').length;
    const waiting = people.length - yes - no;
    fill(band,
      h('span', { class: 'readout' }, lamp('on'), h('strong', { class: 'count' }, String(yes)), ` of ${people.length} Node${people.length === 1 ? '' : 's'} connected`),
      h('span', { class: 'band-side' },
        h('span', { class: 'readout-small' }, lamp('wait'), `${waiting} not answered yet`),
        no > 0 && h('span', { class: 'readout-small' }, lamp('off'), `${no} locked out, tagged out`)));
  }

  function drawAll() {
    drawBand();
    fill(body,
      h('h1', { id: 'admin-title' }, 'Admin'),
      data.testMode && [
        h('h2', { class: 'section-title first' }, 'Test mode', h('span', { class: 'badge badge-caution' }, 'Test Worker only')),
        demoWrap],
      h('h2', { class: `section-title${data.testMode ? '' : ' first'}` }, 'Settings'),
      settingsSection(),
      h('h2', { class: 'section-title' }, 'The draw'),
      drawWrap,
      tabsSection(),
      h('h2', { class: 'section-title' }, 'Close season'),
      closeSection());
    drawDemo();
    drawDraw();
    drawRoster();
    drawAnswers();
  }

  async function load() {
    fill(band, h('span', { class: 'band-note' }, 'Reading the control room...'));
    try {
      if (await reload()) drawAll();
    } catch (err) {
      loadErrorBand(band, err, load);
    }
  }

  if (!store.isAdmin()) {
    denied();
  } else {
    fill(body, h('h1', { id: 'admin-title' }, 'Admin'));
    load();
  }
  return root;
}
