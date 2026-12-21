// Signing out forgets this browser's hosts: every host record (the hosts' pinned keys, hosts.ts), this browser's
// device key (device-key.ts), and every open host connection, in this tab and in this site's other tabs. The next
// person to sign in on this browser then can't reach those hosts: there's nothing to find them by, and no key they
// know. (A host still lists the old key until it's removed there, or let go after 90 days unused; nothing can use it.)
// - Light: no Noise code, so a page's account menu can import it without loading the host client.
// - Every connection host-client.ts opens is tracked here while it's open, so forgetHosts closes it.
// - The other tabs hear it on a BroadcastChannel (and from the records' removal, a storage event): each drops its
//   links, and a connection still getting ready when it heard opens no socket.
// - Nothing paired: the same steps, each doing nothing. Twice: the same.

/** The host records' localStorage key (hosts.ts). */
export const HOSTS_KEY = "sb-hosts-v1";
/** The device key's IndexedDB database (device-key.ts). */
export const DEVICE_DB = "sagebrush-host-device-v1";
/** Where a sign-out tells this site's other tabs. */
export const FORGET_CHANNEL = "sagebrush-hosts-forget";
/** Dispatched on window once this tab has dropped its host links, for whatever shows the hosts. */
export const HOSTS_FORGOTTEN = "sb-hosts-forgotten";

type Links = { open: Set<() => void>; epoch: number; listening: boolean; chan?: BroadcastChannel };
// (one set per page: a chunk with its own copy of this module shares it, by this key)
const KEY = Symbol.for("sagebrush.hostLinks");
const g = globalThis as any;
const links: Links = (g[KEY] ??= { open: new Set(), epoch: 0, listening: false });

/** Track an open (or opening) host connection: `close` ends it. Returns the untrack, for when it ends by itself. */
export function trackLink(close: () => void): () => void {
  links.open.add(close);
  return () => { links.open.delete(close); };
}

/** Bumped by every forget: a connection still getting ready (no socket yet, so not tracked) opens none, and a pairing
 *  under way keeps nothing. */
export const linkEpoch = (): number => links.epoch;

/** Close every host connection in this tab (this tab heard a sign-out, its own or another tab's). */
function dropLinks() {
  links.epoch++;
  const all = [...links.open];
  links.open.clear();
  for (const close of all) { try { close(); } catch {} }
  try { if (typeof window !== "undefined") window.dispatchEvent(new Event(HOSTS_FORGOTTEN)); } catch {}
}

function listen() {
  if (links.listening) return;
  links.listening = true;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      links.chan = new BroadcastChannel(FORGET_CHANNEL);
      links.chan.onmessage = () => dropLinks();
      // (outside a page (Bun, Node: the tests) the channel doesn't hold the process open)
      (links.chan as any).unref?.();
    }
  } catch {}
  try {
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (e) => {
        // (the records removed, which only a forget does (a Forget of the last host leaves "[]"), or this site's whole
        //  storage cleared)
        if ((e.key === HOSTS_KEY && e.newValue === null) || e.key === null) dropLinks();
      });
    }
  } catch {}
}
listen();

const deleteDb = (name: string) => new Promise<void>((done) => {
  try {
    const r = indexedDB.deleteDatabase(name);
    // (blocked: another tab has it open for a moment (device-key.ts closes it after each use); the deletion goes on
    //  once it's closed, so sign-out doesn't wait for it)
    r.onsuccess = r.onerror = r.onblocked = () => done();
  } catch { done(); }
});

/**
 * Forget every host this browser is paired with: this tab's host connections closed, the other tabs told to close
 * theirs, the host records (the pinned host keys) removed, and this browser's device key deleted. Called by sign-out
 * before the page reloads. Never throws; safe with nothing paired, and when called again.
 */
export async function forgetHosts(): Promise<void> {
  // (the records first, so whatever shows the hosts, told by dropLinks, finds none)
  try { localStorage.removeItem(HOSTS_KEY); } catch {}
  dropLinks();
  // (on this tab's own channel, which doesn't hear its own message: this tab has dropped its links already)
  try { links.chan?.postMessage("forget"); } catch {}
  await deleteDb(DEVICE_DB);
}
