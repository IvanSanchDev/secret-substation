// Sign-in and first-time key setup. A name nobody has set up yet asks for a new switching
// key (twice); a name already set up asks for its key.
import { h, fill, setNote } from '../dom.js';
import { api } from '../api.js';
import { messageFor } from '../messages.js';
import { makeRunner } from '../runner.js';
import { isValidKey, LIMITS } from '../limits.js';
import * as store from '../store.js';
import { lamp } from './lamp.js';

const KEY_RULE = `Use ${LIMITS.keyMin} to ${LIMITS.keyMax} digits for the switching key.`;

// How each refusal is shown: its tone, and whether the roster is read again or the keys cleared.
const PROBLEMS = {
  wrong_key: { tone: 'error', clear: true },
  locked: { tone: 'error', clear: true },
  already_claimed: { tone: 'caution', reload: true },
  not_claimed: { tone: 'caution', reload: true },
  not_found: { tone: 'error', reload: true },
};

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
  const run = makeRunner();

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
    const res = await run(null, () => api.get('/api/roster'), { onError: (err) => {
      fill(bandText, lamp('red'), 'Could not read the roster');
      show(messageFor(err), 'error');
      retry.hidden = false;
    } });
    if (!res || res.error) return;
    const data = res.value;
    people = Array.isArray(data && data.people) ? data.people : [];
    loaded = true;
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
    if (button.disabled || !loaded) return;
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
      show(KEY_RULE, 'error');
      first.focus();
      return;
    }
    if (second && second.value !== key) {
      show('The two keys do not match. Type the same key twice.', 'error');
      second.value = '';
      second.focus();
      return;
    }
    const claiming = !person.claimed;
    const res = await run(button, () => api.post(claiming ? '/api/claim' : '/api/signin', { personId: person.id, key }), {
      label: claiming ? 'Setting up...' : 'Signing in...',
      note: status,
      onError: problem,
    });
    if (!res || res.error) return; // skipped (a request from this screen was running), or shown by problem()
    const result = res.value;
    store.set('token', result.token);
    store.set('personId', result.me.id);
    store.setAdmin(result.me.isAdmin);
    store.set('name', result.me.name);
    go('#/me');
  }

  async function problem(err) {
    const how = PROBLEMS[err.code] || { tone: 'error' };
    if (how.reload) await loadRoster();
    // A refused key (no field messages) is the one invalid a sign-in can meet.
    show(messageFor(err, err.code === 'invalid' ? KEY_RULE : undefined), how.tone);
    if (how.clear) {
      for (const input of keys.querySelectorAll('input')) input.value = '';
      const first = keys.querySelector('input');
      if (first) first.focus();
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
