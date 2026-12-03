// The header: the account and Admin buttons and the "Signed in as" label.
import { h, fill } from './dom.js';

// signedInLabel shows the name only with a grid code, a session and a stored name.
export function updateHeader({ accountButton, adminButton, signedInLabel }, { hasCode, signedIn, isAdmin, name }) {
  accountButton.hidden = !hasCode;
  adminButton.hidden = !(hasCode && signedIn && isAdmin);
  accountButton.setAttribute('href', signedIn ? '#/me' : '#/signin');
  fill(accountButton, signedIn ? 'Your switchboard' : 'Sign in');
  const show = Boolean(hasCode && signedIn && name);
  signedInLabel.hidden = !show;
  if (show) {
    fill(signedInLabel, 'Signed in as: ', h('strong', {}, String(name)));
    signedInLabel.setAttribute('title', String(name));
  }
}
