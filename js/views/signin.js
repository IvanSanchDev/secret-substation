// Sign-in and first-time key setup. A name nobody has set up yet asks for a new switching
// key (twice); a name already set up asks for its key.
import { h, fill, busy, setNote } from '../dom.js';
import { api, errorText } from '../api.js';
import { isValidKey, LIMITS } from '../limits.js';
import * as store from '../store.js';
import { lamp } from './lamp.js';

// "2026-12-02T15:45:00.000Z" -> "3:45 PM" today, or "Thu, Dec 10, 3:45 PM" on another day.
function formatUntil(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
}

export function lockedText(data) {
  const until = data && data.lockedUntil ? formatUntil(data.lockedUntil) : null;
  return until
    ? `Too many wrong keys. This name is locked until ${until}.`
    : 'Too many wrong keys. This name is locked for a while.';
}

const keyField = (id, label, setting) => h('div', { class: 'field' },
  h('label', { for: id }, label),
  h('input', {
    id,
    type: 'password',
    inputmode: 'numeric',
    pattern: '[0-9]*',
    maxlength: LIMITS.keyMax,
    autocomplete: setting ? 'off' : 'current-password',
    autocapitalize: 'off',
    spellcheck: 'false',
  }));

export function renderSignin({ note, go }) {
  let people = [];
  let loaded = false;
  let busyNow = false;

  const bandText = h('span', { class: 'readout' }, lamp('wait'), 'Reading the roster...');
  const band = h('div', { class: 'band', 'aria-live': 'polite' }, bandText);
  const select = h('select', { id: 'person', name: 'person', disabled: true, 'aria-describedby': 'signin-status' });
  const keys = h('div', { class: 'key-fields' });
  const hint = h('p', { class: 'hint' });
  const button = h('button', { type: 'submit', class: 'btn btn-primary', disabled: true }, 'Sign in');
  const status = h('span', { id: 'signin-status', class: 'note', 'aria-live': 'polite' });
  const retry = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => loadRoster() }, 'Try again');

  const show = (text, tone) => setNote(status, text, tone);
  if (note) show(note, 'caution');

  const chosen = () => people.find((p) => String(p.id) === select.value) || null;

  function drawKeys() {
    const person = chosen();
    fill(keys);
    fill(hint);
    if (!person) {
      button.disabled = true;
      button.textContent = 'Sign in';
      return;
    }
    button.disabled = false;
    if (person.claimed) {
      button.textContent = 'Sign in';
      fill(keys, keyField('key1', 'Enter your switching key', false));
      fill(hint, 'Set up already but not by you? Ask an admin to reset it.');
    } else {
      button.textContent = 'Set key and sign in';
      fill(keys,
        keyField('key1', 'Set your switching key', true),
        keyField('key2', 'Type it again', true));
      fill(hint, `Your switching key is ${LIMITS.keyMin} to ${LIMITS.keyMax} digits. It is how the grid knows it is you.`);
    }
  }

  function drawOptions(keep) {
    const options = [h('option', { value: '' }, 'Choose your name')];
    for (const p of people) options.push(h('option', { value: String(p.id) }, String(p.name)));
    fill(select, ...options);
    select.value = keep && people.some((p) => String(p.id) === keep) ? keep : '';
    drawKeys();
  }

  async function loadRoster() {
    const keep = select.value;
    retry.hidden = true;
    try {
      const data = await api.get('/api/roster');
      people = Array.isArray(data && data.people) ? data.people : [];
      loaded = true;
    } catch (err) {
      if (err.handled) return;
      fill(bandText, lamp('red'), 'Could not read the roster');
      show(errorText(err), 'error');
      retry.hidden = false;
      return;
    }
    if (!people.length) {
      fill(bandText, lamp('wait'), 'No names on the roster yet');
      show('An admin has to load the roster before anyone can sign in.', 'caution');
      return;
    }
    fill(bandText, lamp('on'), 'Pick your name to sign in');
    select.disabled = false;
    drawOptions(keep);
  }

  async function submit(event) {
    event.preventDefault();
    if (busyNow || button.disabled || !loaded) return;
    const person = chosen();
    if (!person) {
      show('Choose your name first.', 'error');
      select.focus();
      return;
    }
    const first = keys.querySelector('#key1');
    const second = keys.querySelector('#key2');
    const key = first.value;
    if (!isValidKey(key)) {
      show(`Use ${LIMITS.keyMin} to ${LIMITS.keyMax} digits for the switching key.`, 'error');
      first.focus();
      return;
    }
    if (second && second.value !== key) {
      show('The two keys do not match. Type the same key twice.', 'error');
      second.value = '';
      second.focus();
      return;
    }
    show('');
    const claiming = !person.claimed;
    busyNow = true;
    let result;
    try {
      result = await busy(button, api.post(claiming ? '/api/claim' : '/api/signin', { personId: person.id, key }),
        claiming ? 'Setting up...' : 'Signing in...');
    } catch (err) {
      busyNow = false;
      if (err.handled) return;
      await problem(err);
      return;
    }
    busyNow = false;
    store.set('token', result.token);
    store.set('personId', result.me.id);
    store.setAdmin(result.me.isAdmin);
    go('#/me');
  }

  async function problem(err) {
    const code = err.code;
    const clear = () => {
      for (const input of keys.querySelectorAll('input')) input.value = '';
      const first = keys.querySelector('input');
      if (first) first.focus();
    };
    if (code === 'wrong_key') {
      const raw = err.data ? err.data.triesLeft : null;
      const left = raw == null ? NaN : Number(raw);
      show(Number.isFinite(left)
        ? `That key does not match. ${left} ${left === 1 ? 'try' : 'tries'} left.`
        : 'That key does not match.', 'error');
      clear();
    } else if (code === 'locked') {
      show(lockedText(err.data), 'error');
      clear();
    } else if (code === 'already_claimed') {
      await loadRoster();
      show('Someone just set up that name. Enter its switching key, or ask an admin to reset it.', 'caution');
    } else if (code === 'not_claimed') {
      await loadRoster();
      show('That name has no switching key yet. Set one now.', 'caution');
    } else if (code === 'invalid') {
      show(`Use ${LIMITS.keyMin} to ${LIMITS.keyMax} digits for the switching key.`, 'error');
    } else if (code === 'not_found') {
      await loadRoster();
      show('That name is no longer on the roster. Pick again.', 'error');
    } else {
      show(errorText(err), 'error');
    }
  }

  select.addEventListener('change', () => {
    show('');
    drawKeys();
    const first = keys.querySelector('input');
    if (first) first.focus();
  });

  const root = h('section', { class: 'panel signin', 'aria-labelledby': 'signin-title' },
    band,
    h('div', { class: 'panel-body' },
      h('h1', { id: 'signin-title' }, 'Sign in'),
      h('p', { class: 'lede' }, 'Pick your name. The first time, you set a switching key of your own.'),
      h('form', { class: 'signin-form', onsubmit: submit, novalidate: true },
        h('div', { class: 'field' }, h('label', { for: 'person' }, 'Your name'), select),
        keys,
        hint,
        h('div', { class: 'action-row' }, button, status, retry))));
  loadRoster();
  return root;
}
