// The admin page's Project Sponsor tab (v2.0, spec 4, 11 and 13): a summary table (per admin, how
// many projects they have Claimed and Bought, then Unclaimed, Sent back and the sums), then one
// card per request, in four groups (Waiting, oldest sent first; Claimed, by the claiming admin's
// name, then oldest claim first; Bought; Sent back, greyed). A card shows the Node, the Santa who
// sent it and when, its state at the top right ("Claimed by: (admin)"), the link and note, the
// Node's point of delivery (name and address with a Copy button), the pair's chat (the All chats
// pieces, views/chat.js) and the actions of its state: Claim and Send Project Back to Substation;
// once Claimed, Bought, Release Claim and Send Project Back for the admin who claimed it and Release
// Claim for the others; once Bought, the packet's status and pickup code, Save and Undo bought. A
// Claimed card whose Santa asked to take the project back says so in red, with their note, and
// any admin answers: Send Project Back or Keep Sponsorship. Every card also shows the packet's
// status, read-only. Release Claim, Undo bought, Send Project Back and Keep Sponsorship ask first
// in a window in the middle of the screen. On screen the state is "Claimed"; in the data and the
// routes it is `buying`.
// The tab reads GET /api/admin/sponsor when it opens; every action answers the same shape, which
// is drawn as the new state. Each action names the request by its Node and the time it was sent
// (Release Claim, Keep Sponsorship and a Claimed card's Send back also the claim's time, Undo
// bought the purchase's), so a card the Santa or another admin changed meanwhile is refused
// (stale) and the tab is read again.
import { h, fill, setNote, focusFirst } from '../dom.js?v=2.0';
import { api } from '../api.js?v=2.0';
import { messageFor } from '../messages.js?v=2.0';
import { cleanSendBack, cleanShortNote, cleanPacket, LIMITS, SANTA_STATUSES } from '../limits.js?v=2.0';
import { byName } from '../names.js?v=2.0';
import { formatNumericDate } from '../dates.js?v=2.0';
import { statusLabel, statusLamp } from '../status.js?v=2.0';
import { actionIcon } from '../icons.js?v=2.0';
import { lamp } from './lamp.js?v=2.0';
import { textField, cleanNoteField } from './fields.js?v=2.0';
import { sponsorLink } from './sponsor-box.js?v=2.0';
import { adminChatKit, chatLegend } from './chat.js?v=2.0';

const GROUPS = [
  { key: 'waiting', title: 'Waiting' },
  { key: 'buying', title: 'Claimed' },
  { key: 'bought', title: 'Bought' },
  { key: 'sent_back', title: 'Sent back', quiet: true },
];

// The point of delivery lines; the name and the address have a Copy button (the admin pastes them
// into Amazon's checkout).
const LOCKER = [
  { key: 'name', label: 'Locker name', copy: true },
  { key: 'address', label: 'Address', copy: true },
  { key: 'note', label: 'Locker note' },
];

// What to do when Copy could neither copy nor select the value.
const SELECT_HINT = 'Select the text, then press Ctrl+C.';

// The shared `received` words speak to the Santa ("Your Node..."); a card speaks about the Node.
const words = (err) => (err && err.code === 'received'
  ? 'The Node already confirmed they received it, so the status cannot change.'
  : messageFor(err));

const claimerName = (q) => (q.claimedBy ? q.claimedBy.name : 'the other admin');

// What a card and the summary call a claiming or buying admin who was deleted.
const REMOVED = '(removed)';

// A Claimed request whose Santa asked to take the project back, with no answer yet. A Worker from
// before the ask sends no `removal`: read as none.
const askedToRemove = (q) => q.state === 'buying' && q.removal === 'asked';

const SEND_BACK = 'Send Project Back to Substation';
const ASKING = 'Substation requesting to take back the project';

// Sentences more than one window says.
const LEFT_BEHIND = 'only when they left it behind.';
const CLAIM_AGAIN = 'It goes back to Waiting, so any admin can claim it.';
const RETURN_ORDER = 'Cancel or return the Amazon order if one was placed.';

// The actions that ask first: the window's heading word (also the card's button), the question,
// the optional `caution` (what still holds when the window asks about a delete instead), the Yes
// button, the busy label, the note after a 200, and `stamp`: what else the post names besides the
// sent time, so a card out of date never acts on a newer claim or purchase (409 wrong_state).
const WINDOWS = {
  release: {
    title: 'Release Claim',
    question: (q, mine) => (mine
      ? `Release your claim on ${q.node}'s request? ${CLAIM_AGAIN}`
      : `Release ${claimerName(q)}'s claim on ${q.node}'s request? Do this ${LEFT_BEHIND} ${CLAIM_AGAIN}`)
      + (askedToRemove(q) ? ' Their Santa asked to take it back: their ask ends, and they can withdraw it from Waiting.' : ''),
    caution: (q, mine) => (mine ? '' : ` ${claimerName(q)} claimed it: do this ${LEFT_BEHIND}`),
    yes: 'Yes, release',
    busy: 'Releasing...',
    done: 'Released. It is back in Waiting.',
    stamp: (q) => ({ claimedAt: q.claimedAt }),
  },
  'undo-bought': {
    title: 'Undo bought',
    question: (q) => `Undo Bought for ${q.node}'s request? It goes back to Waiting. ${RETURN_ORDER}`,
    caution: () => ` ${RETURN_ORDER}`,
    yes: 'Yes, undo bought',
    busy: 'Undoing...',
    done: 'Bought undone. It is back in Waiting.',
    stamp: (q) => ({ boughtAt: q.boughtAt }),
  },
  // From a Claimed card it names the claim too: an ask answered by an admin who did not claim it
  // must still be the claim the card showed.
  'send-back': {
    title: SEND_BACK,
    question: (q) => `Send ${q.node}'s request back to ${q.santa}? They see your reason and can send a new link.`,
    yes: 'Yes, send back',
    busy: 'Sending back...',
    done: (q) => `Sent back to ${q.santa}.`,
    stamp: (q) => (q.state === 'buying' ? { claimedAt: q.claimedAt } : {}),
  },
  // Any admin answers an open ask; the claim stays whose it was. Its note is optional.
  keep: {
    title: 'Keep Sponsorship',
    question: (q, mine) => `Keep sponsoring ${q.node}'s project? Their Santa asked to take it back. It stays claimed by ${mine ? 'you' : claimerName(q)}; the Santa sees your answer and note, and may ask again.`,
    yes: 'Yes, keep it',
    busy: 'Saving...',
    done: 'Kept. The Santa sees that the Project Sponsor keeps it.',
    stamp: (q) => ({ claimedAt: q.claimedAt }),
  },
};

// Release Claim, Undo bought and Send back delete the request instead of returning it when its
// sender is no longer the Node's Santa of record (the new Santa never sent that link). The window
// then asks only about that, with the action's own caution after it, and Send back asks for no
// reason (nobody would read it). Keep Sponsorship never deletes.
const CHANGED_QUESTION = (q) => `Delete ${q.node}'s request? Their Santa changed since it was sent, so it is deleted, not returned: the new Santa never sent that link.`;
const deletes = (q, kind) => kind !== 'keep' && !q.santaCurrent;

// The note after a window's action went through. A request gone from the answer was deleted, even
// when the card did not show why yet (its Santa changed while the window was open).
function doneText(q, kind, requests) {
  const { done } = WINDOWS[kind];
  if (!(requests || []).some((r) => r.nodeId === q.nodeId)) return `Deleted ${q.node}'s request: their Santa changed.`;
  return typeof done === 'function' ? done(q) : done;
}

const bySent = (a, b) => String(a.sentAt).localeCompare(String(b.sentAt)) || String(a.node).localeCompare(String(b.node));

// The claiming admin's name as a card and the summary show it. Claimed: by that name, then the
// oldest claim first.
const claimerOf = (q) => String((q.claimedBy && q.claimedBy.name) ?? REMOVED);
const byClaim = (a, b) => byName({ name: claimerOf(a) }, { name: claimerOf(b) })
  || String(a.claimedAt).localeCompare(String(b.claimedAt)) || bySent(a, b);

// The summary's admin rows: every current admin (`admins`, from the Worker; none from an older
// one), at zero too, and any claimer or buyer who is not one any more, named as their cards name
// them. Claimed counts Claimed cards by who claimed them, Bought counts Bought cards by who bought
// them. By name.
function adminRows(requests, admins) {
  const rows = new Map();
  const row = (name) => {
    const key = String(name);
    if (!rows.has(key)) rows.set(key, { name: key, claimed: 0, bought: 0 });
    return rows.get(key);
  };
  for (const a of Array.isArray(admins) ? admins : []) row(a.name);
  for (const q of requests) {
    if (q.state === 'buying') row(claimerOf(q)).claimed += 1;
    else if (q.state === 'bought') row(q.boughtBy ?? REMOVED).bought += 1;
  }
  return [...rows.values()].sort(byName);
}

// How many requests in an answer wait for an admin (the tab's and the header's count): Waiting, and
// Claimed with an open ask to take it back, as the Worker counts them (sponsorWaitingSql).
export const waitingCount = (requests) => (Array.isArray(requests)
  ? requests.filter((q) => q.state === 'waiting' || askedToRemove(q)).length : 0);

// `run`: the admin page's runner (its busy guard; not_admin turns the page to "Admins only.").
// `me`: the signed-in admin's id (their own claim offers Bought and Send back). `onCount(n)`: the
// waiting count of each answer, for the tab and the header. `onDenied`: what a not_admin on a
// chat Send or delete does (the page's own). Returns { el, tools, refresh(note) }: `tools` is
// Reload with its note at its left (or below the bar, placeTopNote), for the right end of the page's
// tab bar.
export function renderSponsorTab({ run, me, onCount = () => {}, onDenied = () => {} }) {
  let view = null;
  let seq = 0; // each read takes the next number; an older answer arriving late is dropped
  let win = null; // the open window: { dialog, body, nodeId, kind, busy }
  const cardNotes = new Map(); // nodeId -> { text, tone }, beside the card's actions, kept across redraws
  const cards = new Map(); // nodeId -> its card element on screen
  const myId = String(me ?? '');
  // Whether the signed-in admin claimed `q` (their own claim offers Bought and Send back).
  const isMine = (q) => Boolean(q.claimedBy) && String(q.claimedBy.id) === myId;

  const topNote = h('span', { class: 'note', 'aria-live': 'polite', tabindex: '-1' });
  const reload = h('button', { type: 'button', class: 'btn btn-small sp-reload', onclick: () => refresh() }, actionIcon('reload'), h('span', { class: 'sp-reload-word' }, 'Reload'));
  const tools = h('div', { class: 'sp-tools' }, topNote, reload);
  if (typeof ResizeObserver === 'function') new ResizeObserver(placeTopNote).observe(tools);
  const body = h('div', { class: 'sp-body' });
  const root = h('div', { class: 'sponsor-tab' }, body);

  // The pair's chat on each card: a Send or delete answers the admin chats, which redraw the logs
  // in place (the cards stay, so a box keeps its text and focus).
  const kit = adminChatKit({
    idPrefix: 'sp-chat',
    onAnswer: (value) => {
      if (!root.isConnected || !view || !value) return;
      view = { ...view, chats: value.chats };
      kit.setChats(value.chats);
      for (const q of view.requests) kit.drawLog(q.nodeId);
    },
    onStale: (err) => refresh(messageFor(err)),
    onDenied,
  });

  // The note beside Reload. It may not fit between the tabs and the button (a long one, or a narrow
  // window): then it hangs below the bar instead (app.css), over the page, so the bar never grows.
  // Its height then goes to --sp-note-h, which app.css adds to the page's scroll padding while it
  // hangs, so a focused control never sits behind it.
  function sayTop(text, tone) {
    setNote(topNote, text, tone);
    placeTopNote();
  }
  function placeTopNote() {
    tools.classList.remove('sp-note-hangs');
    if (topNote.offsetHeight > tools.offsetHeight) {
      tools.classList.add('sp-note-hangs');
      document.documentElement.style.setProperty('--sp-note-h', `${topNote.offsetHeight}px`); // as it hangs
    }
  }

  // ---------- reading ----------

  // Reads the requests and draws them. `note`: words to show beside Reload once drawn. A fresh
  // read drops every card's note (each was about the state before it, which may have moved on
  // since: another admin released the claim, the Santa sent again), except `keep`
  // ({ nodeId, text, tone }), the words of the stale refusal that asked for this read. A read
  // that fails changes nothing, notes included.
  async function refresh(note = '', keep = null) {
    seq += 1;
    const mine = seq;
    if (!view) fill(body, h('p', { class: 'note' }, 'Reading the requests...'));
    const res = await run(null, () => api.get('/api/admin/sponsor'), {
      onError: (err) => {
        if (mine !== seq) return;
        if (!view) {
          fill(body, h('div', { class: 'action-row' }, h('span', { class: 'note error' }, messageFor(err)),
            h('button', { type: 'button', class: 'btn btn-small', onclick: () => refresh() }, 'Try again')));
        } else {
          sayTop(messageFor(err), 'error');
        }
      },
    });
    if (!res.ok || mine !== seq) return false;
    cardNotes.clear();
    if (keep) cardNotes.set(keep.nodeId, { text: keep.text, tone: keep.tone });
    show(res.value);
    sayTop(note, note ? 'error' : null);
    return true;
  }

  // Draws an answer as the new state.
  function show(next) {
    if (!next || !Array.isArray(next.requests)) return;
    view = next;
    kit.setChats(next.chats);
    onCount(waitingCount(next.requests));
    draw();
  }

  // ---------- after an action ----------

  // A 200: the answer is drawn, and `text` shows beside the card (beside Reload when the card is
  // gone, as after a Release that deleted the request); the focus goes to the card's first
  // button, else its note.
  function land(value, nodeId, text) {
    seq += 1; // a read already in flight is older than this answer
    cardNotes.set(nodeId, { text, tone: 'ok' });
    sayTop('');
    show(value);
    placeNote(nodeId, text, 'ok');
  }

  // A stale refusal (the Santa changed or withdrew it, another admin acted, the packet moved):
  // the tab is read again and the words show beside the card, or beside Reload when it is gone.
  async function stale(nodeId, err) {
    closeWindow();
    const text = words(err);
    if (!(await refresh('', { nodeId, text, tone: 'error' }))) return;
    placeNote(nodeId, text, 'error');
  }

  function placeNote(nodeId, text, tone) {
    const el = cards.get(nodeId);
    if (el) {
      focusFirst(el, '.sp-actions button', '.sp-card-note');
      return;
    }
    cardNotes.delete(nodeId);
    sayTop(text, tone);
    topNote.focus();
  }

  // The runner options of a card's action: a stale refusal (409, flagged) or a not_claimer (a 403,
  // the card is out of date too) reads the tab again, any other refusal says its words through `say`.
  const actionOptions = (q, label, say) => ({
    label,
    onStale: (err) => stale(q.nodeId, err),
    onError: (err) => (err.code === 'not_claimer' ? stale(q.nodeId, err) : say(words(err))),
  });

  // ---------- a card ----------

  // A line of the point of delivery: its label and the value, then (name and address) a Copy button
  // with its note at its left. The note has a fixed place in the row (app.css), so nothing moves
  // when it shows; its words are short enough for it. "Not copied." keeps what to do (SELECT_HINT)
  // in its tooltip and, for a screen reader, in hidden words.
  function lockerRow(item, value) {
    const label = h('span', { class: 'sp-copy-label' }, item.label);
    if (!value || !item.copy) {
      return h('div', { class: 'sp-copy-row', 'data-copy': item.key }, label,
        h('span', { class: `sp-copy-value${value ? '' : ' sp-empty'}` }, value));
    }
    const note = h('span', { class: 'note sp-copy-note', 'aria-live': 'polite' });
    const shown = h('span', { class: 'sp-copy-value' }, value);
    const copy = h('button', { type: 'button', class: 'btn btn-small', 'aria-label': `Copy ${item.label.toLowerCase()}`, onclick: async () => {
      note.removeAttribute('title');
      try {
        await navigator.clipboard.writeText(value);
        setNote(note, 'Copied.', 'ok', 'sp-copy-note');
      } catch {
        // No clipboard here (as the grid code's Copy): the value is selected for Ctrl+C instead.
        let selected = false;
        try {
          const range = document.createRange();
          range.selectNodeContents(shown);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          selected = true;
        } catch { /* no selection either: the words say what to do */ }
        setNote(note, selected ? 'Press Ctrl+C.' : 'Not copied.', 'caution', 'sp-copy-note');
        if (!selected) {
          note.setAttribute('title', SELECT_HINT);
          note.append(h('span', { class: 'sr-only' }, ` ${SELECT_HINT}`));
        }
      }
    } }, 'Copy');
    return h('div', { class: 'sp-copy-row', 'data-copy': item.key }, label, shown, note, copy);
  }

  function lockerBlock(q) {
    const locker = q.locker || {};
    return h('div', { class: 'sp-locker' },
      h('div', { class: 'sub-head' },
        h('h5', { class: 'sp-sub' }, 'Point of delivery'),
        q.lockerChanged && h('span', { class: 'note error sp-locker-changed' }, 'Point of delivery changed since Bought')),
      LOCKER.map((item) => lockerRow(item, String(locker[item.key] || ''))));
  }

  // The state at the card's top right: who claimed or bought it, with the date beside it, or
  // "Sent back". A Waiting card has none.
  function stateTag(q) {
    const name = (who) => String(who == null ? REMOVED : who);
    const tag = (kind, words, at = null) => {
      const date = formatNumericDate(at);
      return h('p', { class: 'sp-tag' }, lamp(kind), h('span', {}, words, date && [' ', h('span', { class: 'note' }, date)]));
    };
    if (q.state === 'buying') return tag('yellow', `Claimed by: ${claimerOf(q)}`, q.claimedAt);
    if (q.state === 'bought') return tag('rainbow', `Bought by: ${name(q.boughtBy)}`, q.boughtAt);
    if (q.state === 'sent_back') return tag('red', 'Sent back');
    return null;
  }

  // The packet's status as it is now, read-only, on every card: an admin sees a Santa who already
  // shipped before buying (the Santa's own controls stay theirs until Claimed).
  function packetRow(q) {
    const status = (q.packet || {}).status;
    return h('div', { class: 'summary-row' }, h('dt', {}, 'Packet'),
      h('dd', { class: 'sp-status' }, lamp(statusLamp(status)), statusLabel(status)));
  }

  // The Bought card's packet controls: the status (never Received; it only shows, and the control
  // is off, once the Node confirmed) and the pickup code.
  function packetFields(q) {
    const packet = q.packet || {};
    const received = packet.status === 'energized';
    const select = h('select', { id: `sp-status-${q.nodeId}`, disabled: received },
      SANTA_STATUSES.map((s) => h('option', { value: s }, statusLabel(s))),
      received && h('option', { value: 'energized' }, statusLabel('energized')));
    select.value = packet.status || 'generating';
    const code = h('input', {
      id: `sp-code-${q.nodeId}`, type: 'text', autocomplete: 'off', spellcheck: 'false',
      maxlength: LIMITS.pickupCodeMax + 20,
    });
    code.value = packet.pickupCode || '';
    const el = h('div', { class: 'sp-packet' },
      h('div', { class: 'sp-field' }, h('label', { for: select.id }, 'Status'), select),
      h('div', { class: 'sp-field' }, h('label', { for: code.id }, 'Pickup code'), code));
    return { el, select, code, received };
  }

  function actionsRow(q) {
    const kept = cardNotes.get(q.nodeId);
    const note = h('span', { class: `note sp-card-note${kept ? ` ${kept.tone}` : ''}`, 'aria-live': 'polite', tabindex: '-1' }, kept ? kept.text : '');
    const say = (text) => {
      cardNotes.set(q.nodeId, { text, tone: 'error' });
      setNote(note, text, 'error', 'sp-card-note');
    };
    const button = (label, primary, onclick) => h('button', { type: 'button', class: `btn${primary ? ' btn-primary' : ''}`, onclick }, label);

    // A plain action (Claim, Bought): posts { sentAt } and draws the answer.
    const post = (path, label, busy, done) => {
      const b = button(label, true, async () => {
        cardNotes.delete(q.nodeId);
        const res = await run(b, () => api.post(`/api/admin/sponsor/${q.nodeId}/${path}`, { sentAt: q.sentAt }),
          { note, ...actionOptions(q, busy, say) });
        if (res.ok) land(res.value, q.nodeId, done);
      });
      return b;
    };
    const ask = (kind) => {
      const b = button(WINDOWS[kind].title, false, () => openWindow(q, kind, b));
      return b;
    };

    let buttons = [];
    let packet = null;
    let removal = null;
    if (q.state === 'waiting') {
      buttons = [post('buying', 'Claim', 'Claiming...', 'You claimed it. Mark it Bought once the order is placed.'), ask('send-back')];
    } else if (q.state === 'buying') {
      const asked = askedToRemove(q);
      buttons = isMine(q)
        ? [post('bought', 'Bought', 'Saving...', 'Marked Bought. Set the status and pickup code as it ships.'), ask('release'), !asked && ask('send-back')]
        : [ask('release')];
      // The Santa asked to take the project back: any admin answers (Send Project Back moves here
      // from the claimer's row, so it is never offered twice).
      removal = asked && h('div', { class: 'sp-removal' },
        h('p', { class: 'note error sp-asking' }, ASKING),
        q.askNote ? h('p', { class: 'sp-ask-note' }, `Note: ${q.askNote}`) : null,
        h('div', { class: 'action-row' }, ask('send-back'), ask('keep')));
    } else if (q.state === 'bought') {
      packet = packetFields(q);
      const save = button('Save', true, async () => {
        cardNotes.delete(q.nodeId);
        const send = { pickupCode: packet.code.value };
        if (!packet.received) send.status = packet.select.value;
        const clean = cleanPacket(send);
        if (!clean.ok) {
          say(Object.values(clean.errors)[0]);
          return;
        }
        const res = await run(save, () => api.put(`/api/admin/sponsor/${q.nodeId}/packet`, { sentAt: q.sentAt, ...clean.value }),
          { note, ...actionOptions(q, 'Saving...', say) });
        if (res.ok) land(res.value, q.nodeId, 'Saved.');
      });
      const packetNow = q.packet || {};
      const unshipped = packetNow.status === 'generating' && !packetNow.pickupCode;
      buttons = [save, unshipped && ask('undo-bought')];
    } else {
      // Sent back: nothing to do until the Santa sends again; only a kept note shows (as after Send back).
      return kept ? h('div', { class: 'action-row sp-actions' }, note) : [];
    }
    return [packet && packet.el, removal, h('div', { class: 'action-row sp-actions' }, buttons, note)];
  }

  function card(q) {
    const sent = formatNumericDate(q.sentAt);
    const chat = kit.chatOf(q.nodeId);
    const head = h('div', { class: 'sp-head' },
      h('div', { class: 'sp-who' },
        h('h4', { class: 'sp-node' }, String(q.node)),
        h('span', { class: 'sp-from' }, `From ${q.santa}`),
        sent && h('span', { class: 'note sp-sent' }, `Sent ${sent}`),
        !q.santaCurrent && h('span', { class: 'note caution' }, `Their Santa is now ${q.actingSanta == null ? 'nobody' : q.actingSanta}`)),
      stateTag(q));
    const main = h('div', { class: 'sp-main' },
      h('dl', { class: 'summary sp-details' },
        h('div', { class: 'summary-row' }, h('dt', {}, 'Amazon link'), h('dd', {}, sponsorLink(q.url, { short: true }))),
        q.note && h('div', { class: 'summary-row' }, h('dt', {}, 'Note'), h('dd', { class: 'sp-note' }, String(q.note))),
        q.state === 'sent_back' && q.reason && h('div', { class: 'summary-row' }, h('dt', {}, 'Sent back'),
          h('dd', { class: 'sp-reason' }, `Reason: ${q.reason}`)),
        packetRow(q)),
      lockerBlock(q),
      actionsRow(q));
    let chatEl = null;
    if (chat) {
      const slot = kit.slot(chat, `${q.node}'s chat`);
      chatEl = h('div', { class: 'sp-chat' },
        h('div', { class: 'heading-row' }, h('h5', { class: 'sp-sub' }, 'Chat'), chatLegend()),
        slot, kit.composer(chat));
    }
    const el = h('article', { class: 'sp-card', 'data-node': String(q.nodeId) }, head, main, chatEl);
    cards.set(q.nodeId, el);
    return el;
  }

  // The summary table at the top of the tab. Numbers right-aligned; a zero is muted. Unclaimed and
  // Sent back count in Total only.
  function summary() {
    const { requests } = view;
    const count = (state) => requests.filter((q) => q.state === state).length;
    const num = (n) => h('td', { class: n === 0 ? 'sp-num sp-zero' : 'sp-num' }, String(n));
    const blank = () => h('td', { class: 'sp-num' });
    const rowHead = (words, cls) => h('th', { scope: 'row', class: cls }, words);
    return h('table', { class: 'sp-summary' },
      h('caption', { class: 'sr-only' }, 'Projects by admin'),
      h('thead', {}, h('tr', {},
        h('th', { scope: 'col' }, 'Projects'),
        h('th', { scope: 'col', class: 'sp-num sp-claimed' }, 'Claimed'),
        h('th', { scope: 'col', class: 'sp-num sp-bought' }, 'Bought'),
        h('th', { scope: 'col', class: 'sp-num' }, 'Total'))),
      h('tbody', {},
        adminRows(requests, view.admins).map((r) => h('tr', {}, rowHead(r.name), num(r.claimed), num(r.bought), num(r.claimed + r.bought))),
        h('tr', {}, rowHead('Unclaimed', 'sp-unclaimed'), blank(), blank(), num(count('waiting'))),
        h('tr', {}, rowHead('Sent back', 'sp-sent-back'), blank(), blank(), num(count('sent_back')))),
      h('tfoot', {}, h('tr', {}, rowHead('All requests'), num(count('buying')), num(count('bought')), num(requests.length))));
  }

  function draw() {
    closeWindow(false);
    cards.clear();
    kit.clearSlots();
    if (view.phase !== 'drawn') {
      fill(body, h('p', { class: 'lede' }, 'Requests appear here once the grid is energized.'));
      return;
    }
    fill(body, summary(), GROUPS.map((g) => {
      const list = view.requests.filter((q) => q.state === g.key).sort(g.key === 'buying' ? byClaim : bySent);
      return h('section', { class: `sp-group${g.quiet ? ' sp-group-quiet' : ''}`, 'data-group': g.key },
        h('div', { class: 'heading-row' },
          h('h3', { class: 'sp-group-title' }, `${g.title} (${list.length})`),
          !list.length && h('span', { class: 'note' }, 'None.')),
        list.length > 0 && h('div', { class: 'sp-cards' }, list.map(card)));
    }));
    for (const q of view.requests) kit.drawLog(q.nodeId, true);
  }

  // ---------- the window (Release Claim, Undo bought, Send Project Back, Keep Sponsorship) ----------

  // A native modal dialog in the middle of the screen, as the Control Center's: its steel blue
  // band names the action and the Node; the question (a delete question when the action deletes
  // the request), Send back's reason box (none when it deletes) or Keep Sponsorship's optional note
  // box, Yes, Cancel and the note. Escape closes it as Cancel does, but not while Yes runs.
  function openWindow(q, kind, opener) {
    closeWindow(false);
    const action = WINDOWS[kind];
    const mine = isMine(q);
    const body = h('div', { class: 'cc-window-body' });
    const dialog = h('dialog', { class: 'cc-window', 'aria-labelledby': 'sp-window-title', 'aria-describedby': 'sp-window-text' },
      h('div', { class: 'band' }, h('h2', { id: 'sp-window-title', class: 'cc-window-title' }, `${action.title}: ${q.node}`)),
      body);
    const here = { dialog, nodeId: q.nodeId, opener, busy: false };
    win = here;
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (win === here && !here.busy) closeWindow();
    });
    dialog.addEventListener('close', () => { if (win === here) closeWindow(); });

    const note = h('span', { class: 'note cc-window-note', 'aria-live': 'polite' });
    const say = (text) => setNote(note, text, text ? 'error' : null, 'cc-window-note');
    const deleting = deletes(q, kind);
    // The window's words box: Send back's required reason (none when it deletes) or Keep
    // Sponsorship's optional note, posted as `key` when it holds any.
    const box = (id, label, key, clean) => ({
      field: textField({ id, label, max: LIMITS.sponsorReasonMax, tag: 'textarea', attrs: { rows: 3 } }), key, clean,
    });
    let textBox = null;
    if (kind === 'send-back' && !deleting) textBox = box('sp-reason', 'Reason (the Santa sees it)', 'reason', cleanSendBack);
    else if (kind === 'keep') textBox = box('sp-keep-note', 'Note for the Santa (optional)', 'note', cleanShortNote);
    const yes = h('button', { type: 'button', class: `btn ${textBox ? 'btn-primary' : 'btn-danger'}` }, deleting ? 'Yes, delete' : action.yes);
    const cancel = h('button', { type: 'button', class: 'btn', onclick: () => closeWindow() }, 'Cancel');
    yes.addEventListener('click', async () => {
      if (win !== here || here.busy) return;
      const extra = action.stamp(q);
      if (textBox) {
        const read = cleanNoteField(textBox.field, textBox.clean);
        if (!read.ok) return;
        if (read.value) extra[textBox.key] = read.value;
      }
      here.busy = true;
      cancel.disabled = true;
      say('');
      cardNotes.delete(q.nodeId);
      const res = await run(yes, () => api.post(`/api/admin/sponsor/${q.nodeId}/${kind}`, { sentAt: q.sentAt, ...extra }),
        actionOptions(q, action.busy, (text) => (win === here ? say(text) : null)));
      here.busy = false;
      cancel.disabled = false;
      if (res.ok) {
        closeWindow(false);
        land(res.value, q.nodeId, doneText(q, kind, res.value.requests));
      } else if (res.handled || (res.error && res.error.code === 'not_admin')) {
        closeWindow(false);
      } else if (win === here) {
        cancel.focus();
      }
    });

    fill(body,
      h('p', { id: 'sp-window-text', class: 'cc-window-text' },
        deleting ? CHANGED_QUESTION(q) + (action.caution ? action.caution(q, mine) : '') : action.question(q, mine)),
      textBox && textBox.field.el,
      h('div', { class: 'action-row cc-window-buttons' }, yes, cancel, note));
    root.append(dialog);
    dialog.showModal();
    if (textBox) textBox.field.control.focus();
    else cancel.focus();
  }

  // Closes the open window (posting nothing) and, unless `refocus` is false, puts the focus back
  // on the button that opened it, else the card's first button.
  function closeWindow(refocus = true) {
    const here = win;
    if (!here) return;
    win = null;
    if (here.dialog.open) here.dialog.close();
    here.dialog.remove();
    if (!refocus) return;
    if (here.opener && here.opener.isConnected) here.opener.focus();
    else if (cards.has(here.nodeId)) focusFirst(cards.get(here.nodeId), '.sp-actions button');
  }

  return { el: root, tools, refresh };
}
