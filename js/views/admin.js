// The admin page: grid code, draw date, the roster (add, rename, remove, admins, key resets)
// and every answer in one table. The draw itself arrives in v1.1.
import { h, fill, busy, setNote } from '../dom.js';
import { api, errorText } from '../api.js';
import { cleanName, cleanGridCode, LIMITS } from '../limits.js';
import * as store from '../store.js';
import { lamp } from './lamp.js';

const when = (iso, withTime) => {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return null;
  const day = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return withTime ? `${day}, ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : day;
};

const RESET_ADMIN_NOTE = 'Remove their admin rights first, then reset the key. Make them admin again once they set a new key.';

const isLocked = (p) => Boolean(p.lockedUntil) && new Date(p.lockedUntil).getTime() > Date.now();

export function renderAdmin({ go, refreshHeader }) {
  let data = null;
  let renaming = null;            // person id being renamed
  let confirming = null;          // { id, kind: 'remove' | 'reset' | 'demote' }
  const rowNotes = new Map();     // person id -> { text, tone }
  let busyNow = false;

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

  function noteFor(err, fallback) {
    if (err.code === 'last_admin') return 'There must always be at least one admin. Make someone else an admin first.';
    if (err.code === 'is_admin') return RESET_ADMIN_NOTE;
    if (err.code === 'not_claimed') return 'They need to set up their switching key first.';
    if (err.code === 'duplicate_name') return 'Another Node already has that name.';
    if (err.code === 'not_found') return 'That Node is already gone. The list has been refreshed.';
    if (err.code === 'invalid' && err.data && err.data.errors) {
      const first = Object.values(err.data.errors).find(Boolean);
      if (first) return String(first);
    }
    return fallback || errorText(err);
  }

  // Runs one request from a control. Returns the result, or undefined after showing the error
  // through `onError` (beside the control). A 403 turns the whole page into "Admins only."
  async function run(button, start, label, onError) {
    if (busyNow) return undefined;
    busyNow = true;
    try {
      return await busy(button, start(), label);
    } catch (err) {
      if (err.handled) return undefined;
      if (err.code === 'not_admin') {
        handleNotAdmin();
        return undefined;
      }
      onError(err);
      if (err.code === 'not_found') refresh();
      return undefined;
    } finally {
      busyNow = false;
    }
  }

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
        (err) => codeNoteSet(noteFor(err), 'error'));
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
        (err) => dateNoteSet(noteFor(err), 'error'));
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
    const note = h('span', { id: 'a-add-note', class: 'note', 'aria-live': 'polite' });
    const button = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Add Node');
    const noteSet = (text, tone) => setNote(note, text, tone);
    input.addEventListener('input', () => noteSet(''));
    const form = h('form', { class: 'add-form', novalidate: true, onsubmit: async (event) => {
      event.preventDefault();
      const clean = cleanName(input.value);
      if (!clean.ok) { noteSet(clean.error, 'error'); input.focus(); return; }
      const created = await run(button, () => api.post('/api/admin/people', { name: clean.value }), 'Adding...',
        (err) => { noteSet(noteFor(err), 'error'); input.focus(); });
      if (!created) return;
      if (!(await refresh())) return;
      rowNotes.set(created.id, { text: 'Added. They set their own switching key when they first sign in.', tone: 'ok' });
      drawRoster();
      const fresh = document.getElementById('a-add');
      if (fresh) { fresh.value = ''; fresh.focus(); }
    } }, input, button, note);
    return form;
  }

  // Reloads the people and redraws the band, roster and answers (not the settings, so their notes stay).
  async function refresh() {
    try {
      if (!(await reload())) return false;
      drawBand();
      drawRoster();
      drawAnswers();
      return true;
    } catch (err) {
      showLoadError(err);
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
        (err) => showNote(noteFor(err)));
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
          setRowNote(p.id, noteFor(err), err.code === 'not_found' ? 'caution' : 'error');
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
        (err) => showNote(noteFor(err)));
      if (!res) return;
      if (await refresh()) { setRowNote(p.id, p.isAdmin ? 'No longer an admin.' : 'Now an admin.', 'ok'); drawRoster(); }
    });
    const rename = h('button', { type: 'button', class: 'btn btn-small', onclick: () => { renaming = p.id; confirming = null; setRowNote(p.id); drawRoster(); } }, 'Rename');
    // An admin's key cannot be reset (the server refuses too), so the button is off and the reason sits beside it.
    const reset = h('button', {
      type: 'button', class: 'btn btn-small', disabled: p.isAdmin, 'aria-describedby': p.isAdmin ? `reset-hint-${p.id}` : null,
      onclick: () => { confirming = { id: p.id, kind: 'reset' }; renaming = null; setRowNote(p.id); drawRoster(); },
    }, 'Reset key');
    const remove = h('button', { type: 'button', class: 'btn btn-small btn-danger-line', onclick: () => { confirming = { id: p.id, kind: 'remove' }; renaming = null; setRowNote(p.id); drawRoster(); } }, 'Remove');
    return h('div', { class: 'row-actions' }, rename, toggleAdmin, reset, remove,
      p.isAdmin && h('span', { id: `reset-hint-${p.id}`, class: 'note row-note' }, RESET_ADMIN_NOTE), noteEl);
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

  // ---------- answers ----------

  function drawAnswers() {
    const rows = data.people;
    const answerCell = (p) => (p.answer === 'yes'
      ? h('span', { class: 'ans ans-yes' }, lamp('on'), 'Yes')
      : p.answer === 'no'
        ? h('span', { class: 'ans ans-no' }, lamp('off'), 'No')
        : h('span', { class: 'ans ans-none' }, lamp('wait'), 'Not answered'));
    fill(answersWrap,
      h('table', { class: 'grid-table answers' },
        h('caption', { class: 'sr-only' }, 'All answers'),
        h('thead', {}, h('tr', {},
          ['Node', 'Answer', 'Nameplate data 1', 'Nameplate data 2', 'Nameplate data 3', 'Point of delivery', 'Address', 'Note', 'Updated']
            .map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, rows.map((p) => {
          const yes = p.answer === 'yes';
          const cell = (label, value) => h('td', { 'data-label': label, class: value ? '' : 'cell-empty' }, value ? String(value) : '');
          return h('tr', {},
            h('td', { 'data-label': 'Node', class: 'cell-name' }, String(p.name)),
            h('td', { 'data-label': 'Answer' }, answerCell(p)),
            cell('Nameplate data 1', yes && p.facts[0]),
            cell('Nameplate data 2', yes && p.facts[1]),
            cell('Nameplate data 3', yes && p.facts[2]),
            cell('Point of delivery', yes && p.locker.name),
            cell('Address', yes && p.locker.address),
            cell('Note', yes && p.locker.note),
            cell('Updated', p.answer ? when(p.updatedAt, true) : ''));
        }))));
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
      h('div', { class: 'heading-row' },
        h('h1', { id: 'admin-title' }, 'Admin'),
        h('span', { class: 'note caution' }, 'The draw arrives in v1.1.')),
      h('h2', { class: 'section-title first' }, 'Settings'),
      settingsSection(),
      h('h2', { class: 'section-title' }, 'Roster'),
      addForm(),
      rosterWrap,
      h('h2', { class: 'section-title' }, 'All answers'),
      answersWrap);
    drawRoster();
    drawAnswers();
  }

  function showLoadError(err) {
    const retry = h('button', { type: 'button', class: 'btn btn-band', onclick: load }, 'Try again');
    fill(band, h('span', { class: 'readout' }, lamp('red'), errorText(err)), h('span', { class: 'band-side' }, retry));
  }

  async function load() {
    fill(band, h('span', { class: 'band-note' }, 'Reading the control room...'));
    try {
      if (await reload()) drawAll();
    } catch (err) {
      showLoadError(err);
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
