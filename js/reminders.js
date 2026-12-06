// The admin's email reminders (Control Center): who to remind and the words, with no DOM so Node
// tests can import it. Each list becomes one mailto link (recipients in BCC) the admin sends from
// their own mail app; the app sends nothing. The wording never names a Node or a Santa.

import { PACKET_STATUSES } from './limits.js';

const GENERATING = PACKET_STATUSES[0]; // the first status: a packet not yet shipped

// Past about this many characters a mailto link gets unreliable, so the button copies instead.
export const MAILTO_MAX = 2000;

const entry = (p) => ({ name: String(p.name), email: p.email ?? null });

// The lists that apply to this phase. `data` is the admin state (people, phase), `siteUrl` the
// link put in each body (location.origin + location.pathname).
export function reminderLists(data, siteUrl) {
  const people = Array.isArray(data && data.people) ? data.people : [];
  const link = String(siteUrl ?? '');
  if (!data || data.phase === 'signup') {
    return [{
      key: 'notAnswered',
      label: 'Not answered yet',
      people: people.filter((p) => !p.answer).map(entry),
      subject: 'Secret Substation: are you in?',
      body: `Hi! You have not answered the Secret Substation exchange yet. Say Yes or No on the site: ${link}`,
    }];
  }
  // A packet still Generating: its acting Santa is the one to nudge, unless an admin covers the
  // Node (the covering admin is left out).
  const sending = new Set();
  for (const p of people) {
    if (p.receiving && p.receiving.status === GENERATING && !p.covered && p.santaId != null) sending.add(p.santaId);
  }
  return [
    {
      key: 'generating',
      label: 'Still Generating',
      people: people.filter((p) => sending.has(p.id)).map(entry),
      subject: 'Secret Substation: your packet is still Generating',
      body: `Hi! Your Secret Substation packet still shows Generating. When it ships, update its status on your switchboard: ${link}`,
    },
    {
      key: 'unread',
      label: 'Unread chat',
      people: people.filter((p) => p.chatUnread > 0).map(entry),
      subject: 'Secret Substation: you have a new chat message',
      body: `Hi! You have unread messages in your Secret Substation chat. Read them on the site: ${link}`,
    },
  ];
}

// A mail link with the recipients in BCC; every part is encoded (the commas between addresses stay).
export function mailtoFor({ bcc, subject, body }) {
  const to = (bcc || []).map(encodeURIComponent).join(',');
  return `mailto:?bcc=${to}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
