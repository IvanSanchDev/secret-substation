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
  keyMin: 4,
  keyMax: 6,
  body: 8192,
};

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

const ORDINALS = ['first', 'second', 'third'];

export function cleanSignup(body) {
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
  const l = b.locker && typeof b.locker === 'object' ? b.locker : {};
  const name = take('lockerName', l.name, 1, LIMITS.lockerNameMax,
    'Add a name for the point of delivery.', `Keep the name to ${LIMITS.lockerNameMax} characters or fewer.`);
  const address = take('lockerAddress', l.address, 1, LIMITS.lockerAddressMax,
    'Add an address for the point of delivery.', `Keep the address to ${LIMITS.lockerAddressMax} characters or fewer.`);
  const note = take('lockerNote', l.note, 0, LIMITS.lockerNoteMax,
    '', `Keep the note to ${LIMITS.lockerNoteMax} characters or fewer.`);
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { answer: 'yes', facts, locker: { name, address, note } } };
}
