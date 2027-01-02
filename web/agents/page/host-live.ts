// One connection per paired host, shared by everything on the page that talks to it (its chats, host-chats.ts; its
// files, host-files.ts): opened when first needed, opened again by whatever needs it next after it drops. Each user of
// it is told the host's notifications and when the connection opens or closes; `gen` counts the openings, so a user
// that missed one (it was opened by another) knows to catch up.
// It can move to a better way in while it's open (host-way.ts): the new connection is ready before the old one is let go,
// and its users are told as of an opening (`gen`), never that it was closed. The old one stays until its calls are
// answered, and says nothing here any more. A better way that breaks is followed by the relay again: for a moment calls
// wait for that, and only if it takes longer is anybody told that the host isn't connected. One that only doesn't answer
// may be a host that stands still for a while (its disk is busy, say), so its calls are given as long as the relay's: the
// relay is opened beside it, and whichever the host answers on first is the link's.
// A connection can freeze without closing (a laptop asleep, a network gone), so while the page is looked at the host is
// asked whether it's there once nothing was heard from it for BEAT_MS, and at once when a call gets no answer, the
// network is back or the page is looked at again. One that doesn't answer within seconds is shown so (`quiet`), till it
// does; one that still doesn't is closed.
// A host that isn't reached, whether it ever was in this page or not, is tried again by itself: less and less often, at
// moments of its own (never all of them at once), seldom while the page is in the background, and right away when the
// network is back, the page is looked at again or the computer wakes. Not one that refused this browser, until the person
// asks for it or pairs it again; nor one forgotten; nor so that the browser would ask the person something.
// (first, as the modules that add to these may start before this one is through: told.ts)
export { breaks, drops, onOurs, onRefused, openings, sayRefused } from "./told";
import { breaks, drops, onOurs, onRefused, openings, sayRefused } from "./told";
import { HOSTS_CHANGED, hostRecords, keepPort, metAs, openHost, type HostRecord } from "../../workspace/hostlink/hosts";
import { knowOwner } from "../../workspace/account";
import { HOSTS_FORGOTTEN, HOSTS_KEY, hostsHidden, ownerAsked, ownerSettled } from "../../workspace/hostlink/sign-out";
import { portOf, type HostClient, type Reply } from "../../workspace/hostlink/host-client";
import { lockedOut, readOver, type Over } from "../../workspace/hostlink/new-browser";
import { hostKey } from "../../workspace/hostlink/device-key";
import { deploymentOf } from "../../workspace/hostlink/deployment";
import type { HostConn } from "../../workspace/hostlink/host-location";
import { changes, InTurn } from "../../workspace/hostlink/in-turn";
import { directOf, type DirectMode } from "../../../host/src/link/direct-offer.ts";
import { hostFiles } from "../../workspace/file-cache";
import { hostLinkAuth, relaysFor } from "./hosts";

export type WayIn = "near" | "direct" | "relay";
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
  /** how the open connection reaches the host: on this device, straight over the network, or through the relay */
  way: WayIn | null;
  /** what the host said of its own port at the last opening, and the port that opening tried */
  port: { port: number; refused: boolean } | null;
  triedPort?: number;
  /** whether, and how, the host takes a direct connection */
  direct: DirectMode | null;
  /** it takes a word of who this browser is in the account (host/src/link/vouch.ts) */
  identities?: boolean;
  /** how it takes a file's bytes (HostConn.saves) */
  saves?: number;
  /** connections it has moved from, until they're closed */
  readonly left: Set<HostClient>;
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
  /** when the first of those tries was */
  lost: number;
  /** it said that it was stopping as the connection closed, and hasn't been reached since */
  stopped: boolean;
  /** the host said no to this browser (removed there, say): not tried by itself */
  refused: boolean;
  /** …because this browser isn't one of its own any more, and it hasn't been open since: nothing of it is kept here; and those
   *  told each time it says so, to let go what they keep */
  removed: boolean;
  readonly letGo: Set<() => void>;
  /** it let this browser in, but nobody has said yet that it's the person's: it answers nothing till then. The connection is
   *  held here, nobody's yet, and nothing is asked on it; `others`: whether another device of theirs can say so (else only that host's own command can) */
  held?: { client: HostClient; others: boolean; /** its request is over (hostlink/new-browser.ts) */ over?: Over; /** …and it couldn't ask again: the host's words */ no?: string };
  /** the person said no to this browser there while it waited */
  lockedOut?: boolean;
  /** …and why, in one word (host/src/sessions.ts); no: what the person can do about it, where it's the account that knows,
   *  and that in a few words */
  why?: string;
  /** it said no, and what the account knows of that isn't here yet (page/host-follow.ts): till then there's nothing to say of it
   *  but that it's being connected, and `down` isn't set; the host's own words meanwhile */
  unsure?: string;
  /** …and whether it takes a word of who this browser is in the account, as it said with its no */
  takes?: boolean;
  no?: { text: string; short: string; /** its program is too old to let this browser in */ update?: true; /** the browser that added it */ by?: string };
  /** forgotten (dropLink): never opened again; a host paired again gets a new link */
  dropped: boolean;
};
const links = new Map<string, HostLink>();
/** Every link there is now. */
export const allLinks = (): HostLink[] => [...links.values()];

const each = <A extends unknown[]>(fs: Set<(...a: A) => void>, ...a: A) => { for (const f of [...fs]) { try { f(...a); } catch {} } };

// (whose this browser's hosts are comes first (hostlink/sign-out.ts): the last person here may have been somebody else.
//  Till the site has said who is signed in, or hasn't answered, no host is listed on the page, nothing kept of one is
//  shown, and none is dialed)
// (`onOurs`: told once that is known)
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

export const hasHostLinks = () => links.size > 0;

/** Signed out here: every host's connection is closed, and none is opened, nor anything of the hosts shown, till somebody is
 *  signed in again. Whether this page had any of theirs. */
export function letGoOfHosts(): boolean {
  const any = hasHostLinks();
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
  if (!l) { l = { record, client: null, gen: 0, notify: new Set(), state: new Set(), tried: new Set(), opening: null, tries: 0, since: 0, lost: 0, stopped: false, refused: false, removed: false, letGo: new Set(), quiet: false, missed: false, answers: new Set(), way: null, port: null, direct: null, left: new Set(), dropped: false, skipped: false }; links.set(record.id, l); }
  // (paired again since: its ways in may be others)
  else if (record.paired > l.record.paired) l.record = record;
  return l;
}

// (`openings`: told of each opening, a move to another way too; `breaks`: as one that wasn't the relay's broke, after how long;
//  `drops`: of one forgotten)
/** How long calls wait for the relay when a better way broke, before anybody is told. */
const QUIET_MS = 4000;
/** A connection moved from is closed once its calls are answered, this long after at the least and at the most. */
const LEAVE_MS = 1000, LEFT_MAX_MS = 300_000;
/** The host's port is on this device or it isn't: not waited for longer. */
export const NEAR_MS = 1500;

/** A connection for this link: what it tells goes to the link's users while it's the link's own. (One that's still being
 *  opened, or tried beside the open one, or moved from, isn't: only its own client's close counts, and a notification
 *  comes once.) */
export function connection(L: HostLink) {
  let mine: HostClient | null = null;
  /** held: what makes it the link's own */
  let yes: (() => void) | null = null;
  const it = {
    onNotify: (method: string, params: unknown) => {
      if (mine && L.client === mine) each(L.notify, method, params);
      // (a held one hears of nobody but itself)
      else if (yes && method === "device.answered") yes();
      else if (yes && method === "device.over" && L.held?.client === mine) { L.held.over = readOver((params as { why?: unknown } | null)?.why) ?? "time"; tellTried(L); }
    },
    onClose: (c: { code: number; reason: string }) => {
      if (yes) { yes = null; if (L.held?.client === mine) { L.held = undefined; if (!L.dropped) { L.lockedOut = c.code === 4403 && c.reason === REMOVED; over(L, c); if (L.lockedOut) L.down = lockedOut(L.record.name); } tellTried(L); } return; }
      if (mine && L.client === mine) closed(L, c);
    },
    // (on one moved from too: what the call was for is looked at again on the way there is now)
    onTimeout: () => { if (mine && (L.client === mine || L.left.has(mine))) { L.missed = true; void check(L); } },
    onSilent: () => { if (mine && L.client === mine) void check(L, undefined, SILENT_MS); },
    /** It's the link's from now on; false: it has closed already, and the link stays as it is. */
    take(c: HostClient, w: WayIn, hello: Reply): boolean {
      if (c.ended) return false;
      const said = hello.result as { answered?: unknown; others?: unknown; over?: unknown } | undefined;
      if (said?.answered === false && !yes) {
        if (L.held && L.held.client !== c) L.held.client.close(1000, "not needed");
        mine = c; clearTimeout(L.timer);
        const ended = readOver(said.over);
        L.lockedOut = false; L.held = { client: c, others: said.others === true, ...(ended ? { over: ended } : {}) };
        L.down = "waits for your yes"; L.refused = false; L.no = L.unsure = undefined; L.tries = 0;
        yes = () => { yes = null; if (L.held?.client !== c || L.dropped) return; L.held = undefined; if (!it.take(c, w, { ...hello, result: { ...said, answered: true } } as Reply)) over(L, c.ended!); tellTried(L); };
        return true;
      }
      const was = L.client, quiet = L.quiet;
      mine = c;
      L.client = c; L.way = w; L.down = undefined; L.gen++; L.since = Date.now(); L.refused = L.removed = L.missed = L.quiet = L.stopped = L.lockedOut = false; L.why = L.no = L.unsure = undefined; clearTimeout(L.timer);
      L.port = portOf(hello);
      L.direct = directOf(hello);
      L.saves = Number((hello.result as { saves?: unknown } | undefined)?.saves) || 0;
      L.identities = (hello.result as { identities?: unknown } | undefined)?.identities === 1;
      L.deployment = deploymentOf(hello.result);
      // (one that works is kept as it is: it may be a tunnel's)
      if (L.port && !L.port.refused && w !== "near") keepPort(L.record.id, L.record.key, L.port.port);
      if (was) leave(L, was);
      if (quiet) { each(L.tried); each(onQuiet); }
      each(L.state);
      each(openings, L);
      return true;
    },
  };
  return it;
}
/** The link's connection has closed. */
function closed(L: HostLink, c: { code: number; reason: string }) {
  const why = L.away ?? (c.reason || `closed (${c.code})`), better = L.way !== "relay", met = L.client && metAs.get(L.client);
  if (better) each(breaks, L, Date.now() - L.since);
  // (it broke, or stopped answering: not ended by the host, nor by a sign-out)
  if (better && L.record.relay && !L.dropped && (c.code === 1006 || c.code === 4408)) { quietly(L, why); return; }
  L.client = null; L.way = null; L.quiet = false;
  // (one that closes as soon as it's open is tried ever less often too)
  if (Date.now() - L.since > STEADY_MS) L.tries = 0;
  over(L, c, why);
  if (c.code === 4409 && met && /new key/.test(c.reason)) void sameKey(L, met.channel);
  each(L.state);
}
/** 4409: this browser came there with a new key, in another tab, and is tried again with it. But where the old one is still the
 *  key here, it's a copy of this browser that came, and the two don't take turns. */
async function sameKey(L: HostLink, channel: Uint8Array) {
  const now = (await hostKey(L.record.id, true).catch(() => null))?.publicRaw;
  if (L.client || L.dropped || !now?.every((b, i) => b === channel[i])) return;
  clearTimeout(L.timer);
  L.refused = true; L.why = "copy"; L.down = "a copy of this browser uses that computer now. Reload the page to use it here";
  each(L.state);
}
/** A host that can't ask the site just now which browsers were removed, and doesn't know this one yet: it may, soon. */
const UNSURE = "chain-unsure";
/** There's none: why, and tried again later, but for a host that let this browser go. */
function over(L: HostLink, c: { code: number; reason: string }, why = L.away ?? (c.reason || `closed (${c.code})`)) {
  L.down = why;
  // (4403: this browser was let go there; or a relay's own, which says what it doesn't admit now, and may later)
  // (nor what a host says of the account's list of browsers (host/src/sessions.ts chainEnds): asked again, it says more)
  L.refused = c.code === 4403 && !/^(not admitted|signed out$|the site's list of your browsers |your account's keys were begun anew)/.test(c.reason);
  L.why = L.refused ? "removed" : undefined;
  L.stopped = !L.away && c.code === 4410;
  if (c.code === 4403 && c.reason === REMOVED) letGo(L);
  admitted(c.reason);
  again(L);
}
function leave(L: HostLink, c: HostClient) {
  L.left.add(c);
  let lost = false;
  const t0 = performance.now(), t = setInterval(() => {
    if (c.waiting && performance.now() - t0 < LEFT_MAX_MS) return;
    clearInterval(t);
    L.left.delete(c);
    lost = c.waiting > 0;
    c.close(1000, "moved");
  }, LEAVE_MS);
  void c.closed.then((r) => {
    clearInterval(t); L.left.delete(c);
    if (r.reason === "moved" && !lost) return;
    // (calls may have ended with it unanswered, after its users had caught up: they do so again, once they know)
    setTimeout(() => { if (L.client && !L.dropped) { L.gen++; each(L.state); } });
  });
}
/** A better way broke: the relay is dialed at once, and the host's port beside it. Until one of them is there, the link is
 *  held by a stand-in, whose calls wait. */
function quietly(L: HostLink, why: string) {
  let over!: (c: HostClient | null) => void, end!: (c: { code: number; reason: string }) => void, n = 0;
  const next = new Promise<HostClient | null>((r) => { over = r; }), done = new Promise<{ code: number; reason: string }>((r) => { end = r; });
  const gone = { code: 1006, reason: why }, dated = !!L.client?.dated;
  const held: HostClient = {
    closed: done, dated, trip: undefined, ended: null, alive: async () => true, silent: () => 0, takes: () => 0, left: () => 0,
    get waiting() { return n; },
    async call(method, params, ms = 15_000) {
      n++;
      const t0 = performance.now(), c = await Promise.race([next, done.then(() => null)]);
      n--;
      return c ? c.call(method, params, Math.max(1000, ms - (performance.now() - t0))) : { closed: gone, unsent: true };
    },
    close(code = 1000, reason = "") { over(null); end({ code, reason }); },
  };
  const drop = () => {
    clearTimeout(t); L.state.delete(moved);
    if (L.client !== held) { over(L.client); return; }
    L.client = null; L.way = null; L.down = why;
    held.close(1006, why);
    each(L.state);
  };
  const moved = () => { if (L.client !== held) drop(); };
  const t = setTimeout(drop, QUIET_MS);
  L.client = held; L.quiet = false;
  L.state.add(moved);
  void open(L, true, true).then(drop);
}

/** The host itself says that this browser isn't one of its own any more: what's kept here of its files goes, as when it's
 *  forgotten here, and of its chats and models (host-agents.ts), its files' names (host-files.ts) and its sign-ins
 *  (host-facts.ts). (Not for a relay's no, which may be over once the person signs in.) */
const letGo = (L: HostLink) => { L.removed = true; hostFiles().drop(L.record.id, "/"); each(L.letGo); };
/** how it says so as it closes the connection (host/src/transport.ts) */
const REMOVED = "this device was removed";

/** It is known now, or won't be. */
export function nowSure(L: HostLink) {
  if (L.unsure === undefined) return;
  L.no = sayRefused.of?.(L); L.down = L.no?.text ?? L.unsure; L.unsure = undefined;
  tellTried(L);
}
/** Why a place's files can't be had till its host is updated, in words; "": it doesn't need that. */
export const placeNeeds = (id: string): string => { const r = id.startsWith("machine:") && hostRecords().find((x) => `machine:${x.id}` === id), no = r && !linkOf(r).client && linkOf(r).no; return no && no.update ? no.text : ""; };
/** Try a host that refused this browser once more: something changed. */
export function tryAgain(L: HostLink) { if (!L.refused || L.dropped) return; L.refused = false; L.tries = 0; retry(L); }

/** Open the host's link if it isn't open (one attempt at a time, shared): true when it's open. `quiet`: nobody asked for
 *  it, so no way in is tried that the browser would ask the person about (one asked for while such an attempt is under
 *  way goes on to that way, if need be). */
export async function openLink(record: HostRecord, link?: HostLink, quiet = false): Promise<boolean> {
  const L = link ?? linkOf(record);
  if (L.dropped || hostsHidden()) return false;
  if (L.client) return true;
  if (L.held) return false;
  const joined = !!L.opening;
  await open(L, quiet);
  if (joined && !quiet && !L.client && L.skipped) return openLink(record, L);
  return !!L.client;
}
/** (`both`: every way in at once, the first to answer is taken. Else one after the other, the likely one first.) */
async function open(L: HostLink, quiet: boolean, both = false): Promise<void> {
  const begins = !L.opening;
  L.opening ??= (async () => {
    // (as it's kept now: the host may have said another port since)
    const record = hostRecords().find((r) => r.id === L.record.id && r.key === L.record.key) ?? L.record;
    L.triedPort = record.port;
    // (the site is asked for its relays only when it comes to the relay: the host's own port on this device doesn't wait
    //  for a site that doesn't answer)
    const stop = (L.stop = new AbortController());
    let skipped = false;
    const dial = async (r: HostRecord, o: { handshakeMs?: number; askMs?: number } = {}) => {
      const { take, ...on } = connection(L);
      const h = await openHost(r, { relays: async () => { const l = await relaysFor(record.relay); return L.dropped ? [] : l; }, token: hostLinkAuth.token, quiet, signal: stop.signal, ...on, ...o });
      if ("failed" in h && h.skipped) skipped = true;
      return { take, h };
    };
    const { take, h } = both && record.relay && record.port
      ? await first([dial({ ...record, port: undefined }), dial({ ...record, relay: undefined }, { handshakeMs: NEAR_MS, askMs: NEAR_MS })],
        ({ h }) => ("client" in h ? !h.client.ended : !!h.refused), ({ h }) => { if ("client" in h) h.client.close(1000, "not needed"); })
      : await dial(record);
    // (the other way in, if it's still being tried: one that's open isn't touched by this)
    if (both) stop.abort();
    // (forgotten while it was opening: the new connection closed at once, never kept)
    if (L.dropped) { if ("client" in h) { try { h.client.close(1000, "forgotten"); } catch {} } return; }
    L.skipped = "failed" in h && skipped;
    if ("failed" in h) { L.down = L.away ?? (h.blocked ? "your browser doesn't let this site reach apps on this device" : h.failed); L.refused = !!h.refused && h.reason !== UNSURE; L.why = h.reason; L.takes = !!h.takes; if (h.removed) letGo(L); if (L.refused) each(onRefused, L, L.takes); L.no = L.refused ? sayRefused.of?.(L) : undefined; L.unsure = L.refused && !L.no && !L.away && sayRefused.soon?.(L) ? L.down : undefined; L.down = L.unsure !== undefined ? undefined : L.no?.text ?? L.down; admitted(h.failed); again(L); return; }
    // (closed as it was opened)
    if (!take(h.client, "port" in h.way ? "near" : "relay", h.hello)) over(L, h.client.ended!);
  })().finally(() => { L.opening = null; tellTried(L); });
  if (begins) tellTried(L);
  await L.opening;
}
/** The first of them that will do, or the first of all when none does; the others are let go as they come. */
async function first<T>(all: Promise<T>[], will: (x: T) => boolean, letGo: (x: T) => void): Promise<T> {
  const one = await new Promise<T | null>((r) => { for (const p of all) void p.then((x) => { if (will(x)) r(x); }, () => {}); void Promise.allSettled(all).then(() => r(null)); }) ?? (await all[0]);
  for (const p of all) void p.then((x) => { if (x !== one) letGo(x); }, () => {});
  return one;
}

/** What's said of a host that only didn't answer: what may be the cause. */
export const mayBeOff = (name: string) => `${name} may be off, or Sagebrush not running there`;
/** Why the host "name" isn't connected, in words for the person: `down` is what the connection ended with, which may be a
 *  code or a relay's own words. What only says that nobody answered is said as what may be the cause. */
export function whyAway(name: string, down = ""): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "this device is offline";
  if (/this device was removed|isn't paired|not paired/i.test(down)) return `${name} doesn't accept this browser any more: pair it again`;
  if (/not admitted: not your host/.test(down)) return `${name} belongs to another account`;
  if (/not admitted|relay's sign-in failed/.test(down)) return `sign in to reach ${name}`;
  if (!down || /^closed \(\d+\)$|^(host )?not connected$|^(the host|that computer|Sagebrush) (couldn't be reached|didn't answer|is stopping)|^it stopped answering$|^idle$/.test(down)) return mayBeOff(name);
  return down;
}

const BEAT_MS = 5000, TICK_MS = 2000, STEADY_MS = 30_000, BETTER_MS = 3000;
/** An open connection that doesn't answer for so long is closed; a better way than the relay that doesn't for BETTER_MS (and
 *  SILENT_MS, once something sent on it brought nothing back) has the relay opened beside it; and once the relay is there,
 *  the host answers, and that way gets so long still. It's said that the host doesn't answer once the relay can't be had, or
 *  isn't there after SAY_MS. */
const GONE_MS = 10_000, SILENT_MS = 1500, AFTER_MS = 3000, SAY_MS = 1500;
/** the first wait before another try, and the longest: while the page is looked at (the longest a person waits once the
 *  host is back), and in the background */
const LOOKED_MS = [1000, 15_000], BEHIND_MS = [30_000, 300_000];
/** the longest while it's looked at and hasn't been away for long: one just lost is likely started again, and waited for */
const SOON_MS = [[60_000, 4000], [600_000, 8000]];
const looked = () => typeof document === "undefined" || document.visibilityState !== "hidden";
/** Whether the host still answers; if not, the connection is closed (and opened again). One question at a time. (`soon`: for
 *  a better way than the relay, till that is tried beside it.) */
function check(L: HostLink, ms = GONE_MS, soon = BETTER_MS): Promise<void> {
  const c = L.client;
  if (!c) return Promise.resolve();
  const quiet = (on: boolean) => { if (L.client !== c || L.quiet === on) return; L.quiet = on; each(L.tried); each(onQuiet); };
  const better = L.way !== "relay" && !!L.record.relay;
  return (L.asked ??= (better ? eitherWay(L, c, soon, () => quiet(true)) : c.alive(ms, () => quiet(true))).then((yes) => {
    if (L.client !== c) return;
    if (!yes) {
      c.close(4408, "it stopped answering");
      // (it had closed before, so nobody was told of that)
      if (L.client === c) closed(L, c.ended ?? { code: 4408, reason: "it stopped answering" });
      return;
    }
    quiet(false);
    if (L.missed) { L.missed = false; each(L.answers); }
  }).finally(() => {
    L.asked = null;
    // (a call got no answer meanwhile, and the link has moved)
    if (L.missed && L.client && L.client !== c) void check(L);
  }));
}
/** Whether the host answers on `c`, a better way than the relay; the relay is opened beside it meanwhile, and if the host
 *  answers there first, the link moves to it. */
async function eitherWay(L: HostLink, c: HostClient, soon: number, say: () => void): Promise<boolean> {
  if (await c.alive(soon)) return true;
  if (L.client !== c) return true;
  if (c.ended) return false;
  const t0 = performance.now(), stop = new AbortController(), { take, ...on } = connection(L);
  const heard = () => c.silent() < performance.now() - t0, slow = () => { if (!stop.signal.aborted && !heard()) say(); }, saying = setTimeout(slow, SAY_MS);
  const still = c.alive(GONE_MS - soon);
  const record = hostRecords().find((r) => r.id === L.record.id && r.key === L.record.key) ?? L.record;
  const relay = openHost({ ...record, port: undefined }, { relays: async () => { const l = await relaysFor(record.relay); return L.dropped ? [] : l; }, token: hostLinkAuth.token, quiet: true, signal: stop.signal, ...on })
    .then((h) => {
      if ("failed" in h) { slow(); return false; }
      // (it answered on `c` after all, or that one closed, or was left)
      if (stop.signal.aborted || L.client !== c || heard()) { h.client.close(1000, "not needed"); return false; }
      if (h.client.ended) { slow(); return false; }
      each(breaks, L, Date.now() - L.since);
      take(h.client, "relay", h.hello);
      // (its calls may still be answered there)
      void c.alive(AFTER_MS).then((yes) => { if (!yes) c.close(4408, "it stopped answering"); });
      return true;
    }, () => { slow(); return false; });
  const yes = await Promise.race([still, relay.then((moved) => moved || still)]);
  clearTimeout(saying);
  stop.abort();
  return yes;
}
/** Told when a host that's connected stops answering, or answers again; and which are so. */
export const onQuiet = new Set<() => void>();
/** Told as any host is tried, and as that ends, for what lists them all. */
export const onTried = new Set<() => void>();
const tellTried = (L: HostLink) => { each(L.tried); each(onTried); };
export const isQuiet = (id: string) => !!links.get(id)?.quiet;
/** Opened again in a while, each time a longer one, and at a moment of its own: several hosts, or tabs, that lost theirs
 *  together don't come back all at once. */
function again(L: HostLink) {
  clearTimeout(L.timer);
  if (L.dropped || L.refused) return;
  const now = Date.now();
  if (!L.tries) L.lost = now;
  const [first, longest] = looked() ? LOOKED_MS : BEHIND_MS, most = looked() ? SOON_MS.find(([t]) => now - L.lost < t)?.[1] ?? longest : longest;
  L.timer = setTimeout(() => retry(L), Math.min(most, first * 2 ** Math.min(L.tries++, 20)) * (0.5 + Math.random() / 2));
}
function retry(L: HostLink) {
  // (an attempt under way asks for the next one itself, if it fails)
  if (L.client || L.held || L.opening || L.dropped || L.refused) return;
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
    else for (const L of links.values()) {
      if (L.client && L.client.silent() >= BEAT_MS) void check(L);
      else if (L.held && L.held.client.silent() >= BEAT_MS) { const c = L.held.client; void c.alive(GONE_MS).then((is) => { if (!is && L.held?.client === c) c.close(4408, "it stopped answering"); }); }
    }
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
  const c = L.client ?? L.held?.client;
  L.client = null; L.held = undefined; L.way = null; L.down = "forgotten";
  for (const o of [...L.left]) try { o.close(1000, "forgotten"); } catch {}
  each(L.state);
  each(drops, L);
  L.notify.clear(); L.state.clear(); L.tried.clear(); L.answers.clear(); L.letGo.clear();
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
  get way() { return L.client; },
});
/** What of a host's files and notebooks is being changed, in order: whichever part of the page asks. */
const orders = new WeakMap<HostLink, InTurn>();
const orderOf = (L: HostLink) => { let o = orders.get(L); if (!o) orders.set(L, (o = new InTurn(() => L.client, 60_000))); return o; };

/** The link as a Files location needs it (host-location.ts). */
export function hostConn(record: HostRecord): HostConn {
  const L = linkOf(record), { call } = callerOf(L);
  return {
    call: (m, p, ms) => { const about = changes(m, p); return about ? orderOf(L).run(about, () => call(m, p, ms), (): Reply => ({ timeout: true, unsent: true })) : call(m, p, ms); },
    online: () => !!L.client,
    takes: (n) => L.client?.takes(n) ?? 0,
    left: () => L.client?.left() ?? 0,
    gen: () => L.gen,
    saves: () => L.saves ?? 0,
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
