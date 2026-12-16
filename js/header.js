// The header: the account, Admin and Chat buttons and the "Signed in as" label. Chat carries the
// unread count and Admin the Project Sponsor requests waiting (v2.0), both capped at 99+.
import { h, fill } from './dom.js?v=2.0';

// The band carries the state as classes (hdr-member: signed in with a code, the account button
// points to #/me; hdr-admin: Admin shows; hdr-label: the label shows) for the CSS.
// signedInLabel shows the name only with a grid code, a session and a stored name.
export function updateHeader({ band, accountButton, adminButton, chatButton, signedInLabel }, { hasCode, signedIn, isAdmin, name, unread = 0, sponsorWaiting = 0 }) {
  accountButton.hidden = !hasCode;
  adminButton.hidden = !(hasCode && signedIn && isAdmin);
  chatButton.hidden = !(hasCode && signedIn);
  counted(chatButton, 'Chat', unread, (n) => `${n} unread`);
  counted(adminButton, 'Admin', sponsorWaiting, (n) => `${n} sponsor ${n === 1 ? 'request' : 'requests'} waiting`);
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

// A header button's words with its count: "Chat (3)", "Chat (99+)" from 100 up, and an aria-label
// with the real number ("Chat, 120 unread"); no count and no label at 0 or a count that is not one.
function counted(button, word, value, say) {
  const count = Number.isSafeInteger(value) && value > 0 ? value : 0;
  fill(button, count ? `${word} (${count > 99 ? '99+' : count})` : word);
  if (count) button.setAttribute('aria-label', `${word}, ${say(count)}`);
  else button.removeAttribute('aria-label');
}
