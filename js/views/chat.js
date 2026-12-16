// The Chat page: the person's conversations after the draw, each a panel with its messages
// (oldest first) and a box to write. The Worker computes every label, so nothing here knows who
// anyone is. While the page is open and visible it reloads every 20 seconds, redrawing only the
// message logs that changed (so text typed in a box and the focus stay), and marks what it shows
// as read. An admin also gets "All chats" below: every pair's chat with real names, a box that
// posts as the admin and an x per message (Delete Message), refreshed by the same tick. From 1100 px
// wide it sits to the right of the person's own chats (the CSS reads the layout's with-all class).
// Each All chats entry's log, box and x buttons come from adminChatKit, which the Project Sponsor
// cards (views/sponsor.js) use too. In every chat a message is one row, "Name: message" with the
// time at its right, and the name's color says which side wrote it (chatLegend explains them).
import { h, fill, setNote, screenBusy, focusFirst } from '../dom.js?v=2.0';
import { api } from '../api.js?v=2.0';
import { MESSAGES, messageFor } from '../messages.js?v=2.0';
import { makeRunner } from '../runner.js?v=2.0';
import { cleanChat, LIMITS } from '../limits.js?v=2.0';
import { formatChatTime } from '../dates.js?v=2.0';
import { loadErrorBand } from './band.js?v=2.0';
import { actionIcon } from '../icons.js?v=2.0';
import { changedLine } from './packets.js?v=2.0';
import { textField, formErrorText, confirmRow } from './fields.js?v=2.0';
import * as store from '../store.js?v=2.0';

const REFRESH_MS = 20000;
const SEND_HINT = 'Enter sends. Shift+Enter adds a line.';

const visible = () => document.visibilityState === 'visible';

// What decides the page's layout: when it changes the panels are built again, otherwise only the
// message logs are redrawn.
const layoutOf = (view) => JSON.stringify([
  view.phase, view.inLoop,
  view.conversations.map((c) => [c.side, c.nodeId, c.nodeName, c.revealed, c.takenOver]),
]);

// Enter sends like the Send button (same function, so the busy guard and the stale reload apply);
// Shift+Enter is left to the browser (a new line), and so is an Enter that confirms an input
// method composition.
const enterSends = (e) => !e.shiftKey && !e.isComposing && e.keyCode !== 229;

// One chat's box with its Send button and the note beside it. Built once per chat and kept
// across redraws, so typed text, a busy Send and its note stay. `runner` is the chat's own busy
// guard; `onSent(value)` shows the Worker's answer after a send. `oneLine`: the box starts one line
// high (it can still be dragged taller), else three.
function makeComposer({ id, label, url, runner, onSent, oneLine = false }) {
  const field = textField({ id, label, max: LIMITS.chatMax, tag: 'textarea', attrs: { rows: oneLine ? 1 : 3 } });
  const status = h('span', { class: 'note', 'aria-live': 'polite' }, SEND_HINT);
  const send = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Send');

  async function post() {
    const clean = cleanChat(field.control.value);
    if (!clean.ok) {
      field.setError(clean.error);
      field.control.focus();
      return;
    }
    const raw = field.control.value;
    const res = await runner(send, () => api.post(url, { body: clean.value }), {
      label: 'Sending...',
      note: status,
      onError: (err) => setNote(status, formErrorText({ body: field }, err), 'error'),
    });
    if (!res.ok) return;
    // Only what was sent goes; text typed while the request ran stays.
    const typed = field.control.value;
    field.control.value = typed.startsWith(raw) ? typed.slice(raw.length) : typed;
    field.counter();
    setNote(status, 'Sent.', 'ok');
    onSent(res.value);
  }

  field.control.addEventListener('input', () => {
    if (!status.classList.contains('error')) setNote(status, SEND_HINT);
  });
  field.control.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !enterSends(e)) return;
    e.preventDefault();
    if (e.repeat) return; // a held Enter sends once, not again on the emptied box
    post();
  });
  return h('form', { class: `chat-form${oneLine ? ' chat-form-line' : ''}`, novalidate: true, onsubmit: (e) => { e.preventDefault(); post(); } },
    field.el,
    h('div', { class: 'action-row' }, send, status));
}

// Redraws a section with `draw`, then gives the focus back to the element that had it, if that
// element is still on the page.
function keepingFocus(draw) {
  const keep = document.activeElement;
  draw();
  if (keep && keep.isConnected && keep !== document.body) keep.focus();
}

// The three sides of a chat, by a message's `role`: the word for each and the class that colors it.
const SIDES = new Map([
  ['santa', { word: 'Substation', color: 'side-santa' }],
  ['node', { word: 'Node', color: 'side-node' }],
  ['admin', { word: 'Admin', color: 'side-admin' }],
]);

// What the name colors mean, for beside a chat screen's heading.
export function chatLegend() {
  return h('ul', { class: 'chat-legend', 'aria-label': 'Name colors' },
    [...SIDES.values()].map((side) => h('li', { class: side.color }, side.word)));
}

// A message's name in its side's color, with the side in words for screen readers (unless the name
// already says it: "Substation", "Earlier Substation"). A message without a role (an older Worker)
// stays in the normal text color.
function nameOf(name, role) {
  const side = SIDES.get(role);
  return h('strong', { class: side ? `chat-label ${side.color}` : 'chat-label' },
    h('span', { class: 'chat-name' }, name),
    side && name !== side.word && name !== `Earlier ${side.word}` && h('span', { class: 'sr-only' }, ` (${side.word})`),
    ':');
}

const shownLogs = new WeakMap(); // a log's element -> what it shows (see showLog)

// A chat's messages as a list, oldest first, each one row: "Name: message", then the time. The
// admin view gives `labelOf` (real names), `buttonOf` (the x at the end of a message's row) and
// `questionOf` (what that x asks, under the row); the last two answer null for a message without one.
function logOf(c, { labelOf = (m) => m.label, buttonOf = null, questionOf = null } = {}) {
  if (!c.messages.length) return h('p', { class: 'note chat-empty' }, 'No messages yet.');
  return h('ol', { class: `chat-log${buttonOf ? ' chat-log-admin' : ''}` }, c.messages.map((m) => {
    const when = formatChatTime(m.at);
    return h('li', { class: `chat-msg${m.mine ? ' mine' : ''}${m.removed ? ' removed' : ''}` },
      h('div', { class: 'chat-row' },
        h('div', { class: 'chat-line' },
          nameOf(String(labelOf(m)), m.role),
          ' ',
          h('span', { class: 'chat-text' }, m.removed ? 'Removed by an admin.' : String(m.body))),
        when && h('span', { class: 'chat-time' }, when),
        buttonOf && buttonOf(m)),
      questionOf && questionOf(m));
  }));
}

// Shows a log in `slot`: built again by `build` only when `sig` (what it shows) changed since
// the last time, so a tick with nothing new leaves it alone. It stays scrolled to the newest
// message when it was there already, or when `stick` says so. True when it was built again.
function showLog(slot, sig, build, stick = false) {
  const changed = shownLogs.get(slot) !== sig;
  if (!changed && !stick) return false;
  const nearEnd = stick || !(slot.scrollHeight - slot.scrollTop - slot.clientHeight > 40);
  if (changed) {
    shownLogs.set(slot, sig);
    fill(slot, build());
  }
  if (nearEnd) slot.scrollTop = slot.scrollHeight;
  return changed;
}

// Real names for the admin: the Worker sends the author's name, or null once that person is gone.
const adminLabel = (m) => (m.author == null ? 'Removed name' : String(m.author));

// The admin's side of a pair's chat, shared by All chats (below) and the Project Sponsor cards
// (views/sponsor.js): the log with real names and an x per message (Delete Message, asked first),
// and a box that posts as the admin. The pieces are built per Node and kept across redraws (typed
// text, a busy Send or delete and its note stay). `idPrefix` names each box (`${idPrefix}-${nodeId}`).
// Every Send and delete answers the admin chats ({ phase, chats }): `onAnswer(value, nodeId)` shows
// them (nodeId is the chat just written in, null after a delete), and must hand the chats back
// through setChats. `onStale(err)` and `onDenied(err)` go to the runners (one per box and one per
// Node's deletes, so one never skips the other silently). `isShown(nodeId)`: whether that chat's
// log is on screen (All chats draws only the open ones).
export function adminChatKit({ idPrefix, onAnswer, onStale, onDenied, isShown = () => true }) {
  let chats = [];
  const slots = new Map(); // nodeId -> the element holding that chat's log
  const composers = new Map(); // nodeId -> the chat's composer form
  const confirms = new Map(); // message id -> its Delete question, kept across redraws (an in-flight delete keeps its busy button and note)
  const removeRunners = new Map(); // nodeId -> the busy guard of that chat's deletes
  const runner = () => makeRunner({ busy: screenBusy(), onStale, onDenied });
  const removeRunnerFor = (nodeId) => {
    if (!removeRunners.has(nodeId)) removeRunners.set(nodeId, runner());
    return removeRunners.get(nodeId);
  };
  const chatOf = (nodeId) => chats.find((c) => c.nodeId === nodeId) || null;

  // The Delete question for message `m` of chat `c`: Yes, Cancel and its note.
  function removeQuestion(c, m) {
    const note = h('span', { class: 'note row-note', 'aria-live': 'polite' });
    const yes = h('button', { type: 'button', class: 'btn btn-small btn-danger', 'data-yes': m.id }, 'Yes, delete');
    const cancel = h('button', { type: 'button', class: 'btn btn-small', 'data-cancel': m.id, onclick: () => {
      confirms.delete(m.id);
      drawLog(c.nodeId);
      focusFirst(slots.get(c.nodeId), `[data-remove="${m.id}"]`);
    } }, 'Cancel');
    yes.addEventListener('click', async () => {
      const res = await removeRunnerFor(c.nodeId)(yes, () => api.post(`/api/admin/chat-messages/${m.id}/remove`), { label: 'Deleting...', note });
      if (!res.ok) return;
      confirms.delete(m.id);
      onAnswer(res.value, null);
      // The message has no buttons now: focus goes to the log, unless it is already somewhere else.
      const slot = slots.get(c.nodeId);
      const now = document.activeElement;
      if (slot && (!now || now === document.body || slot.contains(now) || !now.isConnected)) slot.focus();
    });
    return h('div', { class: 'chat-actions' }, confirmRow({
      question: 'Delete this message? Everyone sees "Removed by an admin." instead.',
      yes,
      cancel,
      note,
    }));
  }

  // The x at the end of message `m`'s row; none once it is removed or while its question is open.
  function removeButton(c, m) {
    if (m.removed || confirms.has(m.id)) return null;
    return h('button', {
      type: 'button',
      class: 'btn btn-small btn-icon chat-x tip',
      'aria-label': 'Delete Message',
      'data-tip': 'Delete Message', // the quick tooltip (.tip in app.css)
      'data-remove': m.id,
      onclick: () => {
        confirms.set(m.id, removeQuestion(c, m));
        drawLog(c.nodeId);
        focusFirst(slots.get(c.nodeId), `[data-cancel="${m.id}"]`);
      },
    }, actionIcon('x'));
  }

  // The button the admin is on inside a log, as a selector, so its replacement can take the focus.
  function focusKeyIn(slot) {
    const now = document.activeElement;
    if (!now || !slot.contains(now)) return null;
    for (const key of ['data-remove', 'data-cancel', 'data-yes']) {
      if (now.hasAttribute(key)) return `[${key}="${now.getAttribute(key)}"]`;
    }
    return null;
  }

  // Draws Node `nodeId`'s log when it is on screen (only when what it shows changed, or `stick`).
  function drawLog(nodeId, stick = false) {
    const slot = slots.get(nodeId);
    const c = chatOf(nodeId);
    if (!slot || !c || !isShown(nodeId)) return;
    // A Delete question opening or closing changes the log as much as a new message does.
    const sig = JSON.stringify([c.messages, c.messages.filter((m) => confirms.has(m.id)).map((m) => m.id)]);
    const key = focusKeyIn(slot);
    if (showLog(slot, sig, () => logOf(c, {
      labelOf: adminLabel,
      buttonOf: (m) => removeButton(c, m),
      questionOf: (m) => (m.removed ? null : confirms.get(m.id)),
    }), stick) && key) focusFirst(slot, key);
  }

  return {
    setChats(next) { chats = Array.isArray(next) ? next : []; },
    chatOf,
    drawLog,
    // A fresh element for chat `c`'s log (draw it with drawLog), named "`label`, messages".
    slot(c, label) {
      const el = h('div', { class: 'chat-scroll', tabindex: '0', role: 'region', 'aria-label': `${label}, messages` });
      slots.set(c.nodeId, el);
      return el;
    },
    clearSlots() { slots.clear(); },
    composer(c) {
      if (!composers.has(c.nodeId)) {
        composers.set(c.nodeId, makeComposer({
          id: `${idPrefix}-${c.nodeId}`,
          label: 'Message as admin',
          url: `/api/admin/chats/${c.nodeId}`,
          runner: runner(),
          oneLine: true,
          onSent: (value) => onAnswer(value, c.nodeId),
        }));
      }
      return composers.get(c.nodeId);
    },
  };
}

export function renderChat({ note, refreshHeader }) {
  let view = null;
  let shownLayout = null;
  let seq = 0; // each load or send answer takes the next number; an older answer arriving late is dropped
  let refreshFailed = false;
  const composers = new Map(); // nodeId -> its composer form, kept across redraws so typed text survives
  const slots = new Map(); // nodeId -> the element holding that chat's log
  const marked = new Map(); // nodeId -> the newest message id already sent as read
  // When this Node last got a new Santa comes with the chat view (view.santaChangedAt), so every
  // refresh shows or clears the line; OK sets it to null at once from its own answer.
  const changeRunner = makeRunner({ busy: screenBusy() });

  const band = h('div', { class: 'band', 'aria-live': 'polite' });
  const topNote = h('span', { class: 'note', 'aria-live': 'polite' });
  if (note) setNote(topNote, note);
  const content = h('div', { class: 'chat-content' });
  const allWrap = h('div', { class: 'all-chats', hidden: true });
  const columns = h('div', { class: 'chat-layout' }, content, allWrap);
  const root = h('section', { class: 'panel chat', 'aria-labelledby': 'chat-title' }, band,
    h('div', { class: 'panel-body' },
      h('div', { class: 'heading-row' }, h('h1', { id: 'chat-title' }, 'Chat'), chatLegend(), topNote),
      columns));

  // One stale 409 (the chat is no longer this person's): reload, and say why at the top.
  // Each panel has its own busy guard (a covering admin has several), so one panel's Send never
  // blocks another's; a double click in one panel still sends once.
  const onStale = async (err) => {
    setNote(topNote, messageFor(err), 'error');
    await load();
  };
  let pending = 0; // loads and read marks in flight: a tick or a visibility change waits for them

  function drawLog(slot, c, stick = false) {
    showLog(slot, JSON.stringify(c.messages), () => logOf(c), stick);
  }

  function composer(c) {
    if (!composers.has(c.nodeId)) {
      composers.set(c.nodeId, makeComposer({
        id: `chat-${c.nodeId}`,
        label: 'Message',
        url: `/api/chat/${c.nodeId}`,
        runner: makeRunner({ busy: screenBusy(), onStale }),
        onSent: (value) => {
          seq += 1;
          apply(value, c.nodeId);
        },
      }));
    }
    return composers.get(c.nodeId);
  }

  const changedAtOf = () => (view && view.santaChangedAt) || null;
  const layoutKey = () => layoutOf(view) + String(changedAtOf());

  // The line above the Node's box (the one with their Substation), beside the heading's row.
  function changedRow(c, head) {
    const line = c.side === 'node' ? changedLine(changedAtOf(), {
      run: changeRunner,
      onOk: (value) => {
        seq += 1; // a load already in flight was read before OK: its answer is dropped, so the line stays gone
        view = { ...view, santaChangedAt: value && value.receiving ? value.receiving.santaChangedAt ?? null : null };
        shownLayout = layoutKey();
        // The panels are built again without the line: keep each log where it was scrolled, and
        // put focus on this Node's log (the OK button it was on is gone).
        const scrolled = [...slots].map(([id, slot]) => [id, slot.scrollTop]);
        drawAll();
        for (const [id, top] of scrolled) if (slots.has(id)) slots.get(id).scrollTop = top;
        if (slots.has(c.nodeId)) slots.get(c.nodeId).focus();
      },
    }) : null;
    return line ? h('div', { class: 'heading-row' }, head, line) : head;
  }

  function panel(c) {
    const title = c.side === 'node' ? 'Your Secret Substation'
      : c.side === 'cover' ? `Nodes you cover: ${c.nodeName}`
        : c.nodeName ? `Your Node: ${c.nodeName}` : 'Your Node';
    const head = h('h2', { class: 'half-title' }, title);
    if (c.takenOver) return h('section', { class: 'half chat-conv' }, head, h('p', { class: 'lede' }, MESSAGES.taken_over));
    if (!c.revealed) {
      return h('section', { class: 'half chat-conv' }, head,
        h('p', { class: 'lede' }, 'Reveal your Node on your switchboard first. ', h('a', { href: '#/me' }, 'Go to your switchboard')));
    }
    const slot = h('div', { class: 'chat-scroll', tabindex: '0', role: 'region', 'aria-label': `${title}, messages` });
    slots.set(c.nodeId, slot);
    drawLog(slot, c, true);
    return h('section', { class: 'half chat-conv' }, changedRow(c, head), slot, composer(c));
  }

  function drawAll() {
    keepingFocus(() => {
      slots.clear();
      if (view.phase !== 'drawn') {
        fill(content, h('p', { class: 'lede' }, 'Chats open once the grid is energized.'));
        return;
      }
      fill(content,
        !view.inLoop && h('p', { class: 'lede' }, "You're not in the loop this season, so there are no chats for you."),
        view.conversations.length > 0 && h('div', { class: 'chat-convs' }, view.conversations.map(panel)));
    });
  }

  // Shows a fresh view: the panels when the layout changed, else the logs only. `stickNode`: a chat
  // that was just written in scrolls to its newest message.
  function apply(next, stickNode = null) {
    if (!root.isConnected) return; // an answer landing after the person left shows and marks nothing
    view = next;
    band.hidden = true;
    if (refreshFailed) {
      setNote(topNote, '');
      refreshFailed = false;
    }
    const layout = layoutKey();
    if (layout !== shownLayout) {
      shownLayout = layout;
      drawAll();
    } else {
      for (const c of view.conversations) {
        const slot = slots.get(c.nodeId);
        if (slot) drawLog(slot, c, c.nodeId === stickNode);
      }
    }
    markRead();
  }

  // Tells the Worker what this person has now seen (while the page is visible), then the header
  // gets the unread count that is left.
  async function markRead() {
    pending += 1;
    try {
      await markReadNow();
    } finally {
      pending -= 1;
    }
  }

  async function markReadNow() {
    const seen = view;
    if (!visible()) {
      refreshHeader({ unread: seen.unread });
      return;
    }
    const reads = [];
    for (const c of seen.conversations) {
      if (!c.revealed || c.nodeId == null || !c.messages.length) continue;
      const lastId = Math.max(...c.messages.map((m) => m.id));
      if (lastId > c.lastRead && lastId > (marked.get(c.nodeId) || 0)) reads.push({ nodeId: c.nodeId, lastId });
    }
    if (!reads.length) {
      refreshHeader({ unread: seen.unread });
      return;
    }
    for (const r of reads) marked.set(r.nodeId, r.lastId);
    try {
      let unread = seen.unread;
      for (let i = 0; i < reads.length; i += LIMITS.chatReadsMax) {
        unread = (await api.post('/api/chat/read', { reads: reads.slice(i, i + LIMITS.chatReadsMax) })).unread;
      }
      refreshHeader({ unread });
    } catch {
      // A mark that did not go is sent again by the next load.
      for (const r of reads) marked.delete(r.nodeId);
      refreshHeader({ unread: seen.unread });
    }
  }

  // ---------- All chats (admins) ----------

  let adminView = null;
  let adminShown = null;
  let adminSeq = 0;
  let adminGone = false; // a 403 not_admin: the section stays hidden
  const adminOpen = new Set(); // nodeIds whose chat is open
  const adminNote = h('span', { class: 'note', 'aria-live': 'polite' }); // beside "All chats": a failed refresh
  let adminRefreshFailed = false;
  // Each chat's log, box and x buttons (adminChatKit, shared with the Project Sponsor cards).
  const kit = adminChatKit({
    idPrefix: 'admin-chat',
    onAnswer: (value, nodeId) => {
      adminSeq += 1;
      applyAdmin(value, nodeId);
    },
    onStale: async (err) => {
      setNote(topNote, messageFor(err), 'error');
      await loadAdmin();
    },
    onDenied: () => hideAdmin(),
    isShown: (nodeId) => adminOpen.has(nodeId),
  });

  function hideAdmin() {
    adminGone = true;
    allWrap.hidden = true;
    columns.classList.remove('with-all');
    fill(allWrap);
  }

  function adminRow(c) {
    const bodyId = `admin-chat-body-${c.nodeId}`;
    const open = adminOpen.has(c.nodeId);
    const body = h('div', { class: 'admin-chat-body', id: bodyId, hidden: !open });
    const slot = kit.slot(c, c.node);
    const toggle = h('button', { type: 'button', class: 'admin-chat-toggle', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': bodyId, onclick: () => {
      const now = !adminOpen.has(c.nodeId);
      if (now) adminOpen.add(c.nodeId);
      else adminOpen.delete(c.nodeId);
      toggle.setAttribute('aria-expanded', now ? 'true' : 'false');
      body.hidden = !now;
      if (now) kit.drawLog(c.nodeId, true);
    } },
    h('span', { class: 'admin-chat-name' }, `${c.node} from ${c.santa == null ? 'nobody' : c.santa}`),
    c.covered && h('span', { class: 'badge badge-quiet' }, 'Covering'));
    body.append(slot, kit.composer(c));
    if (open) kit.drawLog(c.nodeId, true);
    return h('section', { class: 'admin-chat' }, toggle, body);
  }

  function drawAdminAll() {
    keepingFocus(() => {
      kit.clearSlots();
      fill(allWrap,
        h('div', { class: 'heading-row' }, h('h2', { class: 'all-chats-title' }, 'All chats'), chatLegend(), adminNote),
        adminView.chats.length
          ? h('div', { class: 'admin-chats' }, adminView.chats.map(adminRow))
          : h('p', { class: 'note' }, 'No chats yet.'));
    });
  }

  function applyAdmin(next, stickNode = null) {
    if (!root.isConnected || adminGone) return;
    adminView = next;
    kit.setChats(next.chats);
    allWrap.hidden = false;
    columns.classList.add('with-all');
    if (adminRefreshFailed) {
      setNote(adminNote, '');
      adminRefreshFailed = false;
    }
    const layout = JSON.stringify(next.chats.map((c) => [c.nodeId, c.node, c.santa, c.covered]));
    if (layout !== adminShown) {
      adminShown = layout;
      drawAdminAll();
    } else {
      for (const c of next.chats) kit.drawLog(c.nodeId, c.nodeId === stickNode);
    }
  }

  async function loadAdmin() {
    if (!store.isAdmin() || adminGone) return;
    adminSeq += 1;
    const mine = adminSeq;
    pending += 1;
    try {
      const next = await api.get('/api/admin/chats');
      if (mine === adminSeq) applyAdmin(next);
    } catch (err) {
      if (err.handled) return;
      if (err.code === 'not_admin') {
        hideAdmin();
        return;
      }
      if (mine !== adminSeq) return;
      if (!adminView) {
        allWrap.hidden = false;
        columns.classList.add('with-all');
        fill(allWrap, h('h2', { class: 'all-chats-title' }, 'All chats'),
          h('div', { class: 'action-row' }, h('span', { class: 'note error' }, messageFor(err)),
            h('button', { type: 'button', class: 'btn btn-small', onclick: () => loadAdmin() }, 'Try again')));
      } else {
        adminRefreshFailed = true;
        setNote(adminNote, messageFor(err), 'error');
      }
    } finally {
      pending -= 1;
    }
  }

  async function load() {
    seq += 1;
    const mine = seq;
    if (!view) fill(band, h('span', { class: 'band-note' }, 'Reading your chats...'));
    pending += 1;
    try {
      const next = await api.get('/api/chat');
      if (mine === seq) apply(next);
    } catch (err) {
      if (mine !== seq || err.handled) return;
      if (!view) {
        loadErrorBand(band, err, load);
      } else {
        refreshFailed = true;
        setNote(topNote, messageFor(err), 'error');
      }
    } finally {
      pending -= 1;
    }
  }

  const refreshAll = () => {
    load();
    loadAdmin();
  };

  // Every 20 seconds, only while this page is on screen and the tab is visible; the timer ends
  // itself once the page has been replaced.
  function onVisible() {
    if (!root.isConnected) document.removeEventListener('visibilitychange', onVisible);
    else if (visible() && !pending) refreshAll();
  }
  const timer = setInterval(() => {
    if (!root.isConnected) {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    } else if (visible() && !pending) {
      refreshAll();
    }
  }, REFRESH_MS);
  document.addEventListener('visibilitychange', onVisible);

  refreshAll();
  return root;
}
