// How this page reaches a host, and the better ways in: while a link goes through the relay, the host's own port is tried
// when the host may be on this very device, then a direct connection over the network (hostlink/direct.ts), and
// host-live.ts moves the link over. And, for whoever shows it (the host's window), which way it is and how long the way
// there and back takes.
//   - A better way is tried a moment after the relay opened, and again after 30 seconds, 2, 10 and then every 30 minutes;
//     from the start again when the network is back, or the page is looked at after more than 30 seconds away. Never while
//     the page is hidden: a try that came due then is made as it's looked at again, and one that didn't keeps its time.
//   - One that breaks within a minute counts as one that failed, so a way that comes and goes isn't followed each time.
//   - The time is that of the answers a host gives at once: a ping's, sent every few seconds, only while someone
//     watches it and the page is looked at.
import { openHost, type HostRecord } from "../../workspace/hostlink/hosts";
import { loopbackState } from "../../workspace/hostlink/loopback";
import { breaks, connection, drops, linkOf, NEAR_MS, openings, type HostLink, type WayIn } from "./host-live";

/** Tried after this long: first, then after each failure. */
const SOON_MS = 300, AGAIN_MS = [30_000, 120_000, 600_000, 1_800_000];
/** A way that lasted this long wasn't a failure when it broke: it's tried again as soon as the relay is open. */
const LASTED_MS = 60_000;
/** …nor was one that broke within this after the network came back: it was the old network's. */
const CHANGED_MS = 10_000;
const looked = () => typeof document === "undefined" || document.visibilityState !== "hidden";

type Tries = { failed: number; timer?: ReturnType<typeof setTimeout>; /** when the next is */ due: number; trying: boolean; first: boolean };
const all = new WeakMap<HostLink, Tries>(), links = new Set<HostLink>();
const triesOf = (L: HostLink) => { let t = all.get(L); if (!t) all.set(L, (t = { failed: 0, due: Infinity, trying: false, first: true })); return t; };

/** The host's own port on this device: only where the browser needn't ask the person, and where the host takes this page. */
async function tryNear(L: HostLink, again: boolean): Promise<boolean> {
  const p = L.port;
  // (the opening tried that port already)
  if (!p || p.refused || (!again && L.triedPort === p.port) || (await loopbackState()) !== "granted" || !canMove(L)) return false;
  const { take, ...on } = connection(L);
  const h = await openHost({ ...L.record, relay: undefined, port: p.port }, { relays: [], handshakeMs: NEAR_MS, askMs: NEAR_MS, ...on });
  if ("failed" in h) return false;
  if (!canMove(L)) { h.client.close(1000, "not needed"); return true; }
  return take(h.client, "near", h.hello);
}
/** A direct connection, if the host takes them. */
async function tryDirect(L: HostLink): Promise<boolean> {
  const over = L.client;
  if (!L.direct || !over || !canMove(L)) return false;
  const { openDirect } = await import("../../workspace/hostlink/direct.ts");
  const { take, ...on } = connection(L), d = await openDirect(L.record, over, L.direct, on);
  if (!d) return false;
  if (!canMove(L)) { d.client.close(1000, "not needed"); return true; }
  return take(d.client, "direct", d.hello);
}
const canMove = (L: HostLink) => !L.dropped && !!L.client && L.way === "relay";

async function better(L: HostLink) {
  const t = triesOf(L);
  if (t.trying || !canMove(L) || !looked()) return;
  t.trying = true;
  const again = !t.first;
  t.first = false;
  let moved = false;
  try { moved = (await tryNear(L, again)) || (await tryDirect(L)); } catch {}
  t.trying = false;
  if (!moved) { t.failed++; soon(L); }
}
function soon(L: HostLink, ms = AGAIN_MS[Math.min(triesOf(L).failed, AGAIN_MS.length) - 1] ?? SOON_MS) {
  const t = triesOf(L);
  clearTimeout(t.timer);
  if (L.dropped) return;
  t.due = performance.now() + ms;
  t.timer = setTimeout(() => void better(L), ms);
}
openings.add((L) => { links.add(L); if (L.way === "relay") soon(L); else clearTimeout(triesOf(L).timer); });
breaks.add((L, lived) => { const t = triesOf(L); if (lived < LASTED_MS && performance.now() - changed > CHANGED_MS) t.failed++; else t.failed = 0; t.first = false; });
drops.add((L) => { links.delete(L); clearTimeout(all.get(L)?.timer); });
let hiddenAt = 0, changed = -Infinity;
/** The device may be on another network now: every way may be there again. (One that isn't through the relay just now is
 *  told by its opening.) */
function now() {
  changed = performance.now();
  for (const L of links) { triesOf(L).failed = 0; if (canMove(L)) soon(L); }
}

// ---- the way it is, and the time there and back
const PING_MS = 5000, LOOK_MS = 1000;
const watched = new Map<HostLink, Set<() => void>>();
let timer: ReturnType<typeof setInterval> | undefined;
export type Way = {
  way: WayIn;
  /** there and back, in ms; undefined until it's known */
  ms?: number;
  /** in a word or two: "direct · 3 ms" */
  text: string;
  /** …and as a sentence */
  title: string;
};
/** the time as it's shown: small changes aren't, or it would never be still */
const shown = new WeakMap<object, number>();
const steady = (c: object, ms: number) => { const s = shown.get(c); if (s !== undefined && Math.abs(ms - s) <= Math.max(1, s * 0.15)) return s; shown.set(c, ms); return ms; };
const about = (ms: number) => `${ms < 10 ? Math.max(1, Math.round(ms)) : Math.round(ms)} ms`;
/** How this page is connected to the host; null when it isn't. */
export function wayOf(record: HostRecord): Way | null {
  const L = linkOf(record);
  if (!L.client || !L.way) return null;
  const trip = L.client.trip, ms = trip && steady(L.client, trip.ms), t = ms === undefined ? "" : ` · ${about(ms)}`;
  const long = ms === undefined ? "" : ` There and back takes ${about(ms)}.`;
  const refused = L.port?.refused ? " If it's on this device: Sagebrush there doesn't take this page, and its log says how to allow it." : "";
  const said: Record<WayIn, [string, string]> = {
    near: ["this device", "Connected on this device, not through the relay."],
    direct: ["direct", "Connected straight to that computer, not through the relay."],
    relay: ["relay", `Connected through the relay${L.record.relay ? ` ${L.record.relay.replace(/^wss?:\/\//, "")}` : ""}.`],
  };
  return { way: L.way, ...(ms === undefined ? {} : { ms }), text: said[L.way][0] + t, title: said[L.way][1] + long + (L.way === "relay" ? refused : "") };
}
/** Keep the time current while `cb` listens (it's told when the way or the time changes): pings only when nothing else
 *  shows it, and only while the page is looked at. Call the answer when it's no longer shown. */
export function watchWay(record: HostRecord, cb: () => void): () => void {
  const L = linkOf(record), on = watched.get(L) ?? new Set();
  watched.set(L, on.add(cb));
  timer ??= setInterval(look, LOOK_MS);
  look();
  return () => {
    on.delete(cb);
    if (!on.size && watched.get(L) === on) watched.delete(L);
    if (!watched.size) { clearInterval(timer); timer = undefined; }
  };
}
const last = new WeakMap<HostLink, string>(), asked = new WeakMap<object, number>();
function look() {
  if (!looked()) return;
  const t = performance.now();
  for (const [L, on] of watched) {
    const c = L.client;
    if (c && L.way && t - (c.trip?.at ?? -Infinity) > PING_MS && t - (asked.get(c) ?? -Infinity) > PING_MS) { asked.set(c, t); void c.call("ping", {}, PING_MS).then(() => tell(L, on)); }
    tell(L, on);
  }
}
function tell(L: HostLink, on: Set<() => void>) {
  const w = wayOf(L.record), text = w ? w.text + w.title : "";
  if (last.get(L) === text) return;
  last.set(L, text);
  for (const f of [...on]) { try { f(); } catch {} }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", now);
  document.addEventListener("visibilitychange", () => {
    if (!looked()) { hiddenAt = performance.now(); return; }
    const t = performance.now();
    // (away for a while: the device may be on another network now)
    if (t - hiddenAt > 30_000) now();
    // (a try that came due meanwhile wasn't made)
    else for (const L of links) if (canMove(L) && !triesOf(L).trying && triesOf(L).due <= t) soon(L, 1000);
    look();
  });
}
