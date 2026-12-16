// Shared form pieces: a labelled text field with its counter and error note, marking a form's
// field errors and the words for a failed save, and the one-step confirm row (a question, Yes
// and Cancel, and a note).
import { h, fill, setNote } from '../dom.js?v=2.0';
import { messageFor } from '../messages.js?v=2.0';

// A labelled text field. Beside the label sits its note (id `${id}-note`): the counter, shown
// from 80% of `max` and marked "over" past it, then the field's error. Typing clears the error.
// Without `max` (a search box) there is no counter and no length cap.
// `tag` is 'input' (a one-line text box) or 'textarea'; `attrs` adds attributes to the control.
// `hint` is a short gray line of words beside the label (before the note). It has the id
// `${id}-hint` and comes first in the control's aria-describedby (then the note), so a screen
// reader reads it out too.
export function textField({ id, label, max, value = '', tag = 'input', attrs = {}, hint = '' }) {
  const noteId = `${id}-note`;
  const hintId = `${id}-hint`;
  const control = h(tag, {
    id,
    ...(tag === 'input' ? { type: 'text' } : {}),
    // a little slack so the counter can warn instead of silently cutting text
    maxlength: max === undefined ? undefined : max + 20,
    autocomplete: 'off',
    'aria-describedby': hint ? `${hintId} ${noteId}` : noteId,
    ...attrs,
  });
  control.value = value || '';
  const count = max === undefined ? null : h('span', { class: 'count-note' });
  const error = h('span', { class: 'error-note' });
  const side = h('span', { id: noteId, class: 'field-note' }, count, error);
  const counter = () => {
    if (!count) return;
    const len = control.value.trim().length;
    fill(count, len >= max * 0.8 ? `${len}/${max}` : '');
    count.className = `count-note${len > max ? ' over' : ''}`;
  };
  const setError = (message) => {
    if (message) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
    fill(error, message ? String(message) : '');
  };
  control.addEventListener('input', () => {
    if (control.getAttribute('aria-invalid')) setError('');
    counter();
  });
  counter();
  const el = h('div', { class: 'field' }, h('div', { class: 'field-head' }, h('label', { for: id }, label), hint && h('span', { id: hintId, class: 'field-hint' }, hint), side), control);
  return { el, control, setError, counter };
}

// Marks each field's problem from `errors` ({ key: message }) and clears the others, then
// focuses the first bad field in `order`. A message for a key with no field here must not
// vanish, so the first one comes back for the caller to show beside its button (else null).
export function markErrors(fields, errors, order = Object.keys(fields)) {
  let first = null;
  for (const key of order) {
    const field = fields[key];
    if (!field) continue;
    field.setError(errors[key]);
    if (errors[key] && !first) first = field.control;
  }
  if (first) first.focus();
  const other = Object.keys(errors).find((key) => !fields[key] && errors[key]);
  return other ? String(errors[other]) : null;
}

// Reads one words box (a textField) through `clean` (cleanSendBack, cleanShortNote: { ok, value }
// or { ok: false, error }): a problem is marked on the box, which takes the focus. Answers
// { ok: true, value } or { ok: false }.
export function cleanNoteField(field, clean) {
  const c = clean(field.control.value);
  markErrors({ field }, c.ok ? {} : { field: c.error });
  return c.ok ? { ok: true, value: c.value } : { ok: false };
}

// The words for a failed save of a form: for a Worker `invalid` with field errors, the fields
// are marked (markErrors) and the words are a message for a key with no field, else "Fix the
// marked fields to save."; any other error gives its own words.
export function formErrorText(fields, err) {
  return err.code === 'invalid' && err.data && err.data.errors
    ? markErrors(fields, err.data.errors) || 'Fix the marked fields to save.'
    : messageFor(err);
}

// A one-step confirm in place of the controls it asks about: the question (read out at once),
// then `field` when the answer takes words (a textField's el, on its own line), the Yes and Cancel
// buttons, then the note for the result.
export function confirmRow({ question, yes, cancel, note = null, className = '', field = null }) {
  return h('div', { class: className ? `confirm ${className}` : 'confirm' },
    h('span', { class: 'confirm-text', role: 'alert' }, question),
    field,
    h('span', { class: 'confirm-buttons' }, yes, cancel),
    note);
}

// Copy `text` to the clipboard and say so in `note`. When the clipboard is not available, the
// text is selected in `input` (a hidden one is shown first) and the note tells the person to press
// Ctrl+C; `selected` is the note's words for it ("The code is selected"). Shared by the grid code
// Copy and the email reminders, so the two behave alike.
export async function copyText({ text, input, note, selected }) {
  try {
    await navigator.clipboard.writeText(text);
    setNote(note, 'Copied', 'ok');
  } catch {
    input.hidden = false;
    input.focus();
    input.select();
    setNote(note, `Copy is not available here. ${selected}, so press Ctrl+C.`, 'caution');
  }
}
