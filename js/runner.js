// One way for every screen to run a request from a button: the busy guard, the note beside the
// control, and what each kind of failure does, in one place.
import { screenBusy, setNote } from './dom.js?v=1.7';
import { messageFor, isStale } from './messages.js?v=1.7';

// One runner per screen, so a double click anywhere on the screen sends one request.
// onStale(err): the screen reloads when a 409 says it is out of date (the Worker flags it: stale: true).
// onDenied(err): the server says this person is not an admin (any more).
export function makeRunner({ busy = screenBusy(), onStale: screenStale = null, onDenied = null } = {}) {
  // Runs `request` from `button` (null for a read with no control of its own: no busy guard).
  // Resolves one RunResult, never null: { ok: true, value } on success, { ok: false, skipped: true }
  // when skipped because another request from the screen is running, or { ok: false, error } on
  // failure with `handled` or `stale` set when nothing was shown:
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
      const done = await (button ? busy(button, send, label) : send());
      return done ? { ok: true, value: done.value } : { ok: false, skipped: true };
    } catch (error) {
      if (error && error.handled) return { ok: false, error, handled: true };
      if (error && error.code === 'not_admin' && onDenied) {
        onDenied(error);
        return { ok: false, error };
      }
      if (isStale(error) && onStale) {
        await onStale(error);
        return { ok: false, error, stale: true };
      }
      if (onError) await onError(error);
      else if (note) setNote(note, messageFor(error), 'error');
      return { ok: false, error };
    }
  };
}
