// The Chat page: the person's conversations after the draw, each a panel with its messages
// (oldest first) and a box to write. The Worker computes every label, so nothing here knows who
// anyone is. While the page is open and visible it reloads every 20 seconds, redrawing only the
// message logs that changed (so text typed in a box and the focus stay), and marks what it shows
// as read. An admin also gets "All chats" below: every pair's chat with real names, a box that
// posts as "Admin (<name>)" and a Remove per message, refreshed by the same tick. From 1100 px
// wide it sits to the right of the person's own chats (the CSS reads the layout's with-all class).
import { h, fill, setNote, screenBusy, focusFirst } from '../dom.js?v=1.7';
import { api } from '../api.js?v=1.7';
import { MESSAGES, messageFor } from '../messages.js?v=1.7';
import { makeRunner } from '../runner.js?v=1.7';
import { cleanChat, LIMITS } from '../limits.js?v=1.7';
import { formatChatTime } from '../dates.js?v=1.7';
import { loadErrorBand } from './band.js?v=1.7';
import { changedLine } from './packets.js?v=1.7';
import { textField, formErrorText, confirmRow } from './fields.js?v=1.7';
import * as store from '../store.js?v=1.7';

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
// guard; `onSent(value)` shows the Worker's answer after a send.
function makeComposer({ id, label, url, runner, onSent }) {
  const field = textField({ id, label, max: LIMITS.chatMax, tag: 'textarea', attrs: { rows: 3 } });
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
  return h('form', { class: 'chat-form', novalidate: true, onsubmit: (e) => { e.preventDefault(); post(); } },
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

export function renderChat({ note, refreshHeader }) {
  let view = null;
  let shownLayout = null;
  let seq = 0; // each load or send answer takes the next number; an older answer arriving late is dropped
  let refreshFailed = false;
  const composers = new Map(); // nodeId -> its composer form, kept across redraws so typed text survives
  const slots = new Map(); // nodeId -> the element holding that chat's log
  const marked = new Map(); // nodeId -> the newest message id already sent as read
  const shownLogs = new WeakMap(); // a log's element -> what it shows (see showLog)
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
      h('div', { class: 'heading-row' }, h('h1', { id: 'chat-title' }, 'Chat'), topNote),
      columns));

  // One stale 409 (the chat is no longer this person's): reload, and say why at the top.
  // Each panel has its own busy guard (a covering admin has several), so one panel's Send never
  // blocks another's; a double click in one panel still sends once.
  const onStale = async (err) => {
    setNote(topNote, messageFor(err), 'error');
    await load();
  };
  let pending = 0; // loads and read marks in flight: a tick or a visibility change waits for them

  // `labelOf` and `actionsOf` let the admin view show real names and a Remove per message.
  function logOf(c, labelOf = (m) => m.label, actionsOf = null) {
    if (!c.messages.length) return h('p', { class: 'note chat-empty' }, 'No messages yet.');
    return h('ol', { class: 'chat-log' }, c.messages.map((m) => {
      const when = formatChatTime(m.at);
      return h('li', { class: `chat-msg${m.mine ? ' mine' : ''}${m.removed ? ' removed' : ''}` },
        h('div', { class: 'chat-head' },
          h('strong', { class: 'chat-label' }, `${labelOf(m)}:`),
          ' ',
          when && h('span', { class: 'chat-time' }, when)),
        h('div', { class: 'chat-text' }, m.removed ? 'Removed by an admin.' : String(m.body)),
        actionsOf && actionsOf(m));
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
  const adminSlots = new Map(); // nodeId -> the element holding that chat's log
  const adminComposers = new Map(); // nodeId -> the chat's composer form, kept across redraws (its note and busy Send stay)
  const confirms = new Map(); // message id -> its Remove question, kept across redraws (an in-flight Remove keeps its busy button and note)
  const adminNote = h('span', { class: 'note', 'aria-live': 'polite' }); // beside "All chats": a failed refresh
  let adminRefreshFailed = false;
  // Send and Remove each have their own busy guard per chat, so one never skips the other silently.
  const adminRunner = () => makeRunner({
    busy: screenBusy(),
    onStale: async (err) => {
      setNote(topNote, messageFor(err), 'error');
      await loadAdmin();
    },
    onDenied: () => hideAdmin(),
  });
  const removeRunners = new Map(); // nodeId -> the busy guard of that chat's Removes
  const removeRunnerFor = (nodeId) => {
    if (!removeRunners.has(nodeId)) removeRunners.set(nodeId, adminRunner());
    return removeRunners.get(nodeId);
  };

  function hideAdmin() {
    adminGone = true;
    allWrap.hidden = true;
    columns.classList.remove('with-all');
    fill(allWrap);
  }

  // Real names for the admin: the Worker sends the author's name, or null once that person is gone.
  function adminLabel(m) {
    const name = m.author == null ? 'Removed name' : String(m.author);
    if (m.role === 'admin') return `Admin (${name})`;
    return `${name} (${m.role === 'node' ? 'Node' : 'Substation'})`;
  }

  const chatOf = (nodeId) => (adminView ? adminView.chats.find((c) => c.nodeId === nodeId) : null);

  // The Remove question for message `m` of chat `c`: Yes, Cancel and its note.
  function removeQuestion(c, m) {
    const note = h('span', { class: 'note row-note', 'aria-live': 'polite' });
    const yes = h('button', { type: 'button', class: 'btn btn-small btn-danger', 'data-yes': m.id }, 'Yes, remove');
    const cancel = h('button', { type: 'button', class: 'btn btn-small', 'data-cancel': m.id, onclick: () => {
      confirms.delete(m.id);
      drawAdminLog(c.nodeId);
      focusFirst(adminSlots.get(c.nodeId), `[data-remove="${m.id}"]`);
    } }, 'Cancel');
    yes.addEventListener('click', async () => {
      const res = await removeRunnerFor(c.nodeId)(yes, () => api.post(`/api/admin/chat-messages/${m.id}/remove`), { label: 'Removing...', note });
      if (!res.ok) return;
      confirms.delete(m.id);
      adminSeq += 1;
      applyAdmin(res.value);
      // The message has no buttons now: focus goes to the log, unless it is already somewhere else.
      const slot = adminSlots.get(c.nodeId);
      const now = document.activeElement;
      if (slot && (!now || now === document.body || slot.contains(now) || !now.isConnected)) slot.focus();
    });
    return h('div', { class: 'chat-actions' }, confirmRow({
      question: 'Remove this message? Everyone sees "Removed by an admin." instead.',
      yes,
      cancel,
      note,
    }));
  }

  function adminActions(c) {
    return (m) => {
      if (m.removed) return null;
      if (confirms.has(m.id)) return confirms.get(m.id);
      return h('div', { class: 'chat-actions' }, h('button', { type: 'button', class: 'btn btn-small', 'data-remove': m.id, onclick: () => {
        confirms.set(m.id, removeQuestion(c, m));
        drawAdminLog(c.nodeId);
        focusFirst(adminSlots.get(c.nodeId), `[data-cancel="${m.id}"]`);
      } }, 'Remove'));
    };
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

  function drawAdminLog(nodeId, stick = false) {
    const slot = adminSlots.get(nodeId);
    const c = chatOf(nodeId);
    if (!slot || !c || !adminOpen.has(nodeId)) return;
    // A Remove question opening or closing changes the log as much as a new message does.
    const sig = JSON.stringify([c.messages, c.messages.filter((m) => confirms.has(m.id)).map((m) => m.id)]);
    const key = focusKeyIn(slot);
    if (showLog(slot, sig, () => logOf(c, adminLabel, adminActions(c)), stick) && key) focusFirst(slot, key);
  }

  function adminComposer(c) {
    if (!adminComposers.has(c.nodeId)) {
      adminComposers.set(c.nodeId, makeComposer({
        id: `admin-chat-${c.nodeId}`,
        label: 'Message as admin',
        url: `/api/admin/chats/${c.nodeId}`,
        runner: adminRunner(),
        onSent: (value) => {
          adminSeq += 1;
          applyAdmin(value, c.nodeId);
        },
      }));
    }
    return adminComposers.get(c.nodeId);
  }

  function adminRow(c) {
    const bodyId = `admin-chat-body-${c.nodeId}`;
    const open = adminOpen.has(c.nodeId);
    const body = h('div', { class: 'admin-chat-body', id: bodyId, hidden: !open });
    const slot = h('div', { class: 'chat-scroll', tabindex: '0', role: 'region', 'aria-label': `${c.node}, messages` });
    adminSlots.set(c.nodeId, slot);
    const toggle = h('button', { type: 'button', class: 'admin-chat-toggle', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': bodyId, onclick: () => {
      const now = !adminOpen.has(c.nodeId);
      if (now) adminOpen.add(c.nodeId);
      else adminOpen.delete(c.nodeId);
      toggle.setAttribute('aria-expanded', now ? 'true' : 'false');
      body.hidden = !now;
      if (now) drawAdminLog(c.nodeId, true);
    } },
    h('span', { class: 'admin-chat-name' }, `${c.node} from ${c.santa == null ? 'nobody' : c.santa}`),
    c.covered && h('span', { class: 'badge badge-quiet' }, 'Covering'));
    body.append(slot, adminComposer(c));
    if (open) drawAdminLog(c.nodeId, true);
    return h('section', { class: 'admin-chat' }, toggle, body);
  }

  function drawAdminAll() {
    keepingFocus(() => {
      adminSlots.clear();
      fill(allWrap,
        h('div', { class: 'heading-row' }, h('h2', { class: 'all-chats-title' }, 'All chats'), adminNote),
        adminView.chats.length
          ? h('div', { class: 'admin-chats' }, adminView.chats.map(adminRow))
          : h('p', { class: 'note' }, 'No chats yet.'));
    });
  }

  function applyAdmin(next, stickNode = null) {
    if (!root.isConnected || adminGone) return;
    adminView = next;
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
      for (const c of next.chats) drawAdminLog(c.nodeId, c.nodeId === stickNode);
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
