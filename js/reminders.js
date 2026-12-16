// The admin's email reminders (the Email Reminders tab): who to remind and the words, with no DOM so Node
// tests can import it. Each list becomes one mailto link (recipients in BCC) the admin sends from
// their own mail app; the app sends nothing. The wording never names a Node or a Santa.

import { PACKET_STATUSES, REMINDER_KEYS, SPONSOR_LOCKED, cleanEmail } from './limits.js?v=2.0';

const GENERATING = PACKET_STATUSES[0]; // the first status: a packet not yet shipped

// Past about this many characters a mailto link gets unreliable, so the button copies instead.
export const MAILTO_MAX = 2000;

// 'missing' (no address, or only spaces), 'invalid' (fails the email check) or 'ok'.
function addressState(email) {
  const clean = cleanEmail(email);
  if (!clean.ok) return 'invalid';
  return clean.value === null ? 'missing' : 'ok';
}

const entry = (p) => ({ name: String(p.name), email: p.email ?? null, address: addressState(p.email) });

const LABELS = { generating: 'Still Generating', unread: 'Unread Chats', notAnswered: 'Not Answered Yet' };

// The three lists, always, in a fixed order. `data` is the admin state (people, phase, reminders),
// `siteUrl` the link put in each default body (location.origin + location.pathname).
export function reminderLists(data, siteUrl) {
  const people = Array.isArray(data && data.people) ? data.people : [];
  const saved = (data && data.reminders) || {};
  const link = String(siteUrl ?? '');
  const drawn = !!data && data.phase !== 'signup';
  // A packet still Generating: its acting Santa is the one to nudge, unless an admin covers the
  // Node (the covering admin is left out) or the Project Sponsor is buying or bought the Node's
  // gift (v2.0: the admins move that packet, and the Santa's switchboard refuses a status change).
  // `sponsor` on a person's row is the state of the request with them as the Node.
  const sending = new Set();
  for (const p of people) {
    if (p.receiving && p.receiving.status === GENERATING && !p.covered && p.santaId != null
      && !SPONSOR_LOCKED.includes(p.sponsor)) sending.add(p.santaId);
  }
  const spec = {
    generating: {
      who: drawn ? people.filter((p) => sending.has(p.id)) : [],
      emptyText: drawn ? 'No packets still Generating.' : 'Starts after the draw.',
      defaults: {
        subject: 'Secret Substation: your packet is still Generating',
        body: `Hi! Your Secret Substation packet still shows Generating. When it ships, update its status on your switchboard: ${link}`,
      },
    },
    unread: {
      who: drawn ? people.filter((p) => p.chatUnread > 0) : [],
      emptyText: drawn ? 'No unread chats.' : 'Chats open after the draw.',
      defaults: {
        subject: 'Secret Substation: you have a new chat message',
        body: `Hi! You have unread messages in your Secret Substation chat. Read them on the site: ${link}`,
      },
    },
    notAnswered: {
      who: people.filter((p) => !p.answer),
      emptyText: 'Everyone has answered.',
      defaults: {
        subject: 'Secret Substation: are you in?',
        body: `Hi! You have not answered the Secret Substation exchange yet. Say Yes or No on the site: ${link}`,
      },
    },
  };
  return REMINDER_KEYS.map((key) => {
    const s = spec[key];
    const text = saved[key];
    return {
      key,
      label: LABELS[key],
      people: s.who.map(entry),
      subject: text ? text.subject : s.defaults.subject,
      body: text ? text.body : s.defaults.body,
      saved: !!text,
      emptyText: s.emptyText,
    };
  });
}

// The addresses that pass the email check (the rest get no reminder).
export const usableAddresses = (list) => list.people.filter((p) => p.address === 'ok').map((p) => p.email);

// A mail link with the recipients in BCC; every part is encoded (the commas between addresses stay).
export function mailtoFor({ bcc, subject, body }) {
  const to = (bcc || []).map(encodeURIComponent).join(',');
  return `mailto:?bcc=${to}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
