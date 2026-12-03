// The shell: hash routes, the grid code gate, the header.
import { setAuthHandlers, api } from './api.js';
import * as store from './store.js';
import { renderGate } from './views/gate.js';
import { renderBoard } from './views/board.js';
import { renderAbout } from './views/about.js';
import { renderSignin } from './views/signin.js';
import { renderMe } from './views/me.js';
import { renderAdmin } from './views/admin.js';
import { updateHeader as drawHeader } from './header.js';
import { startSnow } from './snow.js';

const view = document.getElementById('view');
const accountButton = document.getElementById('account-button');
const adminButton = document.getElementById('admin-button');
const signedInLabel = document.getElementById('signed-in');
const homeButton = document.getElementById('home-button');
const aboutButton = document.getElementById('about-button');
let flash = null; // a note for the next screen, such as "Please sign in again."

// guestOnly: a signed-in visitor goes to their switchboard. signedIn: a guest goes to sign-in.
// noCode: shows before the grid code is entered too. button: the header button that turns red
// (aria-current) while the route shows.
const ROUTES = {
  '#/': { render: renderBoard, button: homeButton },
  '#/about': { render: renderAbout, noCode: true, button: aboutButton },
  '#/signin': { render: renderSignin, guestOnly: true, button: accountButton },
  '#/me': { render: renderMe, signedIn: true, button: accountButton },
  '#/admin': { render: renderAdmin, signedIn: true, button: adminButton },
};

function updateHeader(hasCode) {
  drawHeader({ accountButton, adminButton, signedInLabel }, {
    hasCode,
    signedIn: Boolean(store.get('token')),
    isAdmin: store.isAdmin(),
    name: store.get('name'),
  });
}

function render() {
  const note = flash;
  flash = null;
  const hasCode = Boolean(store.get('gridCode'));
  updateHeader(hasCode);
  for (const button of [homeButton, aboutButton, adminButton, accountButton]) button.removeAttribute('aria-current');
  const route = ROUTES[location.hash || '#/'] || ROUTES['#/'];
  if (!hasCode && !route.noCode) {
    homeButton.setAttribute('aria-current', 'page');
    view.replaceChildren(renderGate({ note, onConnected: render }));
    return;
  }
  const signedIn = Boolean(store.get('token'));
  if (route.guestOnly && signedIn) return navigate('#/me');
  if (route.signedIn && !signedIn) return navigate('#/signin', note);
  // A hidden button is never the current one (a member on #/admin sees "Admins only.").
  if (!route.button.hidden) route.button.setAttribute('aria-current', 'page');
  view.replaceChildren(route.render({ note, go: navigate, refreshHeader: () => updateHeader(true) }));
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

window.addEventListener('hashchange', render);
render();
// A session from v1.1 has no stored name: ask once, then show it in the header. On the
// switchboard (#/me) there is no need: it reads the person and stores the name itself.
if (store.get('gridCode') && store.get('token') && !store.get('name') && location.hash !== '#/me') {
  api.get('/api/me').then((me) => {
    if (me && me.name && store.get('token')) {
      store.set('name', me.name);
      updateHeader(Boolean(store.get('gridCode')));
    }
  }).catch(() => {
    // The label stays hidden until the next switchboard visit stores the name.
  });
}
startSnow(document.querySelector('.snowfall'));
