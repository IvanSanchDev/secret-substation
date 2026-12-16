// The Santa's Project Sponsor box (v2.0), under their packet on the switchboard: send the admins an
// Amazon link for the Node's gift, change it or withdraw it until an admin claims it, then ask to
// take the project back (with an optional note) until it is bought, and see where it stands (spec
// 2, 3, 9, 12 and 13). Only the Santa half shows it, after Reveal; never a Node.
import { h, fill, setNote, focusFirst } from '../dom.js?v=2.0';
import { api } from '../api.js?v=2.0';
import { makeRunner } from '../runner.js?v=2.0';
import { cleanSponsor, cleanShortNote, isAmazonUrl, LIMITS } from '../limits.js?v=2.0';
import { formatNumericDate } from '../dates.js?v=2.0';
import { lamp } from './lamp.js?v=2.0';
import { textField, markErrors, confirmRow, formErrorText, cleanNoteField } from './fields.js?v=2.0';

export const SPONSOR_LINE = 'The admins cover the cost: send them an Amazon link and they buy and ship it to your Node. Optional.';

// What the Santa sees in each state: the lamp and the words. The stored `buying` reads Claimed.
const STATES = {
  waiting: ['wait', 'Sent to the Project Sponsor'],
  sent_back: ['red', 'Sent back by the Project Sponsor'],
  buying: ['yellow', 'Claimed by the Project Sponsor'],
  bought: ['on', 'Bought by the Project Sponsor'],
};

// What became of this Santa's ask to take back a Claimed project (`removal` 'asked' and 'kept').
const ASK_LABEL = 'Ask to take back the project';
const ASKED = 'You asked to take back the project. Waiting for the Project Sponsor.';
const KEPT = 'The Project Sponsor is keeping the sponsorship.';

// Where the focus goes after an answer about a removal: the state's first button, else the link
// field, else (nothing left to press) the state itself.
const AFTER_REMOVAL = ['.sponsor-actions .btn', '#sp-url', '.sponsor-state'];

// The request in a view from `/api/me` (its `sending.sponsor`), or null for none.
const sponsorOf = (view) => (view && view.sending ? view.sending.sponsor ?? null : null);

// How many characters of a link the admin cards show (`short`): the rest is cut with "...".
const SHORT_LINK = 60;

// A request's link: a link that opens in a new tab only when it passes the Amazon rule, else the
// plain text (a link stored by an older rule, or anything odd, is never made clickable). With
// `short` (the admin cards) the words drop "https://" and are cut to SHORT_LINK characters; the
// href and the tooltip keep the whole link.
export function sponsorLink(url, { short = false } = {}) {
  const text = typeof url === 'string' ? url.trim() : '';
  let shown = text;
  if (short) {
    shown = text.replace(/^https:\/\//i, '');
    if (shown.length > SHORT_LINK) shown = `${shown.slice(0, SHORT_LINK - 3)}...`;
  }
  const title = shown === text ? null : text;
  return isAmazonUrl(text)
    ? h('a', { class: 'sponsor-link', href: text, target: '_blank', rel: 'noopener noreferrer', title }, shown)
    : h('span', { class: 'sponsor-link', title }, shown);
}

// `sponsor`: the request from `/api/me` `sending.sponsor` (null for none). `onView(view)` gets the
// view each request answers; it returns false when this box is gone from the screen (the screen
// redraws then). `onStale(err)`: what a stale 409 (buying, bought, sponsor_not_claimed) does, else the runner's own.
// `note`: words to show beside the heading at first (after a reload, why it happened).
export function renderSponsorBox({ sponsor = null, run = makeRunner(), onView = () => true, onStale, note = '' } = {}) {
  let current = sponsor;
  let editing = false; // Waiting: Change opened the fields
  const stale = onStale ? { onStale } : {};
  const headNote = h('span', { class: 'note', 'aria-live': 'polite' });
  if (note) setNote(headNote, note, 'caution');
  const head = h('div', { class: 'sub-head' }, h('h4', { class: 'sub-title', id: 'sponsor-title' }, 'Project Sponsor'), headNote);
  const root = h('section', { class: 'sponsor-box', 'aria-labelledby': 'sponsor-title' });

  // A fresh view from this box's own request: hand it on, then show the request as it is now.
  function took(view, said, focus, tone = 'ok') {
    if (onView(view) === false) return;
    current = sponsorOf(view);
    editing = false;
    draw();
    setNote(headNote, said, tone);
    focusFirst(root, ...focus);
  }

  // The answer to Ask to take back or Cancel my ask. Both are a 200 with the view as it is now, and an
  // admin may have answered first, so `said` shows only while the request is still Claimed with
  // `removal` as this press left it; a request gone meanwhile says so, anything else speaks for itself.
  function tookRemoval(view, removal, said) {
    const now = sponsorOf(view);
    if (!now) took(view, 'That request is gone. Here it is as it is now.', AFTER_REMOVAL, 'caution');
    else took(view, now.state === 'buying' && (now.removal ?? null) === removal ? said : '', AFTER_REMOVAL);
  }

  function stateLine() {
    const [kind, words] = STATES[current.state] || ['off', 'With the Project Sponsor'];
    const sent = formatNumericDate(current.sentAt);
    return h('p', { class: 'sponsor-state', tabindex: '-1' },
      h('span', { class: 'readout' }, lamp(kind), h('strong', {}, words)),
      sent && h('span', { class: 'note' }, `Sent ${sent}`));
  }

  function details() {
    return h('dl', { class: 'summary' },
      h('div', { class: 'summary-row' }, h('dt', {}, 'Amazon link'), h('dd', {}, sponsorLink(current.url))),
      current.note && h('div', { class: 'summary-row' }, h('dt', {}, 'Note'), h('dd', {}, String(current.note))));
  }

  // A button that asks first in place of its row (Cancel puts the row back, so typed text stays).
  // `noteField()`, when given, makes an optional note box for the confirm row (cleanShortNote: a
  // note too long is marked there and nothing is sent). `request(note)` sends it with that note
  // (null without one); `done(view)` takes the answer.
  function askingButton(getRow, { label, question, yesLabel, busy, request, done, noteField = null }) {
    const button = h('button', { type: 'button', class: 'btn' }, label);
    button.addEventListener('click', () => {
      const row = getRow();
      const said = h('span', { class: 'note row-note', 'aria-live': 'polite' });
      const yes = h('button', { type: 'button', class: 'btn btn-primary' }, yesLabel);
      const cancel = h('button', { type: 'button', class: 'btn' }, 'Cancel');
      const field = noteField ? noteField() : null;
      const ask = confirmRow({ question, yes, cancel, note: said, className: 'sponsor-confirm', field: field && field.el });
      cancel.addEventListener('click', () => {
        ask.replaceWith(row);
        button.focus();
      });
      yes.addEventListener('click', async () => {
        let note = null;
        if (field) {
          const read = cleanNoteField(field, cleanShortNote);
          if (!read.ok) return;
          note = read.value;
        }
        const res = await run(yes, () => request(note), { label: busy, note: said, ...stale });
        if (res.ok) done(res.value);
      });
      row.replaceWith(ask);
      cancel.focus();
    });
    return button;
  }

  const withdrawButton = (getRow) => askingButton(getRow, {
    label: 'Withdraw',
    question: 'Withdraw your request? The admins will not buy it.',
    yesLabel: 'Yes, withdraw',
    busy: 'Withdrawing...',
    request: () => api.del('/api/me/sponsor'),
    done: (view) => took(view, 'Withdrawn.', ['#sp-url']),
  });

  // Claimed, with no open ask (never asked, or an admin kept it): an admin answers, so nothing
  // changes at once. The note box goes with the ask to the admins' card.
  function askRow() {
    const row = h('div', { class: 'action-row sponsor-actions' }, askingButton(() => row, {
      label: ASK_LABEL,
      question: 'Ask the Project Sponsor to give the project back to you? It stays claimed until an admin answers.',
      yesLabel: 'Yes, ask',
      busy: 'Asking...',
      noteField: () => textField({
        id: 'sp-ask-note', label: 'Note for the admins (optional)', max: LIMITS.sponsorReasonMax, tag: 'textarea', attrs: { rows: 2 },
      }),
      request: (note) => api.post('/api/me/sponsor/ask-remove', note ? { note } : {}),
      done: (view) => tookRemoval(view, 'asked', ''),
    }));
    return row;
  }

  // Claimed, with this Santa's ask open: cancelling it changes nothing else, so it does not ask first.
  function askedRow() {
    const said = h('span', { class: 'note', 'aria-live': 'polite' });
    const back = h('button', { type: 'button', class: 'btn', 'aria-describedby': 'sponsor-asked' }, 'Cancel my ask');
    back.addEventListener('click', async () => {
      const res = await run(back, () => api.del('/api/me/sponsor/ask-remove'), { label: 'Cancelling...', note: said, ...stale });
      if (res.ok) tookRemoval(res.value, null, 'Ask cancelled.');
    });
    return h('div', { class: 'action-row sponsor-actions' }, back, h('span', { id: 'sponsor-asked', class: 'note' }, ASKED), said);
  }

  // What the Santa can do about a Claimed request: ask, or cancel their open ask. After Keep
  // Sponsorship the words and the admin's note show, and the Santa may ask again (spec 13). A
  // missing `removal` (an older Worker) is none.
  function removalRow() {
    if (current.removal === 'asked') return askedRow();
    if (current.removal !== 'kept') return askRow();
    return [
      h('p', { class: 'note caution sponsor-kept' }, KEPT),
      current.keptNote ? h('p', { class: 'sponsor-kept-note' }, `Note: ${current.keptNote}`) : null,
      askRow(),
    ];
  }

  // The link and note fields, filled with the request's when there is one. `submitLabel` is Send
  // or Send again; `extra` are the buttons after it (Withdraw or Cancel).
  function form(submitLabel, extra) {
    const url = textField({
      id: 'sp-url', label: 'Amazon link', max: LIMITS.sponsorUrlMax, value: current ? current.url : '',
      attrs: { inputmode: 'url', spellcheck: 'false', autocapitalize: 'off', placeholder: 'https://www.amazon.com/...' },
    });
    const noteField = textField({
      id: 'sp-note', label: 'Note for the admins (optional)', max: LIMITS.sponsorNoteMax, value: current ? current.note : '',
      tag: 'textarea', attrs: { rows: 2, placeholder: 'Size, color and the like' },
    });
    const fields = { url, note: noteField };
    const said = h('span', { class: 'note', 'aria-live': 'polite' });
    const send = h('button', { type: 'submit', class: 'btn btn-primary' }, submitLabel);
    async function submit(event) {
      event.preventDefault();
      // While Withdraw asks first in place of the row (Sent back), Enter in the link field sends nothing.
      if (!row.parentNode) return;
      const clean = cleanSponsor({ url: url.control.value, note: noteField.control.value });
      if (!clean.ok) {
        markErrors(fields, clean.errors);
        setNote(said, 'Fix the marked fields to send.', 'error');
        return;
      }
      markErrors(fields, {});
      const res = await run(send, () => api.put('/api/me/sponsor', clean.value), {
        label: 'Sending...',
        note: said,
        onError: (err) => setNote(said, formErrorText(fields, err), 'error'),
        ...stale,
      });
      if (res.ok) took(res.value, 'Sent. The admins see it on their Project Sponsor tab.', ['.sponsor-actions .btn']);
    }
    const row = h('div', { class: 'action-row' }, send, extra(() => row), said);
    return h('form', { class: 'sponsor-form', onsubmit: submit, novalidate: true },
      h('div', { class: 'fieldset' }, url.el, noteField.el),
      row);
  }

  function draw() {
    const state = current ? current.state : null;
    let content;
    if (!current) {
      content = [h('p', { class: 'lede' }, SPONSOR_LINE), form('Send', () => null)];
    } else if (state === 'sent_back') {
      content = [
        stateLine(),
        current.reason && h('p', { class: 'note error sponsor-reason' }, `Reason: ${current.reason}`),
        form('Send again', withdrawButton),
      ];
    } else if (state === 'waiting' && editing) {
      const cancel = () => h('button', { type: 'button', class: 'btn', onclick: () => {
        editing = false;
        draw();
        focusFirst(root, '.sponsor-actions .btn');
      } }, 'Cancel');
      content = [stateLine(), form('Send again', cancel)];
    } else if (state === 'waiting') {
      const change = h('button', { type: 'button', class: 'btn', onclick: () => {
        editing = true;
        setNote(headNote, '');
        draw();
        focusFirst(root, '#sp-url');
      } }, 'Change');
      const row = h('div', { class: 'action-row sponsor-actions' }, change, withdrawButton(() => row));
      content = [stateLine(), details(), row];
    } else if (state === 'buying') {
      content = [stateLine(), details(), removalRow()];
    } else {
      // Bought: nothing here changes it.
      content = [stateLine(), details()];
    }
    fill(root, head, content);
  }

  draw();
  return root;
}
