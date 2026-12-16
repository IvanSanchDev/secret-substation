// The admin page: in test mode the demo Nodes panel, then the grid code, energize date and gift limit, the
// draw (Energize the grid, Undo draw), four tabs (Roster: Add Node and Change/Edit Roster, in
// views/roster-edit.js, then rename, remove, admins, key resets and emails per row;
// Control Center, in views/control.js: every answer in one table, with each Node's Secret
// Substation and their packet's status and pickup code; Email Reminders, in views/reminders.js;
// Project Sponsor, in views/sponsor.js: one card per request), and Close season at the bottom.
import { h, fill, screenBusy, setNote, plural, focusFirst, trackHeight } from '../dom.js?v=2.0';
import { api } from '../api.js?v=2.0';
import { messageFor, MESSAGES } from '../messages.js?v=2.0';
import { makeRunner } from '../runner.js?v=2.0';
import { cleanName, cleanGridCode, cleanGiftLimit, cleanEmail, LIMITS, CLOSE_PHRASE, DRAW_MIN } from '../limits.js?v=2.0';
import * as store from '../store.js?v=2.0';
import { formatWhen } from '../dates.js?v=2.0';
import { lamp } from './lamp.js?v=2.0';
import { loadErrorBand } from './band.js?v=2.0';
import { confirmRow, copyText } from './fields.js?v=2.0';
import { renderControlCenter } from './control.js?v=2.0';
import { renderReminders } from './reminders.js?v=2.0';
import { rosterEditor } from './roster-edit.js?v=2.0';
import { renderSponsorTab } from './sponsor.js?v=2.0';

const RESET_ADMIN_NOTE = MESSAGES.is_admin;

// Beside the demo buttons while the grid is energized (the Worker refuses both then).
const DEMO_DRAWN_NOTE = 'The grid is energized. Undo the draw or close the season first.';

// The words for an error from a control that is not about the roster. A 404 there is not a
// missing name, so it never gets the roster's "no longer on the roster" text.
const plainMessage = (err) => (err && err.code === 'not_found' ? messageFor(null) : messageFor(err));

const isLocked = (p) => Boolean(p.lockedUntil) && new Date(p.lockedUntil).getTime() > Date.now();

export function renderAdmin({ go, refreshHeader }) {
  let data = null;
  // The one roster row being edited, and how: { id, kind }, kind 'rename' or 'email' (its inline
  // form) or 'remove' | 'reset' | 'demote' (its one-step confirm). Opening one closes any other.
  let editing = null;
  const rowNotes = new Map();     // person id -> { text, tone }, beside the Roster's actions
  const controlNotes = new Map(); // person id -> { text, tone }, beside the Control Center's actions
  const reminderDrafts = new Map(); // reminder key -> { subject, body } typed and not saved yet (this visit only)
  let drawConfirm = null;         // 'energize' | 'undo' while its one-step confirm shows
  let tab = 'control';            // the open tab; kept across this page's redraws, not across visits
  const notes = new Map();        // 'demo' | 'draw' | 'close' -> { text, tone }, kept across redraws
  const busy = screenBusy();
  // One runner for the page, sharing the busy guard with the "Checking..." reads. not_admin turns
  // the page to "Admins only."; a stale 409 reads the page again (a control that has a note to
  // show after that passes its own onStale).
  const run = makeRunner({ busy, onDenied: handleNotAdmin, onStale: refresh });

  const band = h('div', { class: 'band', 'aria-live': 'polite' }, h('span', { class: 'band-note' }, 'Reading the control room...'));
  const body = h('div', { class: 'panel-body admin-body' });
  const root = h('section', { class: 'panel admin', 'aria-labelledby': 'admin-title' }, band, body);

  const myId = () => String(store.get('personId') || '');
  const isMe = (p) => String(p.id) === myId();
  // The grid's owner (the admin state's ownerId): no one removes their admin or removes them, and
  // only they rename themselves (the Worker refuses the rest with 409 owner).
  const isOwner = (p) => data.ownerId != null && String(p.id) === String(data.ownerId);

  const CONFIRMS = ['remove', 'reset', 'demote'];
  const isEditing = (id, kind) => Boolean(editing) && editing.id === id && editing.kind === kind;
  const edit = (id, kind) => { editing = { id, kind }; };
  // Leaves an edit when it is still the open one (another row may have been opened meanwhile).
  const endEdit = (id, kind) => { if (isEditing(id, kind)) editing = null; };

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

  // The onError of a roster control: shows the error, and reads the list again on not_found
  // (that name is gone).
  const rosterError = (show) => (err) => {
    show(err);
    if (err.code === 'not_found') refresh();
  };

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

  // The admin state, in one request (no control of its own, so no busy guard). After the draw
  // each person in it carries their Santa's id (santaId) for the Control Center's Secret
  // Substation column; only admins get it. False when it failed (shown in the band) or the page
  // turned to "Admins only.".
  async function reload() {
    const res = await run(null, () => api.get('/api/admin/state'), { onError: (err) => loadErrorBand(band, err, load) });
    if (!res.ok) return false;
    data = res.value;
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

    copyBtn.addEventListener('click', () => copyText({
      text: data.gridCode || codeInput.value, input: codeInput, note: codeNote, selected: 'The code is selected',
    }));
    codeInput.addEventListener('input', () => codeNoteSet(''));

    codeSave.addEventListener('click', async () => {
      const clean = cleanGridCode(codeInput.value);
      if (!clean.ok) { codeNoteSet(clean.error, 'error'); codeInput.focus(); return; }
      if (clean.value === data.gridCode) { codeNoteSet('That is already the grid code.', 'caution'); return; }
      const res = await run(codeSave, () => api.put('/api/admin/settings', { gridCode: clean.value }), {
        label: 'Saving...', onError: (err) => codeNoteSet(messageFor(err), 'error'),
      });
      if (!res.ok) return;
      const { gridCode } = res.value;
      data.gridCode = gridCode;
      store.set('gridCode', gridCode); // this browser keeps working with the new code
      codeInput.value = gridCode;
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
      const res = await run(button, () => api.put('/api/admin/settings', { drawDate: value }), {
        label: 'Saving...', onError: (err) => dateNoteSet(messageFor(err), 'error'),
      });
      if (!res.ok) return;
      const { drawDate } = res.value;
      data.drawDate = drawDate;
      dateInput.value = drawDate || '';
      dateNoteSet(drawDate ? 'Saved. It shows on the board.' : 'Cleared. The board says the date is to come.', 'ok');
    }
    dateSave.addEventListener('click', () => {
      if (!dateInput.value) { dateNoteSet('Pick a date, or use Clear.', 'error'); dateInput.focus(); return; }
      saveDate(dateSave, dateInput.value);
    });
    dateClear.addEventListener('click', () => saveDate(dateClear, null));

    // The gift limit Santas see beside their switchboard's Santa heading and on the board.
    // Whole dollars, 1 to 999, in a short box with a fixed "$" before it; saving it empty clears
    // it. The field takes a few more characters than a limit, so a long paste shows the error
    // rather than being cut short.
    const giftInput = h('input', {
      id: 'a-gift', type: 'text', class: 'input-short', inputmode: 'numeric', autocomplete: 'off',
      maxlength: String(LIMITS.giftLimitMax).length + 4, 'aria-describedby': 'a-gift-note',
    });
    giftInput.value = data.giftLimit ? String(data.giftLimit) : '';
    const giftField = h('span', { class: 'money-field' },
      h('span', { class: 'money-sign', 'aria-hidden': 'true' }, '$'), giftInput);
    const giftNote = h('span', { id: 'a-gift-note', class: 'note', 'aria-live': 'polite' });
    const giftSave = h('button', { type: 'button', class: 'btn btn-primary' }, 'Save limit');
    const giftNoteSet = (text, tone) => setNote(giftNote, text, tone);
    giftInput.addEventListener('input', () => {
      giftNoteSet('');
      giftInput.removeAttribute('aria-invalid');
    });

    giftSave.addEventListener('click', async () => {
      const clean = cleanGiftLimit(giftInput.value);
      if (!clean.ok) {
        giftNoteSet(clean.error, 'error');
        giftInput.setAttribute('aria-invalid', 'true');
        giftInput.focus();
        return;
      }
      if (clean.value === (data.giftLimit ?? null)) {
        giftNoteSet(clean.value ? 'That is already the gift limit.' : 'There is no gift limit to clear.', 'caution');
        return;
      }
      const res = await run(giftSave, () => api.put('/api/admin/settings', { giftLimit: clean.value }), {
        label: 'Saving...', onError: (err) => giftNoteSet(messageFor(err), 'error'),
      });
      if (!res.ok) return;
      const { giftLimit } = res.value;
      data.giftLimit = giftLimit;
      giftInput.value = giftLimit ? String(giftLimit) : '';
      giftNoteSet(giftLimit ? 'Saved. Santas see it on their switchboard and the board.' : 'Cleared. Santas see no gift limit.', 'ok');
    });

    // One row on a wide screen (CSS), wrapping one setting per line on a narrow one.
    return h('div', { class: 'settings' },
      h('div', { class: 'setting' },
        h('label', { for: 'a-code' }, 'Grid code'),
        h('div', { class: 'inline-row' }, codeInput, copyBtn, codeSave, codeNote)),
      h('div', { class: 'setting' },
        h('label', { for: 'a-date' }, 'Energize date'),
        h('div', { class: 'inline-row' }, dateInput, dateSave, dateClear, dateNote)),
      h('div', { class: 'setting' },
        h('label', { for: 'a-gift' }, 'Gift limit'),
        h('div', { class: 'inline-row' }, giftField, giftSave, giftNote)));
  }

  // ---------- roster ----------

  // Reloads the people and redraws the band, the draw, roster and Control Center (not the
  // settings, so their notes stay; the open tab stays too). When the phase changed (energized,
  // undone, closed) the whole page redraws and the draw, Close season and row notes go (they
  // were about the old phase; a control that changed the phase sets its own note after this).
  async function refresh() {
    const phase = data && data.phase;
    if (!(await reload())) return false;
    if (data.phase !== phase) {
      drawConfirm = null;
      notes.clear();
      rowNotes.clear(); // for example "in the draw" after an Undo
      controlNotes.clear();
      drawAll();
      return true;
    }
    drawBand();
    drawDemo();
    drawDraw();
    drawRoster();
    drawAnswers();
    drawReminders();
    showSponsorCount();
    return true;
  }

  const rosterWrap = h('div', { class: 'roster-wrap' });
  // Add Node and Change/Edit Roster, above the table (views/roster-edit.js).
  const editor = rosterEditor({
    getData: () => data,
    run,
    refresh,
    rosterError,
    onAdded: (person, note) => { setRowNote(person.id, note, 'ok'); drawRoster(); },
  });
  const controlWrap = h('div');

  function setRowNote(id, text, tone) {
    if (text) rowNotes.set(id, { text, tone });
    else rowNotes.delete(id);
  }

  // The inline edit form of a roster cell (Rename, Edit email): the input, Save and Cancel, the
  // row note for a problem, and the focus. `close()` leaves the edit mode; `onSubmit({ save,
  // showNote })` does the checking and the request.
  function inlineForm(p, input, { className = '', close, onSubmit }) {
    const save = h('button', { type: 'submit', class: 'btn btn-primary btn-small' }, 'Save');
    const cancel = h('button', { type: 'button', class: 'btn btn-small', onclick: () => { close(); setRowNote(p.id); drawRoster(); } }, 'Cancel');
    input.addEventListener('input', () => { if (rowNotes.has(p.id)) { setRowNote(p.id); const n = rosterWrap.querySelector(`[data-note="${p.id}"]`); if (n) fill(n, ''); } });
    queueMicrotask(() => { input.focus(); input.select(); });
    const showNote = (text) => {
      setRowNote(p.id, text, 'error');
      const n = rosterWrap.querySelector(`[data-note="${p.id}"]`);
      if (n) setNote(n, text, 'error', 'row-note');
      input.focus();
    };
    return h('form', { class: `rename-form${className ? ` ${className}` : ''}`, novalidate: true, onsubmit: (event) => {
      event.preventDefault();
      return onSubmit({ save, showNote });
    } }, input, save, cancel);
  }

  function nameCell(p) {
    if (!isEditing(p.id, 'rename')) {
      return h('span', { class: 'person-name' }, String(p.name),
        p.isAdmin && h('span', { class: 'badge' }, 'Admin'),
        isOwner(p) && h('span', { class: 'badge' }, 'Owner'),
        isMe(p) && h('span', { class: 'badge badge-quiet' }, 'You'));
    }
    const input = h('input', { type: 'text', maxlength: LIMITS.nameMax + 20, autocomplete: 'off', 'aria-label': `New name for ${p.name}` });
    input.value = p.name;
    return inlineForm(p, input, {
      close: () => endEdit(p.id, 'rename'),
      onSubmit: async ({ save, showNote }) => {
        const clean = cleanName(input.value);
        if (!clean.ok) { showNote(clean.error); return; }
        if (clean.value === p.name) { endEdit(p.id, 'rename'); drawRoster(); return; }
        const res = await run(save, () => api.patch(`/api/admin/people/${p.id}`, { name: clean.value }), {
          label: 'Saving...', onError: rosterError((err) => showNote(messageFor(err))),
        });
        if (!res.ok) return;
        endEdit(p.id, 'rename');
        if (await refresh()) { setRowNote(p.id, 'Renamed.', 'ok'); drawRoster(); }
      },
    });
  }

  // The address cell: the address (an empty cell gets the dash from the CSS), or the inline form
  // while it is edited. An empty box sends '' (the Worker's way to clear).
  function emailCell(p) {
    if (!isEditing(p.id, 'email')) return p.email ? h('span', { class: 'email-text' }, String(p.email)) : null;
    const field = h('input', {
      type: 'text', inputmode: 'email', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      maxlength: LIMITS.emailMax + 20, 'aria-label': `Email for ${p.name}`,
    });
    field.value = p.email || '';
    return inlineForm(p, field, {
      className: 'email-form',
      close: () => endEdit(p.id, 'email'),
      onSubmit: async ({ save, showNote }) => {
        const clean = cleanEmail(field.value);
        if (!clean.ok) { showNote(clean.error); return; }
        if (clean.value === (p.email || null)) { endEdit(p.id, 'email'); drawRoster(); return; }
        const res = await run(save, () => api.put(`/api/admin/people/${p.id}/email`, { email: clean.value || '' }), {
          label: 'Saving...', onError: rosterError((err) => showNote(messageFor(err))),
        });
        if (!res.ok) return;
        endEdit(p.id, 'email');
        if (await refresh()) { setRowNote(p.id, clean.value ? 'Email saved.' : 'Email cleared.', 'ok'); drawRoster(); }
      },
    });
  }

  function actionCell(p) {
    const noteEl = h('span', { class: `note row-note${rowNotes.has(p.id) ? ` ${rowNotes.get(p.id).tone}` : ''}`, 'data-note': p.id, 'aria-live': 'polite' },
      rowNotes.has(p.id) ? rowNotes.get(p.id).text : '');
    const showNote = (text, tone = 'error') => { setRowNote(p.id, text, tone); setNote(noteEl, text, tone, 'row-note'); };

    if (editing && editing.id === p.id && CONFIRMS.includes(editing.kind)) {
      const kind = editing.kind;
      const question = {
        remove: isMe(p)
          ? `Remove yourself, ${p.name}? You will be signed out and your entries deleted.`
          : `Remove ${p.name}? Their entries are deleted too.`,
        reset: `Reset the key for ${p.name}? They choose a new one at sign-in, and their email address is cleared.`,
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
        const res = await run(yes, request, {
          onError: rosterError((err) => {
            endEdit(p.id, kind);
            setRowNote(p.id, messageFor(err), err.code === 'not_found' ? 'caution' : 'error');
            drawRoster();
          }),
          onStale: (err) => {
            endEdit(p.id, kind);
            return staleRow(p.id, err);
          },
        });
        if (!res.ok) return;
        endEdit(p.id, kind);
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
          setRowNote(p.id, kind === 'reset' ? 'Key and email reset.' : '', 'ok');
          if (kind === 'remove') rowNotes.delete(p.id);
          drawRoster();
        }
      });
      const no = h('button', { type: 'button', class: 'btn btn-small', onclick: () => { endEdit(p.id, kind); drawRoster(); } }, 'Cancel');
      return confirmRow({ question, yes, cancel: no, note: noteEl });
    }

    const toggleAdmin = h('button', { type: 'button', class: 'btn btn-small' }, p.isAdmin ? 'Remove admin' : 'Make admin');
    toggleAdmin.addEventListener('click', async () => {
      if (p.isAdmin && isMe(p)) { edit(p.id, 'demote'); drawRoster(); return; }
      const res = await run(toggleAdmin, () => api.patch(`/api/admin/people/${p.id}`, { isAdmin: !p.isAdmin }), {
        label: 'Saving...', onError: rosterError((err) => showNote(messageFor(err))), onStale: (err) => staleRow(p.id, err),
      });
      if (!res.ok) return;
      if (await refresh()) { setRowNote(p.id, p.isAdmin ? 'No longer an admin.' : 'Now an admin.', 'ok'); drawRoster(); }
    });
    const rename = h('button', { type: 'button', class: 'btn btn-small', onclick: () => { edit(p.id, 'rename'); setRowNote(p.id); drawRoster(); } }, 'Rename');
    const editEmail = h('button', { type: 'button', class: 'btn btn-small', onclick: () => { edit(p.id, 'email'); setRowNote(p.id); drawRoster(); } }, 'Edit email');
    // An admin's key cannot be reset (the server refuses too), so the button is off and the reason sits beside it.
    const reset = h('button', {
      type: 'button', class: 'btn btn-small', disabled: p.isAdmin, 'aria-describedby': p.isAdmin ? `reset-hint-${p.id}` : null,
      onclick: () => { edit(p.id, 'reset'); setRowNote(p.id); drawRoster(); },
    }, 'Reset key');
    // A Node in the draw cannot be removed (the loop would break): say so beside the row, no
    // confirm. The page is read again first, as another admin may have undone the draw since.
    const askRemove = () => { edit(p.id, 'remove'); setRowNote(p.id); drawRoster(); };
    const remove = h('button', { type: 'button', class: 'btn btn-small btn-danger-line', 'data-remove': p.id, onclick: async () => {
      if (!p.inDraw) { askRemove(); return; }
      editing = null;
      if (!(await busy(remove, () => refresh(), 'Checking...'))) return;
      const now = data.people.find((q) => q.id === p.id);
      if (!now) return; // removed elsewhere: the refreshed roster already shows it
      if (now.inDraw) showInDraw(p.id);
      else askRemove();
    } }, 'Remove');
    // The owner's row: only the owner renames themselves, and no one removes the owner's admin,
    // resets their key or removes them, so those controls are left out (Edit email stays).
    if (isOwner(p) && p.isAdmin) {
      return h('div', { class: 'row-actions' }, isMe(p) && rename, editEmail, noteEl);
    }
    return h('div', { class: 'row-actions' }, rename, editEmail, toggleAdmin, reset, remove,
      p.isAdmin && h('span', { id: `reset-hint-${p.id}`, class: 'note row-note' }, RESET_ADMIN_NOTE), noteEl);
  }

  // The in_draw note beside a row, set after any redraw so it stays, with focus on that Remove.
  function showInDraw(id) {
    setRowNote(id, MESSAGES.in_draw, 'caution');
    drawRoster();
    focusFirst(rosterWrap, `[data-remove="${id}"]`);
  }

  // A stale refusal on a row (in_draw: the grid was energized since the page loaded; last_admin:
  // the admins changed): read the page again first (it may turn to the drawn view), then say why
  // beside the row.
  async function staleRow(id, err) {
    if (!(await refresh())) return;
    if (err.code === 'in_draw') {
      showInDraw(id);
      return;
    }
    setRowNote(id, messageFor(err), 'error');
    drawRoster();
  }

  function setupCell(p) {
    const setAt = formatWhen(p.keySetAt, false);
    return h('span', { class: 'setup' },
      p.keySetAt ? lamp('on') : lamp('wait'),
      p.keySetAt ? `Set up${setAt ? ` ${setAt}` : ''}` : 'Not set up',
      isLocked(p) && h('span', { class: 'locked-mark' }, lamp('red'), `Locked until ${formatWhen(p.lockedUntil, true)}`));
  }

  function drawRoster() {
    const people = data.people;
    fill(rosterWrap,
      h('table', { class: 'grid-table roster' },
        h('caption', { class: 'sr-only' }, 'Roster'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Node'), h('th', { scope: 'col' }, 'Email'), h('th', { scope: 'col' }, 'Switching key'), h('th', { scope: 'col' }, 'Actions'))),
        h('tbody', {}, people.map((p) => h('tr', { class: editing && editing.id === p.id ? 'editing' : '' },
          h('td', { 'data-label': 'Node', class: 'cell-name' }, nameCell(p)),
          h('td', { 'data-label': 'Email', class: !isEditing(p.id, 'email') && !p.email ? 'cell-empty' : 'cell-email' }, emailCell(p)),
          h('td', { 'data-label': 'Switching key' }, setupCell(p)),
          h('td', { 'data-label': 'Actions', class: 'cell-actions' }, actionCell(p)))))),
      !people.length && h('p', { class: 'empty-line' }, 'No Nodes yet. Add the first one above.'));
  }

  // ---------- Control Center ----------

  // The table is in views/control.js. Its sort and filter are kept here, so they hold across
  // this page's redraws (not across visits). Its Wire in, Take out, Take over and Hand back go
  // through this page's runner and refresh, with their notes kept here.
  let controlView = { byStatus: false, show: 'all' };
  function drawAnswers() {
    fill(controlWrap, renderControlCenter(data, {
      view: controlView,
      onView: (next) => { controlView = next; },
      myId: myId(),
      run,
      refresh,
      rowNotes: controlNotes,
    }));
  }

  // ---------- Email Reminders ----------

  // The tab is in views/reminders.js; its unsaved typing is kept here, so it holds across this
  // page's redraws (another admin action, a refresh) until saved, reset or the page is left.
  const remindersWrap = h('div');
  function drawReminders() {
    fill(remindersWrap, renderReminders({ data, drafts: reminderDrafts, run }));
  }

  // ---------- Project Sponsor ----------

  // The tab is in views/sponsor.js. It reads its requests when it opens (not with the page), and
  // each of its answers gives the count; until then it comes from the admin state (showSponsorCount).
  // The count shows on the tab ("Project Sponsor (2)") and in the header ("Admin (2)").
  let sponsorWaiting = 0;
  const sponsorTab = renderSponsorTab({
    run,
    me: myId(),
    onCount: (n) => setSponsorCount(n),
    onDenied: handleNotAdmin,
  });
  const sponsorLabel = () => (sponsorWaiting > 0 ? `Project Sponsor (${sponsorWaiting})` : 'Project Sponsor');
  let sponsorButton = null; // the tab's button, once the tabs are drawn
  function setSponsorCount(n) {
    sponsorWaiting = Number.isSafeInteger(n) && n > 0 ? n : 0;
    if (sponsorButton) fill(sponsorButton, sponsorLabel());
    refreshHeader({ sponsorWaiting });
  }

  // The count the admin state gives; from an older Worker without it, the Waiting requests on the
  // people's rows (`sponsor`: the state of the request whose Node they are).
  function showSponsorCount() {
    const waiting = () => (data.phase === 'drawn' ? data.people.filter((p) => p.sponsor === 'waiting').length : 0);
    setSponsorCount(Number.isSafeInteger(data.sponsorWaiting) ? data.sponsorWaiting : waiting());
  }

  // ---------- the draw ----------

  const drawWrap = h('div', { class: 'draw-wrap' });

  // Focus a control of the draw section after it was rebuilt: the first of `selectors` found.
  const focusDraw = (...selectors) => { focusFirst(drawWrap, ...selectors); };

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
    return confirmRow({ question, yes, cancel, note, className: 'draw-confirm' });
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
        // A stale 409 (too_few, already_drawn): the counts or the phase changed, so show them as they are now.
        const res = await run(yes, () => api.post('/api/admin/draw'), {
          label: 'Energizing...',
          onStale: (err) => drawResult(plainMessage(err), 'error', true),
          onError: (err) => drawResult(plainMessage(err), 'error', false),
        });
        if (!res.ok) return;
        drawResult(`Energized. ${plural(Number(res.value.count) || 0, 'Secret Substation')} can now reveal their Node.`, 'ok', true);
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
    const at = formatWhen(data.drawnAt, true);
    const status = h('p', { class: 'draw-status', tabindex: '-1' }, lamp('red'),
      h('span', {}, `Energized${at ? ` ${at}` : ''}. ${opened} of ${count} Secret Substations have revealed their Node.`));
    const note = keptNote('draw');

    if (drawConfirm === 'undo') {
      const yes = h('button', { type: 'button', class: 'btn btn-danger' }, 'Yes, undo draw');
      yes.addEventListener('click', async () => {
        // A stale 409 (opened: a Santa revealed since, so Undo goes away; not_drawn: it was undone
        // elsewhere): the page is read again before the note shows.
        const res = await run(yes, () => api.post('/api/admin/undraw'), {
          label: 'Undoing...',
          onStale: (err) => drawResult(plainMessage(err), 'error', true),
          onError: (err) => drawResult(plainMessage(err), 'error', false),
        });
        if (!res.ok) return;
        drawResult('Draw undone. Every pairing is gone and sign-up is open again.', 'ok', true);
      });
      const chats = Number(data.chatCount) || 0;
      const chatLine = chats > 0
        ? ` The ${chats} chat ${chats === 1 ? 'message is' : 'messages are'} deleted too.`
        : '';
      return [status, drawConfirmRow(`Undo the draw? Every pairing is deleted and sign-up opens again.${chatLine}`, yes, note)];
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
    focusFirst(demoWrap, 'button:not([disabled])');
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
    // A stale 409 (already_drawn, demo_exists, last_admin): the page is out of date, so show it as it is now.
    const failed = {
      onStale: (err) => (err.code === 'already_drawn'
        ? demoResult(DEMO_DRAWN_NOTE, 'caution', true)
        : demoResult(plainMessage(err), 'error', true)),
      onError: (err) => demoResult(plainMessage(err), 'error', false),
    };
    add.addEventListener('click', async () => {
      notes.delete('demo');
      const res = await run(add, () => api.post('/api/admin/demo'), { label: 'Adding...', ...failed });
      if (!res.ok) return;
      demoResult(`Added ${plural(Number(res.value.added) || 0, 'demo Node')}. Sign in as any of them with the demo switching key.`, 'ok', true);
    });
    remove.addEventListener('click', async () => {
      notes.delete('demo');
      const res = await run(remove, () => api.del('/api/admin/demo'), { label: 'Removing...', ...failed });
      if (!res.ok) return;
      const n = Number(res.value.removed) || 0;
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
      const res = await run(button, () => api.post('/api/admin/close-season', { confirm: CLOSE_PHRASE }), {
        label: 'Closing...', onError: (err) => keepNote('close', note, plainMessage(err), 'error'),
      });
      if (!res.ok) return;
      notes.clear();
      rowNotes.clear();
      controlNotes.clear();
      const demoGone = Number(res.value.demoRemoved) || 0;
      keepNote('close', null, demoGone
        ? `Season closed and ${plural(demoGone, 'demo Node')} removed. Sign-up is open again.`
        : 'Season closed. Sign-up is open again.', 'ok');
      drawConfirm = null;
      // Everything changed (answers, entries, the energize date), so the whole page redraws.
      if (!(await reload())) return;
      drawAll();
      focusFirst(document, '#a-close');
    });
    return h('div', { class: 'close-season' },
      h('p', { class: 'note caution', id: 'a-close-what' },
        'Clears every answer, entry, point of delivery, pickup code and note, the pairings and the energize date. ',
        data.testMode && 'In test mode it also removes the demo Nodes and their sign-ins. ',
        'Keeps names, switching keys and admins. Sign-up opens again.'),
      h('label', { for: 'a-close' }, `Type ${CLOSE_PHRASE} to confirm`),
      h('div', { class: 'inline-row' }, input, button, note));
  }

  // ---------- tabs: Roster, Control Center, Email Reminders and Project Sponsor ----------

  // Four tabs; the selected one's panel shows below and the others are hidden. Arrow keys, Home
  // and End move between them (and select), as in a standard tab list. Opening Project Sponsor
  // reads its requests and shows its Reload at the right end of the bar. The bar stays under the
  // header when the page scrolls past it (app.css, from the two real heights).
  const TABS = [
    { key: 'roster', label: 'Roster', id: 'tab-roster', panel: 'panel-roster' },
    { key: 'control', label: 'Control Center', id: 'tab-control', panel: 'panel-control' },
    { key: 'reminders', label: 'Email Reminders', id: 'tab-reminders', panel: 'panel-reminders' },
    { key: 'sponsor', label: 'Project Sponsor', id: 'tab-sponsor', panel: 'panel-sponsor' },
  ];

  function tabsSection() {
    const buttons = TABS.map((t) => {
      const selected = tab === t.key;
      return h('button', {
        type: 'button', class: 'admin-tab', role: 'tab', id: t.id, 'aria-controls': t.panel,
        'aria-selected': selected ? 'true' : 'false', tabindex: selected ? '0' : '-1',
        onclick: () => select(t.key),
      }, t.key === 'sponsor' ? sponsorLabel() : t.label);
    });
    sponsorButton = buttons[TABS.findIndex((t) => t.key === 'sponsor')];
    const panels = {
      roster: [editor.row(), editor.addWrap, editor.editWrap, rosterWrap],
      control: [controlWrap],
      reminders: [remindersWrap],
      sponsor: [sponsorTab.el],
    };
    const panelEls = TABS.map((t) => h('div', {
      id: t.panel, role: 'tabpanel', 'aria-labelledby': t.id, class: 'admin-tab-panel',
      tabindex: t.key === 'control' ? '0' : null, hidden: tab !== t.key,
    }, panels[t.key]));

    function select(key, focus) {
      const was = tab;
      tab = key;
      TABS.forEach((t, i) => {
        const selected = t.key === key;
        buttons[i].setAttribute('aria-selected', selected ? 'true' : 'false');
        buttons[i].setAttribute('tabindex', selected ? '0' : '-1');
        panelEls[i].hidden = !selected;
      });
      sponsorTab.tools.hidden = key !== 'sponsor';
      if (key !== was) startPanel(panelEls[TABS.findIndex((t) => t.key === key)]);
      if (focus) buttons[TABS.findIndex((t) => t.key === key)].focus({ preventScroll: true });
      if (key === 'sponsor' && was !== 'sponsor') sponsorTab.refresh();
    }

    // With the bar frozen the page is somewhere down the old tab: the new one starts at its top.
    function startPanel(el) {
      if (!el.getBoundingClientRect || el.getBoundingClientRect().top >= bar.getBoundingClientRect().bottom) return;
      el.scrollIntoView({ block: 'start' });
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
    sponsorTab.tools.hidden = tab !== 'sponsor';
    const bar = h('div', { class: 'admin-tabs-bar' }, list, sponsorTab.tools);
    trackHeight(bar, '--tabs-h');
    return h('div', { class: 'admin-tabs-wrap' }, bar, panelEls);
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
    editor.draw();
    drawRoster();
    drawAnswers();
    drawReminders();
    showSponsorCount();
    if (tab === 'sponsor') sponsorTab.refresh(); // the phase changed: the requests too
  }

  async function load() {
    fill(band, h('span', { class: 'band-note' }, 'Reading the control room...'));
    if (await reload()) drawAll();
  }

  if (!store.isAdmin()) {
    denied();
  } else {
    fill(body, h('h1', { id: 'admin-title' }, 'Admin'));
    load();
  }
  return root;
}
