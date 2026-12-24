// One connection per paired host, shared by everything on the page that talks to it (its chats, host-chats.ts; its
// files, host-files.ts): opened when first needed, opened again by whatever needs it next after it drops. Each user of
// it is told the host's notifications and when the connection opens or closes; `gen` counts the openings, so a user
// that missed one (it was opened by another) knows to catch up.
import { HOSTS_CHANGED, hostRecords, openHost, type HostRecord } from "../../workspace/hostlink/hosts";
import { knowOwner } from "../../workspace/account";
import { HOSTS_FORGOTTEN, HOSTS_KEY, ownerAsked, ownerSettled } from "../../workspace/hostlink/sign-out";
import type { HostClient, Reply } from "../../workspace/hostlink/host-client";
import type { HostConn } from "../../workspace/hostlink/host-location";
import { hostLinkAuth, relaysFor } from "./hosts";

export type HostLink = {
  readonly record: HostRecord;
  client: HostClient | null;
  /** why it isn't connected (the last attempt's or the close's words) */
  down?: string;
  /** what to say instead, while an update restarts it (page/host-update.ts) */
  away?: string;
  /** how many turns run there, as far as this page knows: for a host that doesn't say (page/host-update.ts) */
  busy?: () => number;
  /** the openings so far */
  gen: number;
  readonly notify: Set<(method: string, params: unknown) => void>;
  readonly state: Set<() => void>;
  /** told as an attempt to open it begins, and as it ends, opened or not (`state` only says that it opened or closed) */
  readonly tried: Set<() => void>;
  opening: Promise<void> | null;
  /** forgotten (dropLink): never opened again; a host paired again gets a new link */
  dropped: boolean;
};
const links = new Map<string, HostLink>();

const each = <A extends unknown[]>(fs: Set<(...a: A) => void>, ...a: A) => { for (const f of [...fs]) { try { f(...a); } catch {} } };

// (whose this browser's hosts are comes first (hostlink/sign-out.ts): the last person here may have been somebody else.
//  Till the site has said who is signed in, or hasn't answered, no host is listed on the page, nothing kept of one is
//  shown, and none is dialed)
/** Told once that is known. */
export const onOurs = new Set<() => void>();
let asking = false;
/** This browser's hosts; null while it isn't known whose they are (asked by this). With none, nobody is asked. */
export function ourHosts(): HostRecord[] | null {
  const l = hostRecords();
  if (!l.length || ownerSettled()) { waiting(false); return l; }
  waiting(true);
  // (a moment later: the page's account control asks the same as it starts)
  if (!asking) { asking = true; setTimeout(() => void askOurs()); }
  return null;
}
async function askOurs() {
  let w = await knowOwner(true);
  while (ownerAsked()) w = await knowOwner();
  asking = false;
  if (ownerSettled()) { waiting(false); each(onOurs); }
  else setTimeout(ourHosts, w === "unsure" ? 15_000 : 0);
}
// (what the page has of the hosts' files meanwhile, their tabs, isn't shown either: index.html)
const waiting = (on: boolean) => document.body.classList.toggle("hosts-ask", on);

/** The host's link (not opened by this). */
export function linkOf(record: HostRecord): HostLink {
  let l = links.get(record.id);
  if (!l) { l = { record, client: null, gen: 0, notify: new Set(), state: new Set(), tried: new Set(), opening: null, dropped: false }; links.set(record.id, l); }
  return l;
}

/** Open the host's link if it isn't open (one attempt at a time, shared): true when it's open. */
export async function openLink(record: HostRecord, link?: HostLink): Promise<boolean> {
  const L = link ?? linkOf(record);
  if (L.dropped) return false;
  if (L.client) return true;
  const first = !L.opening;
  L.opening ??= (async () => {
    // (a way tried and dropped while opening closes a client this link never took: only its own client's close counts)
    let c2: HostClient | null = null;
    const relays = await relaysFor(record.relay);
    if (L.dropped) return;
    const h = await openHost(record, {
      relays, token: hostLinkAuth.token,
      onNotify: (method, params) => each(L.notify, method, params),
      onClose: (c) => {
        if (!c2 || L.client !== c2) return;
        L.client = null; L.down = L.away ?? (c.reason || `closed (${c.code})`);
        each(L.state);
      },
    });
    if ("failed" in h) { L.down = L.away ?? (h.blocked ? "your browser doesn't let this site reach apps on this device" : h.failed); return; }
    // (forgotten while it was opening: the new connection closed at once, never kept)
    if (L.dropped) { try { h.client.close(1000, "forgotten"); } catch {} return; }
    c2 = h.client;
    L.client = h.client; L.down = undefined; L.gen++;
    each(L.state);
  })().finally(() => { L.opening = null; each(L.tried); });
  if (first) each(L.tried);
  await L.opening;
  return !!L.client;
}

/** Why the host "name" isn't connected, in words for the person: `down` is what the connection ended with, which may be a
 *  code or a relay's own words. What only says that nobody answered is said as what may be the cause. */
export function whyAway(name: string, down = ""): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "this device is offline";
  if (/this device was removed|isn't paired|not paired/.test(down)) return `${name} doesn't accept this browser any more: pair it again`;
  if (/not admitted: not your host/.test(down)) return `${name} belongs to another account`;
  if (/not admitted|relay's sign-in failed/.test(down)) return `sign in to reach ${name}`;
  if (!down || /^closed \(\d+\)$|^(host )?not connected$|^the host (couldn't be reached|didn't answer|is stopping)|^it stopped answering$|^idle$/.test(down)) return `${name} may be off, or its host program not running`;
  return down;
}

/** Forget a host's link (its record was forgotten): closed, and its users dropped. */
export function dropLink(id: string) {
  const L = links.get(id);
  if (!L) return;
  links.delete(id);
  L.dropped = true;
  const c = L.client;
  L.client = null; L.down = "forgotten";
  each(L.state);
  L.notify.clear(); L.state.clear(); L.tried.clear();
  try { c?.close(1000, "forgotten"); } catch {}
}

// (a host whose record is gone, forgotten or signed out, here or in another tab, in either UI: its link goes with it, so
//  nothing left on the page dials it again)
if (typeof window !== "undefined") {
  const gone = () => { const now = new Set(hostRecords().map((r) => r.id)); for (const id of [...links.keys()]) if (!now.has(id)) dropLink(id); };
  window.addEventListener(HOSTS_CHANGED, gone);
  window.addEventListener(HOSTS_FORGOTTEN, gone);
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) gone(); });
}

/** The link as a Files location needs it (host-location.ts). */
export function hostConn(record: HostRecord): HostConn {
  const L = linkOf(record);
  return {
    call: (m, p, ms): Promise<Reply> => (L.client ? L.client.call(m, p, ms) : Promise.resolve({ closed: { code: 1006, reason: L.down ?? "not connected" } })),
    online: () => !!L.client,
    // (this link only: one dropped (the host forgotten) is never opened again from here)
    ensure: () => openLink(record, L),
    onNotify(cb) { L.notify.add(cb); return () => void L.notify.delete(cb); },
    onState(cb) { L.state.add(cb); return () => void L.state.delete(cb); },
  };
}
