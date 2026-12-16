// The shell: hash routes, the grid code gate, the header.
import { setAuthHandlers, api } from './api.js?v=2.0';
import * as store from './store.js?v=2.0';
import { renderGate } from './views/gate.js?v=2.0';
import { renderBoard } from './views/board.js?v=2.0';
import { renderAbout } from './views/about.js?v=2.0';
import { renderSignin } from './views/signin.js?v=2.0';
import { renderMe } from './views/me.js?v=2.0';
import { renderAdmin } from './views/admin.js?v=2.0';
import { renderChat } from './views/chat.js?v=2.0';
import { updateHeader as drawHeader } from './header.js?v=2.0';
import { trackHeight } from './dom.js?v=2.0';
import { startSnow } from './snow.js?v=2.0';

const view = document.getElementById('view');
const band = document.querySelector('.top-band');
const accountButton = document.getElementById('account-button');
const adminButton = document.getElementById('admin-button');
const chatButton = document.getElementById('chat-button');
const signedInLabel = document.getElementById('signed-in');
const homeButton = document.getElementById('home-button');
const aboutButton = document.getElementById('about-button');
const POLL_MS = 30000;
const POLL_TIMEOUT_MS = 15000; // a poll request still unanswered by then is aborted, so the next one can go
const RENDER_POLL_MIN_MS = 10000; // a page render asks only when the last count is at least this old
let unread = 0; // the Chat button's count, kept in memory only (the switchboard, the Chat page and the poll set it)
let sponsorWaiting = 0; // the Admin button's count of Project Sponsor requests waiting (the switchboard, the admin page and the poll set it)
let unreadGen = 0; // each screen-set count takes the next number, so a poll answer that left before it is dropped
let sponsorGen = 0; // the same for the Admin count: a screen-set count is never overwritten by an older poll answer
let polling = false; // a poll request is in flight, so one runs at a time
let polledAt = -Infinity; // when the last poll answered with a count
let pollRefused = false; // the poll was refused for its session or grid code: it waits for the next page render
let flash = null; // a note for the next screen, such as "Please sign in again."

// guestOnly: a signed-in visitor goes to their switchboard. signedIn: a guest goes to sign-in.
// noCode: shows before the grid code is entered too. button: the header button that turns red
// (aria-current) while the route shows. ownsUnread: the page loads the Chat count itself, so the
// poll leaves it alone.
const ROUTES = {
  '#/': { render: renderBoard, button: homeButton },
  '#/about': { render: renderAbout, noCode: true, button: aboutButton },
  '#/signin': { render: renderSignin, guestOnly: true, button: accountButton },
  '#/me': { render: renderMe, signedIn: true, button: accountButton, ownsUnread: true },
  '#/admin': { render: renderAdmin, signedIn: true, button: adminButton },
  '#/chat': { render: renderChat, signedIn: true, button: chatButton, ownsUnread: true },
};

const currentRoute = () => ROUTES[location.hash || '#/'] || ROUTES['#/'];

function updateHeader(hasCode) {
  const signedIn = Boolean(store.get('token'));
  if (!signedIn) {
    unread = 0;
    sponsorWaiting = 0;
    polledAt = -Infinity; // the last count was someone's who is signed out now
  }
  drawHeader({ band, accountButton, adminButton, chatButton, signedInLabel }, {
    hasCode,
    signedIn,
    unread,
    sponsorWaiting,
    isAdmin: store.isAdmin(),
    name: store.get('name'),
  });
}

// A screen's refreshHeader: with { unread } it also sets the Chat button's count, with
// { sponsorWaiting } the Admin button's.
function setUnread(next) {
  if (next && Number.isSafeInteger(next.unread)) {
    unread = next.unread;
    unreadGen += 1;
  }
  if (next && Number.isSafeInteger(next.sponsorWaiting)) {
    sponsorWaiting = next.sponsorWaiting;
    sponsorGen += 1;
  }
  updateHeader(true);
}

// Keeps the Chat count (and an admin's Admin count) fresh on every page: while signed in with a
// grid code and the tab visible, GET /api/chat/unread on a timer, on each route render (unless the
// count is under 10 s old) and when the tab comes back. One request at a time, aborted after 15 s
// (api.js has no timeout of its own); a failure is silent (the count stays). It never runs on a
// page that loads its own count (the Chat page, the switchboard), and it is quiet: a refused
// session or grid code never sends the visitor away from the page they are open on (the next real
// request on a page handles it as usual). After such a refusal it stops asking until the next page
// render.
async function pollUnread() {
  if (currentRoute().ownsUnread) return;
  if (pollRefused || polling) return;
  if (document.visibilityState !== 'visible') return;
  if (!store.get('gridCode') || !store.get('token')) return;
  polling = true;
  const gen = unreadGen;
  const adminGen = sponsorGen;
  try {
    const answer = await api.get('/api/chat/unread', { signal: AbortSignal.timeout(POLL_TIMEOUT_MS), quiet: true });
    if (answer && Number.isSafeInteger(answer.unread) && store.get('token')) {
      polledAt = Date.now();
      // Each count only when no screen set it since the poll left.
      const fresh = gen === unreadGen;
      // An admin's answer also carries the Admin count (v2.0); a member's has no key, so it stays.
      const freshAdmin = adminGen === sponsorGen && Number.isSafeInteger(answer.sponsorWaiting);
      if (fresh) unread = answer.unread;
      if (freshAdmin) sponsorWaiting = answer.sponsorWaiting;
      if (fresh || freshAdmin) updateHeader(Boolean(store.get('gridCode')));
    }
  } catch (err) {
    // The count stays as it was. A refused session or grid code stops the asking for now.
    if (err && (err.code === 'not_signed_in' || err.code === 'bad_grid_code')) pollRefused = true;
  } finally {
    polling = false;
  }
}

function render() {
  const note = flash;
  flash = null;
  const hasCode = Boolean(store.get('gridCode'));
  updateHeader(hasCode);
  for (const button of [homeButton, aboutButton, adminButton, chatButton, accountButton]) button.removeAttribute('aria-current');
  const route = currentRoute();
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
  view.replaceChildren(route.render({ note, go: navigate, refreshHeader: setUnread }));
  window.scrollTo(0, 0);
  // pollUnread itself skips the Chat page and the switchboard, which load their own count. Moving
  // between pages asks at most once per 10 s; the timer and the tab coming back still ask.
  pollRefused = false;
  if (Date.now() - polledAt >= RENDER_POLL_MIN_MS) pollUnread();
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
document.addEventListener('visibilitychange', pollUnread);
// Unref'd where the runtime has it (Node, in tests), so the timer never keeps a process alive.
const pollTimer = setInterval(pollUnread, POLL_MS);
if (pollTimer && typeof pollTimer.unref === 'function') pollTimer.unref();
render();
// A session from v1.1 has no stored name: ask once, then show it in the header. On the
// switchboard (#/me) there is no need: it reads the person and stores the name itself.
if (store.get('gridCode') && store.get('token') && !store.get('name') && location.hash !== '#/me') {
  const adminGen = sponsorGen;
  api.get('/api/me').then((me) => {
    if (me && me.name && store.get('token')) {
      store.set('name', me.name);
      if (adminGen === sponsorGen && Number.isSafeInteger(me.sponsorWaiting)) sponsorWaiting = me.sponsorWaiting;
      updateHeader(Boolean(store.get('gridCode')));
    }
  }).catch(() => {
    // The label stays hidden until the next switchboard visit stores the name.
  });
}
trackHeight(document.querySelector('.top'), '--top-h'); // the admin tab bar sticks under the header
startSnow(document.querySelector('.snowfall'));
