// Dates and times in the words the site shows them. No DOM and no imports, so Node tests (and
// messages.js) can use them. Each returns null for a missing or unreadable value.

const readable = (value) => typeof value === 'string' && value !== '';

function dateOf(iso) {
  if (!readable(iso)) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

const timeOf = (date) => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

// "2026-12-10" -> "Thu, Dec 10" (read as a calendar date, never shifted by time zone).
export function formatDrawDate(ymd) {
  const m = readable(ymd) ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd) : null;
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// "2026-12-02T15:45:00.000Z" -> "Dec 2" (the local calendar date).
export function formatShortDate(iso) {
  const date = dateOf(iso);
  return date ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null;
}

// "2026-12-02T15:45:00.000Z" -> "12/02/26" (the local calendar date; the Control Center's narrow date).
export function formatNumericDate(iso) {
  const date = dateOf(iso);
  return date ? date.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: '2-digit' }) : null;
}

// "2026-12-04T15:45:00.000Z" -> "12/04/26 3:45 PM" (a chat message's time, local).
export function formatChatTime(iso) {
  const date = dateOf(iso);
  if (!date) return null;
  const day = date.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: '2-digit' });
  return `${day} ${timeOf(date)}`;
}

// "2026-12-02T15:45:00.000Z" -> "Dec 2, 2026", or "Dec 2, 2026, 3:45 PM" withTime.
export function formatWhen(iso, withTime) {
  const date = dateOf(iso);
  if (!date) return null;
  const day = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return withTime ? `${day}, ${timeOf(date)}` : day;
}

// "2026-12-02T15:45:00.000Z" -> "3:45 PM" today, or "Thu, Dec 10, 3:45 PM" on another day.
export function formatUntil(iso) {
  const date = dateOf(iso);
  if (!date) return null;
  const time = timeOf(date);
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
}
