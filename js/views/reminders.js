// The admin page's Email Reminders tab: three sections, always in this order (Still Generating,
// Unread Chats, Not Answered Yet). Each has its heading with a gray count, the Subject and
// Message boxes with Save, Reset to default and a note beside them, the send buttons (Open in
// Outlook, Copy addresses, Copy message) and the recipients table. The app sends nothing itself:
// Open in Outlook is a mail link with the recipients in Bcc, built from the boxes as they are.
import { h, fill, setNote, focusFirst } from '../dom.js?v=1.7';
import { api } from '../api.js?v=1.7';
import { messageFor } from '../messages.js?v=1.7';
import { LIMITS, REMINDER_KEYS, cleanReminder } from '../limits.js?v=1.7';
import { MAILTO_MAX, reminderLists, usableAddresses, mailtoFor } from '../reminders.js?v=1.7';
import { textField, confirmRow, copyText } from './fields.js?v=1.7';

// The link people get in a reminder: this page's own address.
const pageUrl = () => {
  const loc = globalThis.location;
  return loc ? `${loc.origin ?? ''}${loc.pathname ?? ''}` : '';
};

const TOO_LONG = 'Too long for a mail link, so this copies the addresses. Paste them into Bcc.';

// "3 people, 1 without an email"; an empty list says why instead.
function countText(list) {
  const n = list.people.length;
  if (!n) return list.emptyText;
  const without = list.people.filter((p) => p.address !== 'ok').length;
  return `${n === 1 ? '1 person' : `${n} people`}${without ? `, ${without} without an email` : ''}`;
}

// The recipients: a missing or bad address is said in words and marked red (no reminder for them).
function peopleTable(list) {
  const email = (p) => (p.address === 'missing' ? 'No email' : p.address === 'invalid' ? `${p.email} (not valid)` : p.email);
  return h('div', { class: 'rem-people-wrap' },
    h('table', { class: 'grid-table rem-people' },
      h('caption', { class: 'sr-only' }, `${list.label} recipients`),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Name'), h('th', { scope: 'col' }, 'Email'))),
      h('tbody', {}, list.people.map((p) => h('tr', { class: p.address === 'ok' ? null : 'rem-bad' },
        h('td', { 'data-label': 'Name', class: 'cell-name' }, p.name),
        h('td', { 'data-label': 'Email' }, h('span', { class: 'rem-email' }, email(p))))))));
}

// `data` is the admin state (its `reminders` is updated here after a save or reset); `drafts`
// (key -> { subject, body }) holds unsaved typing and is owned by the admin page, so it outlives
// this tab's redraws; `run` is the admin page's runner. `siteUrl` overrides the page's address.
// A save or reset redraws only its own section, so the other sections keep their typing and notes.
export function renderReminders({ data, drafts, run, siteUrl }) {
  const url = siteUrl ?? pageUrl();
  const listOf = (key) => reminderLists(data, url).find((l) => l.key === key);

  function section(key, wrap, state = {}) {
    const list = listOf(key);
    const draft = drafts.get(key);
    const subject = textField({ id: `rem-${key}-subject`, label: 'Subject', max: LIMITS.reminderSubjectMax, value: draft ? draft.subject : list.subject });
    const message = textField({ id: `rem-${key}-body`, label: 'Message', max: LIMITS.reminderBodyMax, tag: 'textarea', attrs: { rows: 6 }, value: draft ? draft.body : list.body });
    const idle = list.saved ? 'Edited by an admin.' : 'Default text.';
    const note = h('span', { id: `rem-${key}-note`, class: 'note', 'aria-live': 'polite' });
    // While the reset confirm shows, the note is empty until there is a result to show.
    if (state.note) setNote(note, state.note.text, state.note.tone);
    else if (!state.confirming) setNote(note, idle);
    const redraw = (next) => fill(wrap, section(key, wrap, next));
    const setSaved = (v) => { data.reminders = { ...data.reminders, [key]: v }; };
    // A 404 here is not about a roster name, so it reads as the general message.
    const failText = (err) => messageFor(err.code === 'not_found' ? null : err);

    // The send buttons follow the boxes as they are typed.
    const addresses = usableAddresses(list);
    const sendNote = h('span', { class: 'note', 'aria-live': 'polite' });
    const longNote = h('span', { class: 'note' });
    const fallback = h('input', { type: 'text', readonly: '', 'aria-label': `${list.label} addresses`, class: 'rem-copy', hidden: '' });
    fallback.value = addresses.join('; ');
    const copyAddresses = () => copyText({ text: fallback.value, input: fallback, note: sendNote, selected: 'The addresses are selected' });
    const copyMessage = () => copyText({ text: message.control.value, input: message.control, note: sendNote, selected: 'The message is selected' });
    const mainSlot = h('span', { class: 'rem-main' });
    function sync() {
      const href = addresses.length ? mailtoFor({ bcc: addresses, subject: subject.control.value, body: message.control.value }) : '';
      const tooLong = href.length > MAILTO_MAX;
      fill(mainSlot, href && !tooLong
        ? h('a', { class: 'btn btn-small btn-primary', href, 'data-main': '' }, 'Open in Outlook')
        : h('button', { type: 'button', class: 'btn btn-small btn-primary', 'data-main': '', disabled: !href, onclick: copyAddresses }, 'Open in Outlook'));
      fill(longNote, tooLong ? TOO_LONG : '');
    }
    sync();
    for (const field of [subject, message]) {
      field.control.addEventListener('input', () => {
        drafts.set(key, { subject: subject.control.value, body: message.control.value });
        // A save's result or an error is about the old text (the confirm keeps its note empty).
        if (note.textContent && note.textContent !== idle) setNote(note, state.confirming ? '' : idle);
        sync();
      });
    }
    const nobody = !list.people.length;
    const send = h('div', { class: 'action-row rem-send' },
      mainSlot,
      h('button', { type: 'button', class: 'btn btn-small', disabled: !addresses.length, onclick: copyAddresses }, 'Copy addresses'),
      h('button', { type: 'button', class: 'btn btn-small', disabled: nobody, onclick: copyMessage }, 'Copy message'),
      longNote, sendNote, fallback);

    const save = h('button', { type: 'button', class: 'btn btn-primary btn-small', 'data-k': 'save' }, 'Save');
    const showError = (text, field) => {
      setNote(note, text, 'error');
      if (field) {
        field.setError(text);
        field.control.focus();
      }
    };
    save.addEventListener('click', async () => {
      const typed = { subject: subject.control.value, body: message.control.value };
      const clean = cleanReminder(typed);
      if (!clean.ok) { showError(clean.errors.subject || clean.errors.body, clean.errors.subject ? subject : message); return; }
      const res = await run(save, () => api.put(`/api/admin/reminders/${key}`, typed), {
        label: 'Saving...',
        onError: (err) => {
          const errors = (err.data && err.data.errors) || {};
          showError(failText(err), errors.subject ? subject : errors.body ? message : null);
        },
      });
      if (!res.ok) return;
      // Typing while the request was out is newer than what was saved: it stays as the draft.
      if (subject.control.value === typed.subject && message.control.value === typed.body) drafts.delete(key);
      setSaved({ subject: res.value.subject, body: res.value.body });
      redraw({ note: { text: 'Saved for all admins.', tone: 'ok' } });
      focusFirst(wrap, '[data-k="save"]');
    });

    let controls;
    if (state.confirming) {
      const yes = h('button', { type: 'button', class: 'btn btn-small btn-primary' }, 'Yes, reset');
      const cancel = h('button', { type: 'button', class: 'btn btn-small', 'data-k': 'cancel', onclick: () => {
        redraw();
        focusFirst(wrap, '[data-k="reset"]');
      } }, 'Cancel');
      yes.addEventListener('click', async () => {
        const res = await run(yes, () => api.del(`/api/admin/reminders/${key}`), {
          label: 'Resetting...',
          onError: (err) => setNote(note, failText(err), 'error'),
        });
        if (!res.ok) return;
        drafts.delete(key);
        setSaved(null);
        redraw();
        focusFirst(wrap, '[data-k="reset"]');
      });
      controls = confirmRow({ question: 'Put the default subject and message back for all admins?', yes, cancel, note, className: 'rem-confirm' });
    } else {
      const reset = h('button', { type: 'button', class: 'btn btn-small', 'data-k': 'reset', onclick: () => {
        redraw({ confirming: true });
        focusFirst(wrap, '[data-k="cancel"]');
      } }, 'Reset to default');
      controls = h('div', { class: 'action-row rem-save' }, save, reset, note);
    }

    return h('section', { class: 'rem-section', 'data-reminder': key, 'aria-labelledby': `rem-${key}-title` },
      h('h3', { id: `rem-${key}-title`, class: 'rem-title' },
        h('span', { class: 'rem-label' }, list.label), ' ', h('span', { class: 'note rem-count' }, countText(list))),
      h('div', { class: 'rem-grid' },
        h('div', { class: 'rem-text' }, subject.el, message.el, controls, send),
        !nobody && peopleTable(list)));
  }

  return h('div', { class: 'reminders-tab' }, REMINDER_KEYS.map((key) => {
    const wrap = h('div', { class: 'rem-wrap' });
    return fill(wrap, section(key, wrap));
  }));
}
