// One connection per paired host, shared by everything on the page that talks to it (its chats, host-chats.ts; its
// files, host-files.ts): opened when first needed, opened again by whatever needs it next after it drops. Each user of
// it is told the host's notifications and when the connection opens or closes; `gen` counts the openings, so a user
// that missed one (it was opened by another) knows to catch up.
// A connection can freeze without closing (a laptop asleep, a network gone), so while the page is looked at the host is
// asked whether it's there once nothing was heard from it for BEAT_MS, and at once when a call gets no answer, the
// network is back or the page is looked at again. One that doesn't answer within seconds is shown so (`quiet`), till it
// does; one that still doesn't is closed.
// A host that isn't reached, whether it ever was in this page or not, is tried again by itself: less and less often, at
// moments of its own (never all of them at once), seldom while the page is in the background, and right away when the
// network is back, the page is looked at again or the computer wakes. Not one that refused this browser, until the person
// asks for it or pairs it again; nor one forgotten; nor so that the browser would ask the person something.
import { HOSTS_CHANGED, hostRecords, openHost, type HostRecord } from "../../workspace/hostlink/hosts";
import { knowOwner } from "../../workspace/account";
import { HOSTS_FORGOTTEN, HOSTS_KEY, hostsHidden, ownerAsked, ownerSettled } from "../../workspace/hostlink/sign-out";
import type { HostClient, Reply } from "../../workspace/hostlink/host-client";
import { deploymentOf } from "../../workspace/hostlink/deployment";
import type { HostConn } from "../../workspace/hostlink/host-location";
import { hostLinkAuth, relaysFor } from "./hosts";

export type HostLink = {
  /** as it was last paired */
  record: HostRecord;
  client: HostClient | null;
  /** how it says it's deployed (hostlink/deployment.ts), as it last answered hello here; only ever shown */
  deployment?: string;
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
  /** told as an attempt to open it begins, and as it ends, opened or not (`state` only says that it opened or closed), and
   *  as it stops answering or does again (`quiet`) */
  readonly tried: Set<() => void>;
  opening: Promise<void> | null;
  /** stops the attempt under way */
  stop?: AbortController;
  /** the last attempt was the page's own, and left out a way in that the browser would ask the person about */
  skipped: boolean;
  /** opening it again by itself: how often it was tried since it was last open for a while, and the next time */
  tries: number;
  timer?: ReturnType<typeof setTimeout>;
  asked?: Promise<void> | null;
  /** it's connected, but hasn't answered just now */
  quiet: boolean;
  /** a call got no answer on this connection; and those told once the host answers on it after all (nothing is opened
   *  again then, so nobody would catch up) */
  missed: boolean;
  readonly answers: Set<() => void>;
  /** when it was last opened */
  since: number;
  /** the host said no to this browser (removed there, say): not tried by itself */
  refused: boolean;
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
let asking = false, anew = false;
/** This browser's hosts; null while it isn't known whose they are (asked by this). With none, nobody is asked. */
export function ourHosts(): HostRecord[] | null {
  const l = hostRecords();
  // (signed out: out of sight, as while it isn't known (page/signed-out.ts); signed in again, asked anew whose they are,
  //  for that may be somebody else)
  const hidden = hostsHidden();
  document.body.classList.toggle("hosts-out", hidden);
  if (hidden) { anew = true; waiting(true); return null; }
  if (!l.length || (ownerSettled() && !anew)) { waiting(false); return l; }
  waiting(true);
  // (a moment later: the page's account control asks the same as it starts)
  if (!asking) { asking = true; setTimeout(() => void askOurs()); }
  return null;
}
async function askOurs() {
  let w = await knowOwner(true);
  while (ownerAsked()) w = await knowOwner();
  asking = anew = false;
  if (ownerSettled()) { waiting(false); each(onOurs); }
  else setTimeout(ourHosts, w === "unsure" ? 15_000 : 0);
}
// (what the page has of the hosts' files meanwhile, their tabs, isn't shown either: index.html)
const waiting = (on: boolean) => document.body.classList.toggle("hosts-ask", on);

/** Signed out here: every host's connection is closed, and none is opened, nor anything of the hosts shown, till somebody is
 *  signed in again. Whether this page had any of theirs. */
export function letGoOfHosts(): boolean {
  const any = links.size > 0;
  ourHosts();
  each(onOurs);
  for (const id of [...links.keys()]) dropLink(id);
  return any;
}
/** Told when a host's relay refuses this browser, or ends its connection, for want of a sign-in. */
export const onNotAdmitted = new Set<() => void>();
const admitted = (why: string) => { if (/^(signed out|not admitted: (sign in|the session ended))$/.test(why)) each(onNotAdmitted); };

/** The host's link (not opened by this). */
export function linkOf(record: HostRecord): HostLink {
  let l = links.get(record.id);
  if (!l) { l = { record, client: null, gen: 0, notify: new Set(), state: new Set(), tried: new Set(), opening: null, tries: 0, since: 0, refused: false, quiet: false, missed: false, answers: new Set(), dropped: false, skipped: false }; links.set(record.id, l); }
  // (paired again since: its ways in may be others)
  else if (record.paired > l.record.paired) l.record = record;
  return l;
}

/** Open the host's link if it isn't open (one attempt at a time, shared): true when it's open. `quiet`: nobody asked for
 *  it, so no way in is tried that the browser would ask the person about (one asked for while such an attempt is under
 *  way goes on to that way, if need be). */
export async function openLink(record: HostRecord, link?: HostLink, quiet = false): Promise<boolean> {
  const L = link ?? linkOf(record);
  if (L.dropped || hostsHidden()) return false;
  if (L.client) return true;
  const first = !L.opening;
  L.opening ??= (async () => {
    // (a way tried and dropped while opening closes a client this link never took: only its own client's close counts)
    let c2: HostClient | null = null;
    const relays = await relaysFor(record.relay);
    if (L.dropped) return;
    const stop = (L.stop = new AbortController());
    const h = await openHost(record, {
      relays, token: hostLinkAuth.token, quiet, signal: stop.signal,
      onNotify: (method, params) => each(L.notify, method, params),
      onClose: (c) => {
        if (!c2 || L.client !== c2) return;
        L.client = null; L.quiet = false; L.down = L.away ?? (c.reason || `closed (${c.code})`);
        // (4403: this browser was let go there; or a relay's own, which says what it doesn't admit now, and may later)
        L.refused = c.code === 4403 && !/^(not admitted|signed out$)/.test(c.reason);
        admitted(c.reason);
        // (one that closes as soon as it's open is tried ever less often too)
        if (Date.now() - L.since > STEADY_MS) L.tries = 0;
        again(L);
        each(L.state);
      },
      onTimeout: () => { L.missed = true; void check(L); },
    });
    // (forgotten while it was opening: the new connection closed at once, never kept)
    if (L.dropped) { if ("client" in h) { try { h.client.close(1000, "forgotten"); } catch {} } return; }
    L.skipped = "failed" in h && !!h.skipped;
    if ("failed" in h) { L.down = L.away ?? (h.blocked ? "your browser doesn't let this site reach apps on this device" : h.failed); L.refused = !!h.refused; admitted(h.failed); again(L); return; }
    c2 = h.client;
    L.deployment = deploymentOf(h.hello.result);
    L.client = h.client; L.down = undefined; L.gen++; L.since = Date.now(); L.refused = L.missed = false; clearTimeout(L.timer);
    each(L.state);
  })().finally(() => { L.opening = null; each(L.tried); });
  if (first) each(L.tried);
  await L.opening;
  if (!first && !quiet && !L.client && L.skipped) return openLink(record, L);
  return !!L.client;
}

/** Why the host "name" isn't connected, in words for the person: `down` is what the connection ended with, which may be a
 *  code or a relay's own words. What only says that nobody answered is said as what may be the cause. */
export function whyAway(name: string, down = ""): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "this device is offline";
  if (/this device was removed|isn't paired|not paired/i.test(down)) return `${name} doesn't accept this browser any more: pair it again`;
  if (/not admitted: not your host/.test(down)) return `${name} belongs to another account`;
  if (/not admitted|relay's sign-in failed/.test(down)) return `sign in to reach ${name}`;
  if (!down || /^closed \(\d+\)$|^(host )?not connected$|^the host (couldn't be reached|didn't answer|is stopping)|^it stopped answering$|^idle$/.test(down)) return `${name} may be off, or its host program not running`;
  return down;
}

const BEAT_MS = 5000, TICK_MS = 2000, STEADY_MS = 30_000;
/** the first wait before another try, and the longest: while the page is looked at (the longest a person waits once the
 *  host is back), and in the background */
const LOOKED_MS = [1000, 15_000], BEHIND_MS = [30_000, 300_000];
const looked = () => typeof document === "undefined" || document.visibilityState !== "hidden";
/** Whether the host still answers; if not, the connection is closed (and opened again). One question at a time. */
function check(L: HostLink, ms?: number): Promise<void> {
  const c = L.client;
  if (!c) return Promise.resolve();
  const quiet = (on: boolean) => { if (L.client !== c || L.quiet === on) return; L.quiet = on; each(L.tried); each(onQuiet); };
  return (L.asked ??= c.alive(ms, () => quiet(true)).then((yes) => {
    if (L.client !== c) return;
    if (!yes) { c.close(4408, "it stopped answering"); return; }
    quiet(false);
    if (L.missed) { L.missed = false; each(L.answers); }
  }).finally(() => { L.asked = null; }));
}
/** Told when a host that's connected stops answering, or answers again; and which are so. */
export const onQuiet = new Set<() => void>();
export const isQuiet = (id: string) => !!links.get(id)?.quiet;
/** Opened again in a while, each time a longer one, and at a moment of its own: several hosts, or tabs, that lost theirs
 *  together don't come back all at once. */
function again(L: HostLink) {
  clearTimeout(L.timer);
  if (L.dropped || L.refused) return;
  const [first, most] = looked() ? LOOKED_MS : BEHIND_MS;
  L.timer = setTimeout(() => retry(L), Math.min(most, first * 2 ** Math.min(L.tries++, 20)) * (0.5 + Math.random() / 2));
}
function retry(L: HostLink) {
  // (an attempt under way asks for the next one itself, if it fails)
  if (L.client || L.opening || L.dropped || L.refused) return;
  // (not while it isn't known whose the hosts are; nor one another tab forgot, which this one may not have heard of yet)
  if (!ownerSettled()) return again(L);
  if (hostRecords().some((r) => r.id === L.record.id)) void openLink(L.record, L, true);
}
/** The network is back, the page is looked at again, or the computer woke: each host is asked, or opened, now (in the
 *  background: soon). */
function back() {
  for (const L of links.values()) {
    // (looked at: sooner than BEAT_MS's question gives up, for the person waits; in the background nothing is asked)
    if (L.client) { if (looked()) void check(L, 5000); continue; }
    if (!L.gen && L.down === undefined) continue; // (not wanted yet)
    L.tries = 0;
    if (looked()) { clearTimeout(L.timer); retry(L); } else again(L);
  }
}
if (typeof window !== "undefined") {
  // (a timer that comes long after its time: the computer slept)
  let last = Date.now();
  setInterval(() => {
    const was = last;
    last = Date.now();
    if (!looked()) return;
    if (last - was > 10 * TICK_MS) back();
    // (the host's own words are a sign of life: nothing is asked while it speaks)
    else for (const L of links.values()) if (L.client && L.client.silent() >= BEAT_MS) void check(L);
  }, TICK_MS);
  window.addEventListener("online", back);
  document.addEventListener("visibilitychange", () => { if (looked()) back(); });
}

/** Forget a host's link (its record was forgotten): closed, and its users dropped. */
export function dropLink(id: string) {
  const L = links.get(id);
  if (!L) return;
  links.delete(id);
  L.dropped = true;
  clearTimeout(L.timer);
  L.stop?.abort();
  const c = L.client;
  L.client = null; L.down = "forgotten";
  each(L.state);
  L.notify.clear(); L.state.clear(); L.tried.clear(); L.answers.clear();
  try { c?.close(1000, "forgotten"); } catch {}
}

// (a host whose record is gone, forgotten or signed out, here or in another tab, in either UI: its link goes with it, so
//  nothing left on the page dials it again)
if (typeof window !== "undefined") {
  // (paired again, here or in another tab: one that had refused this browser takes it now; one being opened meanwhile, with
  //  the key the host had removed, once that's over)
  const anew = (L: HostLink) => { if (L.refused) { L.refused = false; L.tries = 0; retry(L); } };
  const gone = () => {
    const now = new Map(hostRecords().map((r) => [r.id, r]));
    for (const [id, L] of [...links]) {
      const r = now.get(id);
      if (!r) dropLink(id);
      else if (r.paired > L.record.paired) { L.record = r; if (L.opening) void L.opening.then(() => anew(L), () => anew(L)); else anew(L); }
    }
  };
  window.addEventListener(HOSTS_CHANGED, gone);
  window.addEventListener(HOSTS_FORGOTTEN, gone);
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) gone(); });
}

/** Calls on the link's connection, whichever it is now. */
export const callerOf = (L: HostLink) => ({
  call: (m: string, p?: unknown, ms?: number): Promise<Reply> => (L.client ? L.client.call(m, p, ms) : Promise.resolve({ closed: { code: 1006, reason: L.down ?? "not connected" }, unsent: true })),
  get dated() { return !!L.client?.dated; },
});

/** The link as a Files location needs it (host-location.ts). */
export function hostConn(record: HostRecord): HostConn {
  const L = linkOf(record);
  return {
    call: callerOf(L).call,
    online: () => !!L.client,
    // (this link only: one dropped (the host forgotten) is never opened again from here)
    // (asked for by the page's own parts, over and over: never one that refused this browser, but for a try the person
    //  asked for, under way)
    ensure: async () => (!L.refused || !!L.opening) && openLink(L.record, L, true),
    reach: () => openLink(L.record, L),
    persists: true,
    onNotify(cb) { L.notify.add(cb); return () => void L.notify.delete(cb); },
    onState(cb) { L.state.add(cb); return () => void L.state.delete(cb); },
  };
}
