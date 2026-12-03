// One way for every screen to run a request from a button: the busy guard, the note beside the
// control, and what each kind of failure does, in one place.
import { screenBusy, setNote } from './dom.js';
import { messageFor, isStale } from './messages.js';

// One runner per screen, so a double click anywhere on the screen sends one request.
// onStale(err): the screen reloads when a 409 says it is out of date (messages.js STALE_CODES).
// onDenied(err): the server says this person is not an admin (any more).
export function makeRunner({ busy = screenBusy(), onStale: screenStale = null, onDenied = null } = {}) {
  // Runs `request` from `button` (null for a read with no control of its own: no busy guard).
  // Resolves null when skipped because another request from the screen is running, { value }
  // on success, or { error } on failure with `handled` or `stale` set when nothing was shown:
  // - handled: api already sent the visitor to the gate or sign-in;
  // - not_admin with onDenied: onDenied(err);
  // - stale with an onStale (the call's own, else the screen's): awaits onStale(err);
  // - anything else: onError(err) when given, else its words in `note` with the error tone.
  // `note` is cleared before the request is sent.
  return async function run(button, request, { label = 'Working...', note = null, onError = null, onStale = screenStale } = {}) {
    const send = async () => {
      if (note) setNote(note, '');
      return { value: await request() };
    };
    try {
      return (await (button ? busy(button, send, label) : send())) || null;
    } catch (error) {
      if (error && error.handled) return { error, handled: true };
      if (error && error.code === 'not_admin' && onDenied) {
        onDenied(error);
        return { error };
      }
      if (isStale(error) && onStale) {
        await onStale(error);
        return { error, stale: true };
      }
      if (onError) await onError(error);
      else if (note) setNote(note, messageFor(error), 'error');
      return { error };
    }
  };
}
