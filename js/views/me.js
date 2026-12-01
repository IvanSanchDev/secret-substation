// Your switchboard: answer Yes or No, enter nameplate data and a point of delivery, review it.
import { h, fill, busy, setNote } from '../dom.js';
import { api, errorText } from '../api.js';
import { cleanSignup, LIMITS } from '../limits.js';
import * as store from '../store.js';
import { lamp } from './lamp.js';
import { formatDrawDate } from './board.js';

const FACT_LABELS = ['Fun fact or something you like', 'Another fun fact or favorite', 'One more: a hobby, a treat, a wish'];
const ERROR_ORDER = ['fact1', 'fact2', 'fact3', 'lockerName', 'lockerAddress', 'lockerNote'];

export function renderMe({ go, refreshHeader }) {
  let me = null;
  let screen = 'prompt'; // prompt | confirmNo | form | summary | declined
  let busyNow = false;

  const band = h('div', { class: 'band', 'aria-live': 'polite' }, h('span', { class: 'band-note' }, 'Reading your switchboard...'));
  const body = h('div', { class: 'panel-body' });
  const root = h('section', { class: 'panel me', 'aria-labelledby': 'me-title' }, band, body);

  const open = () => me && me.phase === 'signup';

  async function signOut(button) {
    if (busyNow) return;
    busyNow = true;
    try {
      await busy(button, api.post('/api/signout'), 'Signing out...');
    } catch {
      // The token may already be gone; leaving this device is what matters.
    }
    busyNow = false;
    store.clearSession();
    go('#/signin');
  }

  function drawBand() {
    const switchBtn = h('button', { type: 'button', class: 'btn btn-band', onclick: (e) => signOut(e.currentTarget) }, 'Not you? Switch');
    fill(band,
      h('span', { class: 'readout' }, lamp(me.answer === 'yes' ? 'on' : me.answer === 'no' ? 'off' : 'wait'),
        'Signed in as ', h('strong', {}, String(me.name))),
      h('span', { class: 'band-side' }, switchBtn));
  }

  function setMe(next) {
    me = next;
    store.setAdmin(me.isAdmin);
    refreshHeader();
    drawBand();
    screen = me.answer === 'yes' ? 'summary' : me.answer === 'no' ? 'declined' : 'prompt';
    draw();
  }

  function heading(text, extra) {
    return h('div', { class: 'heading-row' }, h('h1', { id: 'me-title' }, text), extra);
  }

  // ---------- screens ----------

  function drawPrompt() {
    if (!open()) {
      fill(body, heading('Sign-up is closed'),
        h('p', { class: 'lede' }, 'The grid has been energized, so new answers are not taken any more.'));
      return;
    }
    fill(body,
      heading('Join the Secret Substation exchange?'),
      h('p', { class: 'lede' }, 'Say yes and you give a few nameplate data entries and a point of delivery. Your Secret Substation will send you an energy packet rated $25 max.'),
      h('div', { class: 'action-row' },
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => { screen = 'form'; draw(); } }, 'Yes'),
        h('button', { type: 'button', class: 'btn', onclick: () => { screen = 'confirmNo'; draw(); } }, 'No')));
  }

  function drawConfirmNo() {
    const status = h('span', { class: 'note', 'aria-live': 'polite' });
    const sure = h('button', { type: 'button', class: 'btn btn-primary' }, 'Yes, lock me out');
    sure.addEventListener('click', async () => {
      if (busyNow) return;
      busyNow = true;
      fill(status, '');
      try {
        setMe(await busy(sure, api.put('/api/me/answer', { answer: 'no' }), 'Saving...'));
      } catch (err) {
        if (err.handled) return;
        setNote(status, err.code === 'closed' ? 'Sign-up has closed, so the answer cannot change.' : errorText(err), 'error');
      } finally {
        busyNow = false;
      }
    });
    fill(body,
      heading('Are you sure?'),
      h('p', { class: 'lede' }, 'You will not take part in the exchange and no one will send you an energy packet.',
        me.answer === 'yes' && ' Your saved entries will be deleted.'),
      h('div', { class: 'action-row' },
        sure,
        h('button', { type: 'button', class: 'btn', onclick: () => { screen = me.answer === 'yes' ? 'summary' : 'prompt'; draw(); } }, 'Go back'),
        status));
  }

  function drawDeclined() {
    fill(body,
      heading('Locked out, tagged out.'),
      h('p', { class: 'lede' }, 'Thanks, and happy holidays.'),
      open() && h('p', { class: 'quiet' },
        h('button', { type: 'button', class: 'btn-link', onclick: () => { screen = 'form'; draw(); } }, 'Changed your mind?')));
  }

  function drawSummary() {
    const when = formatDrawDate(me.drawDate);
    const rows = [
      ...me.facts.map((fact, i) => [`Nameplate data ${i + 1}`, fact]),
      ['Point of delivery', me.locker.name],
      ['Locker address', me.locker.address],
      me.locker.note ? ['Note', me.locker.note] : null,
    ].filter(Boolean);
    fill(body,
      heading('You are on the exchange', h('span', { class: 'plate' }, 'Energy packets rated $25 max')),
      h('p', { class: 'connected' }, lamp('on'), `You're connected. The grid energizes ${when ? `on ${when}` : 'soon'}.`),
      h('dl', { class: 'summary' }, rows.map(([term, value]) => h('div', { class: 'summary-row' },
        h('dt', {}, term), h('dd', {}, String(value))))),
      open() && h('div', { class: 'action-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => { screen = 'form'; draw(); } }, 'Edit'),
        h('button', { type: 'button', class: 'btn-link', onclick: () => { screen = 'confirmNo'; draw(); } }, 'Change to No')));
  }

  function drawForm() {
    const fieldRefs = {};
    function field(key, label, max, value, opts = {}) {
      const input = h('input', {
        id: `f-${key}`,
        type: 'text',
        maxlength: max + 20, // a little slack so the counter can warn instead of silently cutting text
        autocomplete: 'off',
        'aria-describedby': `n-${key}`,
        ...opts,
      });
      input.value = value || '';
      const side = h('span', { id: `n-${key}`, class: 'field-note' });
      const counter = () => {
        const len = input.value.trim().length;
        const near = len >= max * 0.8;
        side.querySelector('.count-note')?.remove();
        if (near) side.append(h('span', { class: `count-note${len > max ? ' over' : ''}` }, `${len}/${max}`));
      };
      const error = h('span', { class: 'error-note' });
      side.append(error);
      input.addEventListener('input', () => {
        if (input.getAttribute('aria-invalid')) {
          input.removeAttribute('aria-invalid');
          fill(error, '');
        }
        counter();
      });
      fieldRefs[key] = { input, error };
      counter();
      return h('div', { class: 'field' }, h('div', { class: 'field-head' }, h('label', { for: `f-${key}` }, label), side), input);
    }

    function showErrors(errors) {
      let firstBad = null;
      for (const key of ERROR_ORDER) {
        const ref = fieldRefs[key];
        const message = errors[key];
        if (message) {
          ref.input.setAttribute('aria-invalid', 'true');
          fill(ref.error, String(message));
          firstBad = firstBad || ref.input;
        } else {
          ref.input.removeAttribute('aria-invalid');
          fill(ref.error, '');
        }
      }
      if (firstBad) firstBad.focus();
      // A message for a field this form does not show must not vanish.
      const unmatched = Object.keys(errors).find((key) => !ERROR_ORDER.includes(key) && errors[key]);
      return unmatched ? String(errors[unmatched]) : null;
    }

    const status = h('span', { class: 'note', 'aria-live': 'polite' });
    const save = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save');
    const existingFacts = me.answer === 'yes' ? me.facts : [];
    const existingLocker = me.answer === 'yes' ? me.locker : {};

    const facts = FACT_LABELS.map((label, i) => field(`fact${i + 1}`, label, LIMITS.factMax, existingFacts[i]));
    const lockerFields = [
      field('lockerName', 'Amazon locker name', LIMITS.lockerNameMax, existingLocker.name),
      field('lockerAddress', 'Locker address', LIMITS.lockerAddressMax, existingLocker.address),
      field('lockerNote', 'Note for your Secret Substation (optional)', LIMITS.lockerNoteMax, existingLocker.note),
    ];

    async function submit(event) {
      event.preventDefault();
      if (busyNow) return;
      const draft = {
        answer: 'yes',
        facts: [1, 2, 3].map((n) => fieldRefs[`fact${n}`].input.value),
        locker: {
          name: fieldRefs.lockerName.input.value,
          address: fieldRefs.lockerAddress.input.value,
          note: fieldRefs.lockerNote.input.value,
        },
      };
      const clean = cleanSignup(draft);
      fill(status, '');
      if (!clean.ok) {
        showErrors(clean.errors);
        setNote(status, 'Fix the marked fields to save.', 'error');
        return;
      }
      showErrors({});
      busyNow = true;
      try {
        setMe(await busy(save, api.put('/api/me/answer', clean.value), 'Saving...'));
      } catch (err) {
        if (err.handled) return;
        if (err.code === 'invalid' && err.data && err.data.errors) {
          const unmatched = showErrors(err.data.errors);
          setNote(status, unmatched || 'Fix the marked fields to save.', 'error');
        } else if (err.code === 'closed') {
          setNote(status, 'Sign-up has closed, so entries cannot change.', 'error');
        } else {
          setNote(status, errorText(err), 'error');
        }
      } finally {
        busyNow = false;
      }
    }

    const cancelTo = me.answer === 'yes' ? 'summary' : me.answer === 'no' ? 'declined' : 'prompt';
    fill(body,
      heading('Your nameplate data'),
      h('p', { class: 'lede' }, 'Three short things your Secret Substation can use to pick your energy packet, rated $25 max.'),
      h('form', { class: 'me-form', onsubmit: submit, novalidate: true },
        h('div', { class: 'fieldset' }, facts),
        h('h2', { class: 'section-title' }, 'Point of delivery'),
        h('div', { class: 'locker-grid' },
          h('div', { class: 'fieldset' }, lockerFields),
          h('aside', { class: 'reminder' },
            'Your Secret Substation, picked at random from the group, and the admins will see this locker. Packets are rated $25 max.')),
        h('div', { class: 'action-row' },
          save,
          h('button', { type: 'button', class: 'btn', onclick: () => { screen = cancelTo; draw(); } }, 'Cancel'),
          status)));
    queueMicrotask(() => fieldRefs.fact1.input.focus());
  }

  function draw() {
    ({ prompt: drawPrompt, confirmNo: drawConfirmNo, form: drawForm, summary: drawSummary, declined: drawDeclined })[screen]();
  }

  async function load() {
    fill(band, h('span', { class: 'band-note' }, 'Reading your switchboard...'));
    try {
      setMe(await api.get('/api/me'));
    } catch (err) {
      if (err.handled) return;
      const retry = h('button', { type: 'button', class: 'btn btn-band', onclick: load }, 'Try again');
      fill(band, h('span', { class: 'readout' }, lamp('red'), errorText(err)), h('span', { class: 'band-side' }, retry));
    }
  }

  fill(body, heading('Your switchboard'));
  load();
  return root;
}
