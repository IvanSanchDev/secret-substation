// The shell: hash routes, the grid code gate, the header.
import { fill } from './dom.js';
import { setAuthHandlers } from './api.js';
import * as store from './store.js';
import { renderGate } from './views/gate.js';
import { renderBoard } from './views/board.js';
import { openAbout } from './views/about.js';
import { renderSignin } from './views/signin.js';
import { renderMe } from './views/me.js';
import { renderAdmin } from './views/admin.js';

const view = document.getElementById('view');
const accountButton = document.getElementById('account-button');
const adminButton = document.getElementById('admin-button');
let flash = null; // a note for the next screen, such as "Please sign in again."

const ROUTES = {
  '#/': renderBoard,
  '#/signin': renderSignin,
  '#/me': renderMe,
  '#/admin': renderAdmin,
};

function updateHeader(hasCode) {
  const signedIn = Boolean(store.get('token'));
  accountButton.hidden = !hasCode;
  adminButton.hidden = !(hasCode && signedIn && store.isAdmin());
  accountButton.setAttribute('href', signedIn ? '#/me' : '#/signin');
  fill(accountButton, signedIn ? 'Your switchboard' : 'Sign in');
}

function render() {
  const note = flash;
  flash = null;
  const hasCode = Boolean(store.get('gridCode'));
  updateHeader(hasCode);
  if (!hasCode) {
    view.replaceChildren(renderGate({ note, onConnected: render }));
    return;
  }
  const hash = location.hash || '#/';
  const signedIn = Boolean(store.get('token'));
  if (hash === '#/signin' && signedIn) return navigate('#/me');
  if ((hash === '#/me' || hash === '#/admin') && !signedIn) return navigate('#/signin', note);
  const route = ROUTES[hash] || renderBoard;
  view.replaceChildren(route({ note, go: navigate, refreshHeader: () => updateHeader(true) }));
  window.scrollTo(0, 0);
}

export function navigate(hash, note) {
  flash = note || null;
  if ((location.hash || '#/') === hash) render();
  else location.hash = hash;
}

setAuthHandlers({
  gate: (note) => navigate(location.hash || '#/', note),
  signin: (note) => navigate('#/signin', note),
});

document.getElementById('about-button').addEventListener('click', openAbout);
window.addEventListener('hashchange', render);
render();
