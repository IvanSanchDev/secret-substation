// The header: the account, Admin and Chat buttons and the "Signed in as" label.
import { h, fill } from './dom.js?v=1.7';

// The band carries the state as classes (hdr-member: signed in with a code, the account button
// points to #/me; hdr-admin: Admin shows; hdr-label: the label shows) for the CSS.
// signedInLabel shows the name only with a grid code, a session and a stored name.
export function updateHeader({ band, accountButton, adminButton, chatButton, signedInLabel }, { hasCode, signedIn, isAdmin, name, unread = 0 }) {
  accountButton.hidden = !hasCode;
  adminButton.hidden = !(hasCode && signedIn && isAdmin);
  chatButton.hidden = !(hasCode && signedIn);
  const count = Number.isSafeInteger(unread) && unread > 0 ? unread : 0;
  fill(chatButton, count ? `Chat (${count > 99 ? '99+' : count})` : 'Chat');
  if (count) chatButton.setAttribute('aria-label', `Chat, ${count} unread`);
  else chatButton.removeAttribute('aria-label');
  accountButton.setAttribute('href', signedIn ? '#/me' : '#/signin');
  fill(accountButton, signedIn ? 'Your switchboard' : 'Sign in');
  const show = Boolean(hasCode && signedIn && name);
  signedInLabel.hidden = !show;
  if (show) {
    fill(signedInLabel, 'Signed in as: ', h('strong', {}, String(name)));
    signedInLabel.setAttribute('title', String(name));
  } else {
    fill(signedInLabel);
    signedInLabel.removeAttribute('title');
  }
  band.classList.toggle('hdr-member', Boolean(hasCode && signedIn));
  band.classList.toggle('hdr-admin', !adminButton.hidden);
  band.classList.toggle('hdr-label', show);
}
