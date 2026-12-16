// Shared field limits and validation. No imports: loaded by the browser and bundled into the Worker.
export const LIMITS = {
  nameMax: 60,
  factMax: 200,
  factCount: 3,
  lockerNameMax: 80,
  lockerAddressMax: 200,
  lockerNoteMax: 200,
  gridCodeMin: 4,
  gridCodeMax: 40,
  // The gift limit an admin sets in Settings: whole dollars, 1 to this.
  giftLimitMax: 999,
  // The dollars a plate says when no gift limit is set.
  giftLimitDefault: 25,
  keyMin: 4,
  keyMax: 6,
  pickupCodeMax: 40,
  packetNotesMax: 300,
  chatMax: 1000,
  emailMax: 254,
  // The most read marks one POST /api/chat/read may carry (the site sends them in chunks of this).
  chatReadsMax: 20,
  body: 8192,
  // The most bytes one pasted list of addresses may carry: 200 lines, each sent as the line, the name
  // and the address (up to pasteLineMax characters each), with room for multi-byte text.
  pasteBody: 524288,
  // At most this many lines in one paste, each (as the line, the name and the address) this long.
  pasteLines: 200,
  pasteLineMax: 400,
  // A saved reminder text (admin Email Reminders tab): its subject and its message.
  reminderSubjectMax: 150,
  reminderBodyMax: 1000,
  // Project Sponsor (v2.0): the Amazon link, the Santa's note to the admins, an admin's reason for sending back.
  sponsorUrlMax: 500,
  sponsorNoteMax: 300,
  sponsorReasonMax: 200,
};

// The reminder texts an admin can save, one per kind of reminder.
export const REMINDER_KEYS = ['generating', 'unread', 'notAnswered'];

// The states of a Project Sponsor request, in the order it moves through them.
export const SPONSOR_STATES = ['waiting', 'sent_back', 'buying', 'bought'];

// The request states in which the Project Sponsor, not the Santa, has the packet: Claimed (stored
// `buying`) and Bought. Its status and pickup code are theirs then, and the Santa cannot withdraw.
export const SPONSOR_LOCKED = ['buying', 'bought'];

// A packet's status keys, in the order a packet moves through them. The keys stay as stored;
// the words are in status.js ("energized" reads Received).
export const PACKET_STATUSES = ['generating', 'transmission', 'delivered', 'energized'];

// The statuses the Santa may set. The last one, Received ("energized"), is the Node's alone:
// they set it by confirming they received the packet.
export const SANTA_STATUSES = ['generating', 'transmission', 'delivered'];

// The fewest people who said Yes that the grid energizes with. With exactly 3, everyone could
// work out their Santa by elimination.
export const DRAW_MIN = 4;

// The phrase an admin types to close the season (the admin page and the Worker share it).
export const CLOSE_PHRASE = 'CLOSE SEASON';

const trim = (v) => (typeof v === 'string' ? v.trim() : '');

export function isValidKey(key) {
  return typeof key === 'string' && /^\d{4,6}$/.test(key);
}

function cleanText(raw, min, max, emptyMsg, longMsg) {
  const value = trim(raw);
  if (value.length < min) return { ok: false, value, error: emptyMsg };
  if (value.length > max) return { ok: false, value, error: longMsg };
  return { ok: true, value, error: null };
}

// Runs of spaces, tabs and line breaks inside a name become one space, so the name key does too.
export function cleanName(name) {
  const squeezed = typeof name === 'string' ? name.replace(/\s+/g, ' ') : name;
  return cleanText(squeezed, 1, LIMITS.nameMax, 'Enter a name.', `Keep the name to ${LIMITS.nameMax} characters or fewer.`);
}

// Printable ASCII only: the code travels in an HTTP header, which cannot carry other characters.
export function cleanGridCode(code) {
  const result = cleanText(
    code,
    LIMITS.gridCodeMin,
    LIMITS.gridCodeMax,
    `The grid code is at least ${LIMITS.gridCodeMin} characters.`,
    `The grid code is at most ${LIMITS.gridCodeMax} characters.`,
  );
  if (result.ok && !/^[\x20-\x7E]+$/.test(result.value)) {
    return { ok: false, value: result.value, error: 'Use letters, digits and keyboard symbols only (no accents or emoji).' };
  }
  return result;
}

// The gift limit: a whole number of dollars from 1 to LIMITS.giftLimitMax.
const inGiftRange = (n) => Number.isInteger(n) && n >= 1 && n <= LIMITS.giftLimitMax;
// Plain digits (at most three) as a number; anything else as NaN, which is never in range.
const giftDigits = (s) => (typeof s === 'string' && /^\d{1,3}$/.test(s) ? Number(s) : NaN);
const GIFT_LIMIT_ERROR = 'Enter whole dollars, like 30.';

// The gift limit (admin Settings): whole dollars from 1 to LIMITS.giftLimitMax, sent as text
// (trimmed) or a number. `value` is a number; empty or null clears it (value null).
export function cleanGiftLimit(raw) {
  const text = typeof raw === 'string' ? raw.trim() : raw;
  if (text === null || text === undefined || text === '') return { ok: true, value: null, error: null };
  const value = typeof text === 'number' ? text : giftDigits(text);
  return inGiftRange(value) ? { ok: true, value, error: null } : { ok: false, value: null, error: GIFT_LIMIT_ERROR };
}

// The settings row as stored: plain digits for 1 to 999 read as a number; anything else (left by
// the v1.6 free-text field) reads as unset.
export function storedGiftLimit(raw) {
  const value = giftDigits(raw);
  return inGiftRange(value) ? value : null;
}

// The dollars a plate or sentence says: the limit, else the default.
export function giftDollars(giftLimit) {
  return inGiftRange(giftLimit) ? giftLimit : LIMITS.giftLimitDefault;
}

// A plate's words: the gift limit an admin set, else the default ($25), about one packet or,
// with `plural`, packets in general.
export function plateWords(giftLimit, { plural = false } = {}) {
  return `${plural ? 'Energy packets' : 'Energy packet'} rated $${giftDollars(giftLimit)} max`;
}

const ORDINALS = ['first', 'second', 'third'];

// `opts.email`: a Yes also needs a good address (the Yes form and the answer route ask for it;
// the demo Nodes, made by the Worker, do not). A No never needs one.
export function cleanSignup(body, opts = {}) {
  const errors = {};
  const b = body && typeof body === 'object' ? body : {};
  if (b.answer !== 'yes' && b.answer !== 'no') {
    return { ok: false, errors: { answer: 'Choose yes or no.' } };
  }
  if (b.answer === 'no') {
    return { ok: true, value: { answer: 'no', facts: [], locker: { name: '', address: '', note: '' } } };
  }
  // Cleans one field; a problem is recorded under `key` and the trimmed value is returned either way.
  const take = (key, raw, min, max, emptyMsg, longMsg) => {
    const c = cleanText(raw, min, max, emptyMsg, longMsg);
    if (!c.ok) errors[key] = c.error;
    return c.value;
  };
  const rawFacts = Array.isArray(b.facts) ? b.facts : [];
  const facts = [];
  for (let i = 0; i < LIMITS.factCount; i++) {
    facts.push(take(`fact${i + 1}`, rawFacts[i], 1, LIMITS.factMax,
      `Add a ${ORDINALS[i]} fact.`, `Keep each fact to ${LIMITS.factMax} characters or fewer.`));
  }
  let email;
  if (opts.email) {
    const e = cleanEmail(b.email);
    if (!e.ok) errors.email = e.error;
    else if (e.value === null) errors.email = 'Add an email address for reminders.';
    else email = e.value;
  }
  const l = b.locker && typeof b.locker === 'object' ? b.locker : {};
  const name = take('lockerName', l.name, 1, LIMITS.lockerNameMax,
    'Add a name for the point of delivery.', `Keep the name to ${LIMITS.lockerNameMax} characters or fewer.`);
  const address = take('lockerAddress', l.address, 1, LIMITS.lockerAddressMax,
    'Add an address for the point of delivery.', `Keep the address to ${LIMITS.lockerAddressMax} characters or fewer.`);
  const note = take('lockerNote', l.note, 0, LIMITS.lockerNoteMax,
    '', `Keep the note to ${LIMITS.lockerNoteMax} characters or fewer.`);
  if (Object.keys(errors).length) return { ok: false, errors };
  const value = { answer: 'yes', facts, locker: { name, address, note } };
  if (opts.email) value.email = email;
  return { ok: true, value };
}

// The words for an address that is not one (the Worker and the site share them).
export const EMAIL_FORMAT_ERROR = 'Enter an address like name@example.com.';

// An email address: trimmed and lower-cased; empty clears it (value null). Only a simple
// something@something.something check, as the address is for a mail link, not for delivery rules.
export function cleanEmail(raw) {
  if (raw === null || raw === undefined) return { ok: true, value: null, error: null };
  if (typeof raw !== 'string') return { ok: false, value: null, error: EMAIL_FORMAT_ERROR };
  const value = raw.trim().toLowerCase();
  if (value === '') return { ok: true, value: null, error: null };
  if (value.length > LIMITS.emailMax) {
    return { ok: false, value, error: `Keep the address to ${LIMITS.emailMax} characters or fewer.` };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { ok: false, value, error: EMAIL_FORMAT_ERROR };
  }
  return { ok: true, value, error: null };
}

// Pasted lines of "Name, address" as [{ line, name, email }], blank lines skipped. A line splits
// at a tab (two Excel columns), else as "Name <address>" (how Outlook copies a person), else at
// its last comma (a name may hold commas, an address never does). A line with none of these
// keeps its whole text as the name and an empty address. `line` is the line as pasted, trimmed.
export function parseAddressLines(text) {
  const out = [];
  for (const raw of String(text ?? '').split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let name = line;
    let email = '';
    const angle = /^(.*)<([^<>]*)>$/.exec(line);
    if (line.includes('\t')) {
      const parts = line.split('\t').map((x) => x.trim());
      name = parts[0];
      email = parts.slice(1).find(Boolean) || '';
    } else if (angle) {
      name = angle[1].trim().replace(/^"(.*)"$/, '$1').trim();
      email = angle[2].trim();
    } else if (line.includes(',')) {
      const at = line.lastIndexOf(',');
      name = line.slice(0, at).trim();
      email = line.slice(at + 1).trim();
    }
    out.push({ line, name, email });
  }
  return out;
}

// A chat message: the ends trimmed, line breaks inside kept, 1 to LIMITS.chatMax characters.
export function cleanChat(raw) {
  return cleanText(raw, 1, LIMITS.chatMax, 'Write a message first.',
    `Keep the message to ${LIMITS.chatMax} characters or fewer.`);
}

// A saved reminder text. The subject: runs of whitespace (line breaks included) become one space.
// The message: line breaks become \n, the ends are trimmed, inner line breaks stay.
// Answers { ok: true, value: { subject, body } } or { ok: false, errors: { subject?, body? } }.
export function cleanReminder(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const subject = cleanText(typeof r.subject === 'string' ? r.subject.replace(/\s+/g, ' ') : '', 1,
    LIMITS.reminderSubjectMax, 'Write a subject first.',
    `Keep the subject to ${LIMITS.reminderSubjectMax} characters or fewer.`);
  const body = cleanText(typeof r.body === 'string' ? r.body.replace(/\r\n|\r/g, '\n') : '', 1,
    LIMITS.reminderBodyMax, 'Write a message first.',
    `Keep the message to ${LIMITS.reminderBodyMax} characters or fewer.`);
  const errors = {};
  if (!subject.ok) errors.subject = subject.error;
  if (!body.ok) errors.body = body.error;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { subject: subject.value, body: body.value } };
}

// A packet change from the Santa. Every field is optional; only the ones given are returned.
// The status is one the Santa may set (never Received). The pickup code and notes may be empty.
export function cleanPacket(body) {
  const b = body && typeof body === 'object' ? body : {};
  const value = {};
  const errors = {};
  if (b.status !== undefined) {
    if (SANTA_STATUSES.includes(b.status)) value.status = b.status;
    else if (b.status === 'energized') errors.status = 'Only your Node can mark it Received.';
    else errors.status = 'Choose a status.';
  }
  const text = (key, max, longMsg) => {
    if (b[key] === undefined) return;
    if (typeof b[key] !== 'string') {
      errors[key] = longMsg;
      return;
    }
    const c = cleanText(b[key], 0, max, '', longMsg);
    if (c.ok) value[key] = c.value;
    else errors[key] = c.error;
  };
  text('pickupCode', LIMITS.pickupCodeMax, `Keep the pickup code to ${LIMITS.pickupCodeMax} characters or fewer.`);
  text('notes', LIMITS.packetNotesMax, `Keep the notes to ${LIMITS.packetNotesMax} characters or fewer.`);
  return { ok: Object.keys(errors).length === 0, value, errors };
}

const SPONSOR_URL_ERROR = 'Paste an Amazon link (amazon.com, a.co or amzn.to).';

// An Amazon link: https only, no user name or password, host amazon.com, a subdomain of it, a.co
// or amzn.to, and no whitespace inside (the ends are trimmed first).
export function isAmazonUrl(raw) {
  if (typeof raw !== 'string') return false;
  const text = raw.trim();
  if (!text || /\s/.test(text)) return false;
  let url;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return host === 'amazon.com' || host.endsWith('.amazon.com') || host === 'a.co' || host === 'amzn.to';
}

// A Project Sponsor request from the Santa: the Amazon link (required) and a note for the admins
// (optional, null when empty). Answers { ok: true, value: { url, note } } or { ok: false, errors: { url?, note? } }.
export function cleanSponsor(body) {
  const b = body && typeof body === 'object' ? body : {};
  const errors = {};
  const url = trim(b.url);
  if (!isAmazonUrl(url)) errors.url = SPONSOR_URL_ERROR;
  else if (url.length > LIMITS.sponsorUrlMax) errors.url = `Keep the link to ${LIMITS.sponsorUrlMax} characters or fewer.`;
  const note = cleanText(typeof b.note === 'string' ? b.note : '', 0, LIMITS.sponsorNoteMax, '',
    `Keep the note to ${LIMITS.sponsorNoteMax} characters or fewer.`);
  if (!note.ok) errors.note = note.error;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { url, note: note.value || null } };
}

// What a note that is not text (a number, a list) answers.
const NOTE_TEXT_ERROR = 'Write the note as text.';

// An optional short note (hands-on round 2): the Santa's with an ask to take back the project, the
// admin's with Keep Sponsorship. Trimmed; absent or blank is null; at most LIMITS.sponsorReasonMax
// characters; anything but text is refused with its own words. Answers { ok: true, value } or
// { ok: false, error }.
export function cleanShortNote(raw) {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: NOTE_TEXT_ERROR };
  const longMsg = `Keep the note to ${LIMITS.sponsorReasonMax} characters or fewer.`;
  const c = cleanText(raw, 0, LIMITS.sponsorReasonMax, '', longMsg);
  return c.ok ? { ok: true, value: c.value || null } : { ok: false, error: c.error };
}

// An admin's reason for sending a request back: required, at most LIMITS.sponsorReasonMax characters.
export function cleanSendBack(raw) {
  const c = cleanText(raw, 1, LIMITS.sponsorReasonMax, 'Write a reason first.',
    `Keep the reason to ${LIMITS.sponsorReasonMax} characters or fewer.`);
  return c.ok ? { ok: true, value: c.value } : { ok: false, error: c.error };
}
