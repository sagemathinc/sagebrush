// What a host tells the person's windows, heard or held back by a test. It goes two ways (host/src/transport.ts): notify,
// the same to all, and each, what is meant for each window (the chats' list and their events: host/src/chats/list-changes.ts).
import { until } from "./kit.mjs";

/** From now on `f(method, params, send)` is called with each thing as it would be told (a list or an event: whole, as a
 *  window that asked for nothing else has it), also where no window is open. False from it holds that back; send() tells
 *  it later. Call what's returned to end it. */
export function hears(transport, f) {
  const { notify, each } = transport;
  transport.notify = (method, params, ...a) => { const send = () => notify(method, params, ...a); if (f(method, params, send) !== false) send(); };
  transport.each = (make) => { const m = make("(no window)"), send = () => each(make); if (!m || f(m.method, m.params, send) !== false) send(); };
  return () => { transport.notify = notify; transport.each = each; };
}
/** `f`, which changes the list, done with nothing of it told to any window: what a page hasn't heard of. (The list may be told
 *  a moment after it changed: that is waited for.) */
export async function unheard(transport, f) {
  let list = false;
  const end = hears(transport, (method) => { if (method === "chat.list") list = true; return false; });
  try { const r = f(); if (!(await until(() => list))) throw new Error("the list didn't change"); return r; } finally { end(); }
}
