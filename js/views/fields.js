// Shared form pieces: a labelled text field with its counter and error note, marking a form's
// field errors and the words for a failed save, and the one-step confirm row (a question, Yes
// and Cancel, and a note).
import { h, fill } from '../dom.js';
import { messageFor } from '../messages.js';

// A labelled text field. Beside the label sits its note (id `${id}-note`): the counter, shown
// from 80% of `max` and marked "over" past it, then the field's error. Typing clears the error.
// Without `max` (a search box) there is no counter and no length cap.
// `tag` is 'input' (a one-line text box) or 'textarea'; `attrs` adds attributes to the control.
export function textField({ id, label, max, value = '', tag = 'input', attrs = {} }) {
  const noteId = `${id}-note`;
  const control = h(tag, {
    id,
    ...(tag === 'input' ? { type: 'text' } : {}),
    // a little slack so the counter can warn instead of silently cutting text
    maxlength: max === undefined ? undefined : max + 20,
    autocomplete: 'off',
    'aria-describedby': noteId,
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
  const el = h('div', { class: 'field' }, h('div', { class: 'field-head' }, h('label', { for: id }, label), side), control);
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

// The words for a failed save of a form: for a Worker `invalid` with field errors, the fields
// are marked (markErrors) and the words are a message for a key with no field, else "Fix the
// marked fields to save."; any other error gives its own words.
export function formErrorText(fields, err) {
  return err.code === 'invalid' && err.data && err.data.errors
    ? markErrors(fields, err.data.errors) || 'Fix the marked fields to save.'
    : messageFor(err);
}

// A one-step confirm in place of the controls it asks about: the question (read out at once),
// the Yes and Cancel buttons, then the note for the result.
export function confirmRow({ question, yes, cancel, note = null, className = '' }) {
  return h('div', { class: className ? `confirm ${className}` : 'confirm' },
    h('span', { class: 'confirm-text', role: 'alert' }, question),
    h('span', { class: 'confirm-buttons' }, yes, cancel),
    note);
}
