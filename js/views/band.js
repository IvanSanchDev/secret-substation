// The band a screen shows when it could not load: a red lamp, what went wrong, and "Try again".
import { h, fill } from '../dom.js?v=1.7';
import { messageFor } from '../messages.js?v=1.7';
import { lamp } from './lamp.js?v=1.7';

export function loadErrorBand(band, err, retry) {
  const button = h('button', { type: 'button', class: 'btn btn-band', onclick: () => retry() }, 'Try again');
  fill(band, h('span', { class: 'readout' }, lamp('red'), messageFor(err)), h('span', { class: 'band-side' }, button));
}
