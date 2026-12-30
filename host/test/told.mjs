// What a host tells the person's windows, heard or held back by a test. It goes two ways (host/src/transport.ts): notify,
// the same to all, and each, what is meant for each window (the chats' list and their events: host/src/chats/list-changes.ts).
/** From now on `f(method, params, send)` is called with each thing as it would be told (a list or an event: whole, as a
 *  window that asked for nothing else has it), also where no window is open. False from it holds that back; send() tells
 *  it later. Call what's returned to end it. */
export function hears(transport, f) {
  const { notify, each } = transport;
  transport.notify = (method, params, ...a) => { const send = () => notify(method, params, ...a); if (f(method, params, send) !== false) send(); };
  transport.each = (make) => { const m = make("(no window)"), send = () => each(make); if (!m || f(m.method, m.params, send) !== false) send(); };
  return () => { transport.notify = notify; transport.each = each; };
}
/** `f` done with nothing of it told to any window: what a page hasn't heard of. */
export function unheard(transport, f) { const end = hears(transport, () => false); try { return f(); } finally { end(); } }
