// The locker finder's addresses: a Google Maps embed of Amazon Lockers near a place, and the
// full search. No DOM, so Node tests can use them. Nothing loads from Google until the person asks.

const query = (place) => {
  const where = String(place ?? '').trim();
  return where ? encodeURIComponent(`Amazon Locker near ${where}`) : null;
};

// The embed address for `place` (a city or ZIP), or null when the box is blank. The embed pins
// one place only, so the form also links to the full search.
export function lockerMapUrl(place) {
  const q = query(place);
  return q && `https://www.google.com/maps?q=${q}&output=embed`;
}

// The full Google Maps search, which lists every Amazon Locker near `place` with its name and
// address (opened in a new tab), or null when the box is blank.
export function lockerSearchUrl(place) {
  const q = query(place);
  return q && `https://www.google.com/maps/search/${q}`;
}
