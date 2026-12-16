// Your switchboard: answer Yes or No, enter nameplate data and a point of delivery, review it.
// After the draw: the Santa half and the Node half (views/packets.js), and your entries.
import { h, fill, setNote } from '../dom.js?v=2.0';
import { api } from '../api.js?v=2.0';
import { MESSAGES } from '../messages.js?v=2.0';
import { makeRunner } from '../runner.js?v=2.0';
import { cleanSignup, LIMITS, plateWords, giftDollars } from '../limits.js?v=2.0';
import * as store from '../store.js?v=2.0';
import { formatDrawDate } from '../dates.js?v=2.0';
import { lamp } from './lamp.js?v=2.0';
import { loadErrorBand } from './band.js?v=2.0';
import { textField, markErrors, formErrorText } from './fields.js?v=2.0';
import { lockerMapUrl, lockerSearchUrl } from '../lockermap.js?v=2.0';
import { renderSending, renderReceiving, renderCovering } from './packets.js?v=2.0';

const FACT_LABELS = ['Fun fact or something you like', 'Another fun fact or favorite', 'One more: a hobby, a treat, a wish'];

export function renderMe({ go, refreshHeader }) {
  let me = null;
  let screen = 'prompt'; // prompt | confirmNo | form | summary | declined | switchboard
  // One runner for the screen. onStale: the draw was done or undone or sign-up closed while the
  // page was open, so the whole switchboard loads again instead of keeping a stale screen with
  // an error under it.
  const run = makeRunner({ onStale: load });

  const band = h('div', { class: 'band', 'aria-live': 'polite' }, h('span', { class: 'band-note' }, 'Reading your switchboard...'));
  const body = h('div', { class: 'panel-body' });
  const root = h('section', { class: 'panel me', 'aria-labelledby': 'me-title' }, band, body);

  // In the draw: the grid is energized and this person sends or receives a packet.
  const inDraw = (view) => Boolean(view && view.phase === 'drawn' && (view.sending || view.receiving));
  // Yes and No are open during sign-up, and after the draw to anyone not in the loop (a late
  // joiner says Yes, then an admin wires them in).
  const open = () => Boolean(me) && (me.phase === 'signup' || (me.phase === 'drawn' && !inDraw(me)));
  const energized = () => Boolean(me) && me.phase === 'drawn';

  async function signOut(button) {
    const res = await run(button, async () => {
      try {
        await api.post('/api/signout');
      } catch {
        // The token may already be gone; leaving this device is what matters.
      }
    }, { label: 'Signing out...' });
    if (res.skipped) return; // a request from this screen was already running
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

  // `coverNote`: shown in "Nodes you cover" after this redraw (a Node was handed back meanwhile,
  // or the Project Sponsor claimed a gift there); any other redraw clears it. `sponsorNote`: shown
  // once in the Project Sponsor box after this redraw (why the switchboard was read again: the request
  // moved on meanwhile).
  let coverNote = '';
  let sponsorNote = '';
  function setMe(next, note = '', sponsorNext = '') {
    me = next;
    coverNote = note;
    sponsorNote = sponsorNext;
    store.saveSession({ me });
    // A member's view has no sponsorWaiting: read as 0 (the Admin button is hidden for them anyway).
    refreshHeader({ unread: me.chatUnread, sponsorWaiting: me.sponsorWaiting ?? 0 });
    drawBand();
    screen = homeScreen();
    draw();
  }

  // The screen a person comes back to: their switchboard when in the loop, else the sign-up screens.
  function homeScreen() {
    if (inDraw(me)) return 'switchboard';
    return me.answer === 'yes' ? 'summary' : me.answer === 'no' ? 'declined' : 'prompt';
  }

  // A half (or a Node they cover) changed its packet: keep the fresh view without redrawing (so
  // text typed in another part stays). If the person joined or left the draw, or the Nodes they
  // cover changed (another admin handed one back between the save and its fresh read), the whole
  // screen redraws, with a note in "Nodes you cover" when one is gone.
  const coveredIds = (view) => (Array.isArray(view && view.covering) ? view.covering : []).map((c) => c.nodeId);
  function packetChanged(next) {
    if (!next) return;
    const was = coveredIds(me);
    const now = coveredIds(next);
    const lost = was.some((id) => !now.includes(id));
    if (inDraw(next) !== inDraw(me) || lost || now.some((id) => !was.includes(id))) {
      setMe(next, lost ? MESSAGES.not_covering : '');
      return;
    }
    me = next;
    drawBand();
  }

  // An admin's "Nodes you cover" (also when the last one just went, to say so), or nothing.
  function coveringSection() {
    return coveredIds(me).length || coverNote
      ? renderCovering(me, { onChange: packetChanged, run, reload: (note) => load(null, '', note), note: coverNote })
      : null;
  }

  // How much a packet may cost, for the sign-up texts: the gift limit an admin set (from
  // /api/me), else $25.
  function packetLimit() {
    return `rated $${giftDollars(me.giftLimit)} max`;
  }

  function heading(text, extra) {
    return h('div', { class: 'heading-row' }, h('h1', { id: 'me-title' }, text), extra);
  }

  // ---------- screens ----------

  function drawPrompt() {
    fill(body,
      heading('Join the Secret Substation exchange?'),
      h('p', { class: 'lede' }, `Say yes and you give a few nameplate data entries and a point of delivery. Your Secret Substation will send you an energy packet ${packetLimit()}.`,
        energized() && ' The grid is already energized. Say Yes and an admin can wire you in.'),
      h('div', { class: 'action-row' },
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => { screen = 'form'; draw(); } }, 'Yes'),
        h('button', { type: 'button', class: 'btn', onclick: () => { screen = 'confirmNo'; draw(); } }, 'No')));
  }

  function drawConfirmNo() {
    const status = h('span', { class: 'note', 'aria-live': 'polite' });
    const sure = h('button', { type: 'button', class: 'btn btn-primary' }, 'Yes, lock me out');
    sure.addEventListener('click', async () => {
      const res = await run(sure, () => api.put('/api/me/answer', { answer: 'no' }), { label: 'Saving...', note: status });
      if (res.ok) setMe(res.value);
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

  // Your own entries: nameplate data, email (only you and the admins see it) and point of delivery.
  function entriesList() {
    const emailValue = me.email
      ? [h('span', {}, me.email), ' ', h('span', { class: 'note' }, 'Only you and the admins see it.')]
      : h('span', { class: 'muted' }, 'Not set');
    const rows = [
      ...me.facts.map((fact, i) => [`Nameplate data ${i + 1}`, fact]),
      ['Email (for reminders)', emailValue],
      ['Point of delivery', me.locker.name],
      ['Locker address', me.locker.address],
      me.locker.note ? ['Note', me.locker.note] : null,
    ].filter(Boolean);
    return h('dl', { class: 'summary' }, rows.map(([term, value]) => h('div', { class: 'summary-row' },
      h('dt', {}, term), h('dd', {}, value))));
  }

  function drawSummary() {
    const when = formatDrawDate(me.drawDate);
    fill(body,
      heading('You are on the exchange',
        h('span', { class: 'plate' }, plateWords(me.giftLimit, { plural: true }))),
      h('p', { class: 'connected' }, lamp('on'), energized()
        ? "You're connected. The grid is already energized, so an admin will wire you in."
        : `You're connected. The grid energizes ${when ? `on ${when}` : 'soon'}.`),
      entriesList(),
      open() && h('div', { class: 'action-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => { screen = 'form'; draw(); } }, 'Edit'),
        h('button', { type: 'button', class: 'btn-link', onclick: () => { screen = 'confirmNo'; draw(); } }, 'Change to No')));
  }

  // After the draw: what you send, what is coming to you, and your own entries (Edit keeps Yes;
  // there is no No any more).
  function drawSwitchboard() {
    const opts = { onChange: packetChanged, run };
    const said = sponsorNote;
    sponsorNote = '';
    const sendingHalf = me.sending
      ? renderSending(me, { ...opts, reload: (note) => load(null, note), sponsorNote: said })
      : null;
    const receivingHalf = me.receiving ? renderReceiving(me, opts) : null;
    const entries = h('div', { class: 'entries' },
      h('h3', { class: 'entries-title' }, 'Your entries'),
      entriesList(),
      h('div', { class: 'action-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => { screen = 'form'; draw(); } }, 'Edit'),
        h('span', { class: 'note' }, 'Your Secret Substation sees what you change, with its date.')));
    (receivingHalf || sendingHalf).append(entries);
    fill(body, heading('Your switchboard'), h('div', { class: 'halves' }, sendingHalf, receivingHalf), coveringSection());
  }

  function drawForm() {
    const status = h('span', { class: 'note', 'aria-live': 'polite' });
    const save = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save');
    const existingFacts = me.answer === 'yes' ? me.facts : [];
    const existingLocker = me.answer === 'yes' ? me.locker : {};

    // The address sits with the nameplate data (it is the person's own, shown only to them and admins).
    // Ids f-<key>; the keys are the Worker's error keys, in the order the form shows them.
    const field = (key, label, max, value) => textField({ id: `f-${key}`, label, max, value });
    const fields = {
      fact1: field('fact1', FACT_LABELS[0], LIMITS.factMax, existingFacts[0]),
      fact2: field('fact2', FACT_LABELS[1], LIMITS.factMax, existingFacts[1]),
      fact3: field('fact3', FACT_LABELS[2], LIMITS.factMax, existingFacts[2]),
      email: textField({
        id: 'f-email', label: 'Email (for reminders)', hint: 'Only you and the admins see it.', max: LIMITS.emailMax, value: me.email,
        attrs: { inputmode: 'email', autocomplete: 'email', autocapitalize: 'off', spellcheck: 'false', placeholder: 'name@example.com' },
      }),
      lockerName: field('lockerName', 'Amazon locker name', LIMITS.lockerNameMax, existingLocker.name),
      lockerAddress: field('lockerAddress', 'Locker address', LIMITS.lockerAddressMax, existingLocker.address),
      lockerNote: field('lockerNote', 'Note for your Secret Substation (optional)', LIMITS.lockerNoteMax, existingLocker.note),
    };
    const nameplateFields = [fields.fact1.el, fields.fact2.el, fields.fact3.el, fields.email.el];
    const lockerFields = [fields.lockerName.el, fields.lockerAddress.el, fields.lockerNote.el];

    // The locker finder: a map of Amazon Lockers near a city or ZIP, and a link to the full
    // search in Google Maps (the map pins one place only). Both are made on the first press, so
    // nothing loads from Google before the person asks; later presses move them.
    const place = textField({ id: 'f-mapq', label: 'Find a locker near (city or ZIP)', value: existingLocker.address });
    const mapSlot = h('div', { class: 'locker-map-slot' });
    const finderNote = h('span', { class: 'note' }, 'Copy the locker\'s name and address into the fields.');
    let map = null;
    let searchLink = null;
    function showLockers() {
      const where = place.control.value.trim();
      const src = lockerMapUrl(where);
      if (!src) {
        place.setError('Type a city or ZIP first.');
        place.control.focus();
        return;
      }
      place.setError('');
      const title = `Map of Amazon Lockers near ${where}`;
      const href = lockerSearchUrl(where);
      if (map) {
        map.setAttribute('src', src);
        map.setAttribute('title', title);
        searchLink.setAttribute('href', href);
      } else {
        map = h('iframe', { class: 'locker-map', src, title, referrerpolicy: 'no-referrer', loading: 'lazy' });
        mapSlot.append(map);
        searchLink = h('a', { class: 'locker-search', href, target: '_blank', rel: 'noopener noreferrer' },
          'Open the full search in Google Maps');
        finderNote.append(' ', searchLink);
      }
    }
    // Enter in the box shows the map instead of saving the form (but not the Enter that
    // confirms an input method composition).
    place.control.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      showLockers();
    });
    const finder = h('div', { class: 'locker-finder' },
      place.el,
      h('div', { class: 'action-row' },
        h('button', { type: 'button', class: 'btn', onclick: showLockers }, 'Show lockers'),
        finderNote),
      mapSlot);

    async function submit(event) {
      event.preventDefault();
      const draft = {
        answer: 'yes',
        facts: [fields.fact1, fields.fact2, fields.fact3].map((f) => f.control.value),
        email: fields.email.control.value,
        locker: {
          name: fields.lockerName.control.value,
          address: fields.lockerAddress.control.value,
          note: fields.lockerNote.control.value,
        },
      };
      const clean = cleanSignup(draft, { email: true });
      fill(status, '');
      if (!clean.ok) {
        markErrors(fields, clean.errors);
        setNote(status, 'Fix the marked fields to save.', 'error');
        return;
      }
      markErrors(fields, {});
      const res = await run(save, () => api.put('/api/me/answer', clean.value), {
        label: 'Saving...',
        note: status,
        onError: (err) => setNote(status, formErrorText(fields, err), 'error'),
      });
      if (res.ok) setMe(res.value);
    }

    const cancelTo = homeScreen();
    fill(body,
      heading('Your nameplate data'),
      h('p', { class: 'lede' }, `Three short things your Secret Substation can use to pick your energy packet, ${packetLimit()}.`,
        inDraw(me) && ' Your Secret Substation sees any change, marked with its date.'),
      h('form', { class: 'me-form', onsubmit: submit, novalidate: true },
        h('div', { class: 'fieldset' }, nameplateFields),
        h('h2', { class: 'section-title' }, 'Point of delivery'),
        h('div', { class: 'locker-grid' },
          h('div', { class: 'fieldset' }, lockerFields),
          h('div', { class: 'locker-side' },
            h('aside', { class: 'reminder' },
              'Your Secret Substation, picked at random from the group, and the admins will see this locker. ',
              `Packets are ${packetLimit()}.`),
            finder)),
        h('div', { class: 'action-row' },
          save,
          h('button', { type: 'button', class: 'btn', onclick: () => { screen = cancelTo; draw(); } }, 'Cancel'),
          status)));
    queueMicrotask(() => fields.fact1.control.focus());
  }

  // Outside the loop, an admin who covers Nodes finds them under the sign-up screens (not under
  // the Yes form, which has its own Save; Claude's call).
  function draw() {
    const covers = screen !== 'switchboard' && screen !== 'form' ? coveringSection() : null;
    root.classList.toggle('me-wide', screen === 'switchboard' || Boolean(covers));
    ({
      prompt: drawPrompt, confirmNo: drawConfirmNo, form: drawForm, summary: drawSummary, declined: drawDeclined,
      switchboard: drawSwitchboard,
    })[screen]();
    if (covers) body.append(covers);
  }

  // Reads the switchboard again (also the runner's onStale, which passes the error first).
  // `note`: words for the Project Sponsor box once it is drawn again; `forCover`: words for "Nodes
  // you cover".
  async function load(_err, note = '', forCover = '') {
    fill(band, h('span', { class: 'band-note' }, 'Reading your switchboard...'));
    try {
      setMe(await api.get('/api/me'), forCover, note);
    } catch (err) {
      if (!err.handled) loadErrorBand(band, err, load);
    }
  }

  fill(body, heading('Your switchboard'));
  load();
  return root;
}
