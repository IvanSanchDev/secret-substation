// Talks to the Worker. Adds the grid code and sign-in token from the store.
import * as store from './store.js?v=1.7';
import { MESSAGES } from './messages.js?v=1.7';

export class ApiError extends Error {
  constructor(status, code, data = {}) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
    this.handled = false; // true when api already sent the visitor to the gate or sign-in
  }
}

let handlers = { gate() {}, signin() {} };

// app.js registers how to show the gate and the sign-in screen (keeps api free of views).
export function setAuthHandlers(next) {
  handlers = { ...handlers, ...next };
}

const base = () => String((globalThis.SS_CONFIG && globalThis.SS_CONFIG.api) || '').trim().replace(/\/+$/, '');

// Header values must be plain ASCII or fetch throws before sending anything.
const headerSafe = (s) => /^[\x20-\x7E]*$/.test(s);

// opts.quiet (the background unread poll) skips the handlers: a refusal is returned as it is,
// the stored session and grid code are left alone, and the visitor is not sent anywhere.
function handle(err, { sentStoredCode, sentToken, quiet }) {
  if (quiet) return err;
  if (err.code === 'bad_grid_code' && sentStoredCode) {
    store.remove('gridCode');
    err.handled = true;
    handlers.gate('The grid code changed. Ask an admin for the new one.');
  } else if (err.code === 'not_signed_in') {
    store.clearSession();
    err.handled = true;
    handlers.signin(sentToken ? MESSAGES.not_signed_in : '');
  }
  return err;
}

// opts.gridCode tries a code that is not stored yet (the gate); a refusal then is not
// treated as "the code changed". opts.quiet leaves the session and the screen alone on a refusal.
async function request(method, path, body, opts = {}) {
  const override = opts.gridCode !== undefined;
  const gridCode = override ? opts.gridCode : store.get('gridCode');
  const token = store.get('token');
  const sent = { sentStoredCode: !override && Boolean(gridCode), sentToken: Boolean(token), quiet: Boolean(opts.quiet) };
  // No Worker address: fail closed, so the grid code is never sent to the page's own host.
  if (!base()) throw new ApiError(0, 'offline');
  const headers = { Accept: 'application/json' };
  if (gridCode) {
    if (!headerSafe(gridCode)) throw handle(new ApiError(403, 'bad_grid_code'), sent);
    headers['X-Grid-Code'] = gridCode;
  }
  if (token) headers.Authorization = `Bearer ${token}`;
  const init = { method, headers, cache: 'no-store' };
  if (opts.signal) init.signal = opts.signal;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(base() + path, init);
  } catch {
    throw new ApiError(0, 'offline');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.ok) return data;
  const code = data && typeof data.error === 'string' ? data.error : `http_${res.status}`;
  throw handle(new ApiError(res.status, code, data || {}), sent);
}

export const api = {
  get: (path, opts) => request('GET', path, undefined, opts),
  post: (path, body, opts) => request('POST', path, body, opts),
  put: (path, body, opts) => request('PUT', path, body, opts),
  patch: (path, body, opts) => request('PATCH', path, body, opts),
  del: (path, opts) => request('DELETE', path, undefined, opts),
};

