// The band a screen shows when it could not load: a red lamp, what went wrong, and "Try again".
import { h, fill } from '../dom.js?v=2.0';
import { messageFor } from '../messages.js?v=2.0';
import { lamp } from './lamp.js?v=2.0';

export function loadErrorBand(band, err, retry) {
  const button = h('button', { type: 'button', class: 'btn btn-band', onclick: () => retry() }, 'Try again');
  fill(band, h('span', { class: 'readout' }, lamp('red'), messageFor(err)), h('span', { class: 'band-side' }, button));
}
