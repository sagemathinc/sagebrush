// The hosts this browser has paired with (P1), and pairing from a link. A record is the host's id, its pinned Noise
// key, its name and its ways in: nothing secret (the host knows this browser by a device key made for it, device-key.ts;
// there's no session secret to keep). Kept in this origin's localStorage, so PROD and DEV each have their own.
// A record's key never changes: a link naming a known host with another key is refused (a host whose key really
// changed is forgotten and paired again), so a later link can't redirect a pairing.
import type { Identity } from "../../../host/src/link/vouch.ts";
import { hostKey, idbStore, KeyLost, type DeviceKey, type KeyStore } from "./device-key";
import { b64u, connectHost, hello, portOf, type ConnectOptions, type HostAddress, type HostClient, type Reply, type Way } from "./host-client";
import { blockedHere, loopbackState, onThisDevice, unanswered, UNANSWERED, whyNot, type Failure, type LoopbackState } from "./loopback";
import { allowedRelay, HOST_ID, NOISE_KEY, relayAddress, type Pairing } from "./pair-url";
import { HOSTS_ACCOUNT, HOSTS_KEY, linkEpoch, pairedSince, undoOnForget } from "./sign-out";

export type HostRecord = { id: string; name: string; key: string; relay?: string; port?: number; paired: number };
const KEY = HOSTS_KEY;
/** Told (on window) when this tab changes its host records: a host paired or forgotten. */
export const HOSTS_CHANGED = "sb-hosts-changed";

// (anything may stand in the list: an entry that is no record is passed over, and the others are kept)
export function valid(r: Partial<HostRecord> | null | undefined): r is HostRecord {
  return !!r && typeof r.id === "string" && HOST_ID.test(r.id) && typeof r.key === "string" && NOISE_KEY.test(r.key) && typeof r.name === "string" && r.name.length <= 80
    && (r.relay === undefined || (typeof r.relay === "string" && relayAddress(r.relay) === r.relay)) && (r.port === undefined || (Number.isInteger(r.port) && r.port > 0 && r.port < 65536))
    && (r.relay !== undefined || r.port !== undefined) && typeof r.paired === "number";
}

export function hostRecords(storage: Storage = localStorage): HostRecord[] {
  try {
    const all = JSON.parse(storage.getItem(KEY) ?? "[]");
    return Array.isArray(all) ? all.filter(valid) : [];
  } catch { return []; }
}
function put(list: HostRecord[], storage: Storage) {
  storage.setItem(KEY, JSON.stringify(list));
  if (typeof window !== "undefined" && typeof Event === "function") { try { window.dispatchEvent(new Event(HOSTS_CHANGED)); } catch {} }
}

/** Keep `r`. False when this browser knows that host with another key. */
export function keepHost(r: HostRecord, storage: Storage = localStorage): boolean {
  if (!valid(r)) return false;
  const list = hostRecords(storage);
  const had = list.find((x) => x.id === r.id);
  if (had && had.key !== r.key) return false;
  put([...list.filter((x) => x.id !== r.id), r], storage);
  if (!had) pairedSince(r.id);
  return true;
}
/** Keep the port the host says it listens on, on its own device: it's paired from a link without one, or it moved. (Only a
 *  way to try: what answers there still has to show the host's key.) True when that changed the record. */
export function keepPort(id: string, key: string, port: number, storage: Storage = localStorage): boolean {
  const had = hostRecords(storage).find((x) => x.id === id && x.key === key);
  if (!had || had.port === port) return false;
  try { return keepHost({ ...had, port }, storage); } catch { return false; }
}
/** Keep all of these instead, in one write. */
export const keepHosts = (list: HostRecord[]) => put(list, localStorage);
export function forgetHostRecord(id: string, storage: Storage = localStorage) {
  // (it was put here from the account's list, and what came with it is still to be (account-local.ts finish): not this one again)
  try { const f = JSON.parse(storage.getItem(HOSTS_ACCOUNT) ?? "null"), l = f?.doing?.hosts; if (Array.isArray(l) && l.some((r) => r.id === id)) { f.doing.hosts = l.filter((r) => r.id !== id); storage.setItem(HOSTS_ACCOUNT, JSON.stringify(f)); } } catch {}
  put(hostRecords(storage).filter((x) => x.id !== id), storage);
}

/** The ways to reach a host, the relay first (it works from anywhere), then loopback; `near`: loopback first. */
export function addressesOf(r: { id?: string; host?: string; key: string; relay?: string; port?: number }, near = false): HostAddress[] {
  const host = (r.id ?? r.host)!;
  if (near) return addressesOf(r).reverse();
  return [...(r.relay ? [{ host, key: r.key, way: { relay: r.relay } }] : []), ...(r.port ? [{ host, key: r.key, way: { port: r.port } }] : [])];
}

/** how long this device is tried before the relay */
const NEAR_MS = 1500;
export type PairOptions = Omit<ConnectOptions, "device"> & {
  /** (tests: one key for all, never made anew; or where the keys are kept) */
  device?: DeviceKey; keys?: (host?: string) => KeyStore;
  relays: readonly string[]; storage?: Storage; name?: string; now?: () => number;
  /** (tests: a stand-in for connectHost) */
  connect?: typeof connectHost;
  /** (tests: a stand-in for loopbackState) */
  loopback?: () => Promise<LoopbackState>;
  /** (tests: a stand-in for unanswered) */
  question?: typeof unanswered;
  /** (pairing) called just before the code is sent. `signal` stops a pairing only until then: from then on the host may
   *  have paired this browser, so the pairing goes on to its end */
  onCode?: () => void;
};

/** Who this browser is in the person's account, said to a host as it connects (page/host-follow.ts sets it); undefined while
 *  that isn't known: a host that knows this browser needs it only once. */
export const saysWho: { of?: (h: { id: string; key: string }, channel: Uint8Array) => Promise<Identity | undefined> } = {};
const who = async (h: { id: string; key: string }, d: DeviceKey) => { try { return await saysWho.of?.(h, d.publicRaw); } catch { return undefined; } };
/** The key a connection was opened with, and whether it was said on it who this browser is. */
export const metAs = new WeakMap<HostClient, { channel: Uint8Array; said: boolean }>();
/** A host that has removed this browser never takes the key it knew again: a new one for it. (The one shared by those paired
 *  before each had its own stays, for the others) */
async function renew(host: string, device: DeviceKey, keys?: PairOptions["keys"]): Promise<DeviceKey> {
  if (await (keys ?? idbStore)(host).get()) await device.drop();
  return hostKey(host, false, keys);
}

/** Connect to `a`; once more when the person allowed this device meanwhile but the socket was already lost (loopback.ts),
 *  and a little later when a relay asks for that.
 *  Nothing was sent on a socket that never opened, the pairing code included. Signed out meanwhile (sign-out.ts):
 *  no socket is opened, nor opened again. `asked`: whether a way tried before brought up
 *  the browser's question, which may still be open (loopback.ts unanswered). */
async function dial(a: HostAddress, o: ConnectOptions & Pick<PairOptions, "connect" | "loopback" | "question">, asked = { left: false }): ReturnType<typeof connectHost> {
  const connect = o.connect ?? connectHost, state = o.loopback ?? loopbackState;
  const epoch = linkEpoch();
  const asks = onThisDevice(a.way) && (await state()) === "prompt";
  if (linkEpoch() !== epoch) return { failed: { code: 1000, reason: "signed out", unopened: true } };
  // (only from the moment the socket is made can there be a question: before it, the person may have been in another tab)
  let closed: (() => Promise<boolean>) | undefined;
  const over = new AbortController();
  let c: Awaited<ReturnType<typeof connectHost>>;
  try {
    c = await connect(a, asks ? { ...o, onDial: () => { closed ??= (o.question ?? unanswered)({ asked, signal: over.signal }); } } : o);
    if (asks && "failed" in c && c.failed.unopened) {
      const now = await state();
      if (now === "granted" && !o.signal?.aborted && linkEpoch() === epoch) c = await connect(a, o);
      else if (now === "prompt" && c.failed.code === 1006 && (await closed?.())) return { failed: { ...c.failed, unanswered: true } };
    }
  } finally { over.abort(); }
  // (nothing is wrong when a relay says SOON: asked again after a second or so, each at a moment of its own, and twice at most)
  for (let n = 0; n < 2 && soon(c); n++) {
    await pause(1000 + 500 * Math.random(), o.signal);
    if (o.signal?.aborted || linkEpoch() !== epoch) break;
    c = await connect(a, o);
  }
  return soon(c) ? { failed: { code: SOON, reason: "new connections to it have to wait a moment" } } : c;
}
/** A relay's code for "no new connection to this host just now, try again shortly" */
const SOON = 4430;
const soon = (c: Awaited<ReturnType<typeof connectHost>>) => "failed" in c && c.failed.code === SOON;
/** `ms`, or until it's stopped */
const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((r) => {
  const over = () => { clearTimeout(t); signal?.removeEventListener("abort", over); r(); }, t = setTimeout(over, ms);
  if (signal?.aborted) over(); else signal?.addEventListener("abort", over);
});

/** Whether this browser can keep one more host record (a full localStorage is found before the host is asked). */
function roomFor(storage: Storage): boolean {
  // (tried under a name of its own: the records themselves are never touched, for another tab may be writing them)
  const room = `${KEY}-room`;
  try {
    storage.setItem(room, JSON.stringify([{ id: "a".repeat(26), name: "x".repeat(80), key: "A".repeat(43), relay: "wss://" + "r".repeat(60), port: 65535, paired: Date.now() }]));
    return true;
  } catch { return false; }
  finally { try { storage.removeItem(room); } catch {} }
}
export type PairResult = { ok: true; record: HostRecord; fingerprint: string } | { ok: false; message: string; reply?: Reply };

const NO_CODE = "This link has no pairing code. Make a new one on your computer.";
/** Why this link can't pair this browser, however its host is reached; "" when nothing here is in its way. */
export function cantPair(p: Pairing, storage: Storage = localStorage): string {
  if (!p.code) return NO_CODE;
  const known = hostRecords(storage).find((x) => x.id === p.host);
  if (known && known.key !== p.key) return "This browser already knows that computer with another key. Forget it first, then pair again.";
  return roomFor(storage) ? "" : "This browser's storage for this site is full, so it couldn't remember the computer. Try pairing in another browser on this device.";
}

/** Pair with the host a link names: its code at hello, over the first way in that opens; kept on success. A host that has
 *  removed this browser never takes the key it knew again: it's given a new one, which the same code pairs. */
export async function pairFromLink(p: Pairing, o: PairOptions): Promise<PairResult> {
  const storage = o.storage ?? localStorage;
  const epoch = linkEpoch();
  if (!p.code) return { ok: false, message: NO_CODE };
  if (p.relay && !allowedRelay(p.relay, o.relays)) return { ok: false, message: `This page doesn't use the relay ${p.relay}. Pair from the site your computer uses, or on the computer itself.` };
  const cant = cantPair(p, storage);
  if (cant) return { ok: false, message: cant };
  const known = hostRecords(storage).find((x) => x.id === p.host);
  const signedOut: PairResult = { ok: false, message: "Signed out while pairing, so this browser didn't pair with the computer." };
  // (stopped already: no key is looked for, or made)
  if (o.signal?.aborted) return { ok: false, message: "Pairing was cancelled." };
  let device: DeviceKey;
  try {
    device = o.device ?? (await hostKey(p.host, !!known, o.keys).catch(async (e) => {
      if (!(e instanceof KeyLost)) throw e;
      // (this link is how the person pairs it again: a new key, for this host alone. What's left of the shared one stays,
      //  for the hosts that know this browser by it)
      // (signed out meanwhile: nothing more is deleted or made. hostKey goes by the sign-outs from its own start on, so
      //  that is asked right before it)
      const over = () => { if (linkEpoch() !== epoch) throw e; };
      const left = await (o.keys ?? idbStore)(p.host).get();
      over();
      if (left !== undefined) await e.drop();
      over();
      return hostKey(p.host, false, o.keys);
    }));
  } catch (e) { return linkEpoch() !== epoch ? signedOut : { ok: false, message: (e as Error).message }; }
  const fails: Failure[] = [], ways = addressesOf(p), asked = { left: false };
  // (once the code is sent, a stop doesn't count any more, also while it goes a second time, with a new key)
  let renewed = !!o.device, sent = false;
  const stopped = () => !!o.signal?.aborted && !sent;
  for (let i = 0; i < ways.length; i++) {
    const a = ways[i];
    // (signed out while pairing (sign-out.ts): the host isn't given the code, and nothing is kept)
    if (linkEpoch() !== epoch) return signedOut;
    const c = stopped() ? null : await dial(a, { ...o, ...(sent ? { signal: undefined } : {}), device }, asked);
    if (linkEpoch() !== epoch) { if (c && "client" in c) c.client.close(1000, "signed out"); return signedOut; }
    if (!c || stopped()) { if (c && "client" in c) c.client.close(1000, "stopped"); return { ok: false, message: "Pairing was cancelled." }; }
    // (the person closed the browser's question: another way to this device would only ask it again)
    if ("failed" in c && c.failed.unanswered) return { ok: false, message: UNANSWERED };
    if ("failed" in c) { fails.push({ way: a.way, ...c.failed }); continue; }
    const identity = await who({ id: p.host, key: p.key }, device);
    if (linkEpoch() !== epoch) { c.client.close(1000, "signed out"); return signedOut; }
    if (stopped()) { c.client.close(1000, "stopped"); return { ok: false, message: "Pairing was cancelled." }; }
    if (!sent) o.onCode?.();
    sent = true;
    const r = await hello(c.client, { code: p.code, name: o.name, identity });
    if (linkEpoch() !== epoch) { c.client.close(1000, "signed out"); return signedOut; }
    if (!renewed && (r.error?.data as { reason?: string } | undefined)?.reason === "removed") {
      renewed = true;
      c.client.close(1000, "a new key");
      try { device = await renew(p.host, device, o.keys); } catch (e) { return linkEpoch() !== epoch ? signedOut : { ok: false, message: (e as Error).message }; }
      i--;
      continue;
    }
    const res = r.result as { host?: { id: string; name: string }; device?: { fingerprint: string }; paired?: string } | undefined;
    if (!res?.host || res.host.id !== p.host) { c.client.close(1000, "refused"); return { ok: false, message: r.error?.message ?? (r.closed || r.timeout ? "The computer didn't answer in time, though it may have this browser now. Open the same link again to finish." : "The computer refused the pairing."), reply: r }; }
    const record: HostRecord = { id: p.host, name: String(res.host.name ?? "").slice(0, 80) || "a computer", key: p.key, ...(p.relay ? { relay: p.relay } : {}), ...(p.port ? { port: p.port } : {}), paired: (o.now ?? Date.now)() };
    let kept = false, why = "";
    try { kept = keepHost(record, storage); } catch (e) { why = String((e as Error)?.message ?? e).slice(0, 200); }
    if (!kept) {
      // (the host has this browser, but this browser couldn't write its record. The host's side is left as it is, and
      //  the key too: a browser already paired before must stay paired. The same link,
      //  opened again once there's room, finishes the pairing: the host already knows this browser's key.)
      c.client.close(1000, "not kept");
      const where = why ? ` (${why})` : "";
      return {
        ok: false,
        message: known || res.paired === "known"
          ? `This browser couldn't update what it remembers about the computer${where}. It's still paired. Free some space for this site to save the change.`
          : `The computer now knows this browser, but this browser couldn't remember the computer${where}. Free some space for this site, then open the same link again to finish.`,
      };
    }
    undoOnForget(() => { if (hostRecords(storage).some((x) => x.id === record.id && x.paired === record.paired)) forgetHostRecord(record.id, storage); });
    c.client.close(1000, "paired");
    return { ok: true, record, fingerprint: res.device?.fingerprint ?? "" };
  }
  if (linkEpoch() !== epoch) return signedOut;
  return { ok: false, message: await whyNot(fails, o.loopback) };
}

/** the errors by which a host says that this browser may not, or can't, talk to it (host/src/protocol.ts ERR:
 *  PROTOCOL_UNSUPPORTED, NOT_ALLOWED, BAD_PARAMS, UNKNOWN_METHOD) */
const NOES = new Set([-32001, -32003, -32602, -32601]);
/** a refused hello's reason (host/src/sessions.ts Refusal): this browser was removed there, or isn't known there */
const removedThere = (d: unknown) => ["removed", "unknown"].includes((d as { reason?: string } | null | undefined)?.reason ?? "");
/** Connect to a remembered host and say hello (this browser's device key, no code): the client, or why not (`blocked`:
 *  the browser says it blocks this device, the host's only way in). */
export async function openHost(r: HostRecord, o: Omit<PairOptions, "storage" | "name" | "relays"> & { /** the relays it may use; or how to ask for them, which is done only once the relay is about to be dialed */ relays: readonly string[] | (() => Promise<readonly string[]>); /** nobody asked for it now: no way in is tried that the browser would ask the person about */ quiet?: boolean }): Promise<{ client: HostClient; hello: Reply; way: Way } | { failed: string; blocked?: boolean; /** the host answered, and said no */ refused?: true; /** …because this browser isn't one of its own any more */ removed?: true; /** …and why, in one word (host/src/sessions.ts) */ reason?: string; /** …though it takes a word of who this browser is in the account */ takes?: boolean; /** `quiet`: a way in was left out */ skipped?: true }> {
  // (a sign-out at any point ends it (sign-out.ts): no other way in is tried, and no connection given back)
  const epoch = linkEpoch(), signedOut = { failed: "signed out" };
  let device: DeviceKey;
  try { device = o.device ?? (await hostKey(r.id, true, o.keys)); } catch (e) { return { failed: (e as Error).message }; }
  let last = "that computer couldn't be reached", skipped = false;
  const fails: Failure[] = [];
  // (a host on this very device is reached at once by its port, without going through the relay and back. Tried first
  //  only where the browser won't ask the person about it, and briefly: on another computer nothing listens there, or
  //  something that isn't this host, whose key it then can't show)
  const near = !!r.port && !!r.relay && (await (o.loopback ?? loopbackState)()) === "granted";
  if (linkEpoch() !== epoch) return signedOut;
  const ways = addressesOf(r, near);
  for (let i = 0, renewed = !!o.device; i < ways.length; i++) {
    const a = ways[i];
    if (linkEpoch() !== epoch) return signedOut;
    if ("relay" in a.way) {
      const relays = typeof o.relays === "function" ? await o.relays() : o.relays;
      if (linkEpoch() !== epoch) return signedOut;
      if (!allowedRelay(a.way.relay, relays)) continue;
    }
    if (o.quiet && onThisDevice(a.way)) {
      const may = await (o.loopback ?? loopbackState)();
      if (linkEpoch() !== epoch) return signedOut;
      if (may === "prompt") { skipped = true; continue; }
    }
    if (o.signal?.aborted) return { failed: "stopped" };
    const c = await dial(a, { ...o, device, ...(near && "port" in a.way ? { handshakeMs: NEAR_MS, askMs: NEAR_MS } : {}) });
    if ("failed" in c) { last = c.failed.reason || `closed (${c.failed.code})`; fails.push({ way: a.way, ...c.failed }); continue; }
    const identity = await who(r, device);
    if (linkEpoch() !== epoch) { c.client.close(1000, "signed out"); return signedOut; }
    const h = await hello(c.client, { identity });
    if (linkEpoch() !== epoch) { c.client.close(1000, "signed out"); return signedOut; }
    // (a no is a no in every way in; an error that isn't one (its disk full, say) may be over the next time)
    if (h.error && NOES.has(h.error.code)) {
      c.client.close(1000, "refused");
      const d = h.error.data as { reason?: unknown; identities?: unknown } | null | undefined, reason = String(d?.reason ?? ""), takes = d?.identities === 1;
      // (removed there, and one of the person's browsers may have let it in again since: with another key, once)
      if (reason === "removed" && takes && identity && !renewed) {
        renewed = true;
        try { device = await renew(r.id, device, o.keys); } catch (e) { return linkEpoch() !== epoch ? signedOut : { failed: (e as Error).message }; }
        i--;
        continue;
      }
      return { failed: h.error.message, refused: true, reason, takes, ...(removedThere(d) ? { removed: true } : {}) };
    }
    if (h.error) { c.client.close(1000, "failed"); last = h.error.message; fails.push({ way: a.way, code: 4408, reason: last }); continue; }
    // (no answer to hello (the connection closed, or timed out): this way didn't work; the next is tried)
    if (h.result === undefined) { c.client.close(1000, "no hello"); last = h.closed ? (h.closed.reason || `closed (${h.closed.code})`) : "that computer didn't answer"; fails.push({ way: a.way, code: h.closed?.code ?? 4408, reason: last }); continue; }
    metAs.set(c.client, { channel: device.publicRaw, said: !!identity });
    return { client: c.client, hello: h, way: a.way };
  }
  if (linkEpoch() !== epoch) return signedOut;
  if (skipped && !fails.length) last = "your browser would ask first whether this site may reach this device";
  return { failed: last, blocked: await blockedHere(fails, o.loopback), ...(skipped ? { skipped } : {}) };
}

/** Forget a host: this browser asks the host to drop its device key (when it can reach it), then forgets the record and
 *  deletes the key, which was for that host alone: nothing can use it any more, whether the host heard of it or not. */
export async function forgetHost(r: HostRecord, o: Omit<PairOptions, "name">): Promise<{ removedAtHost: boolean; blocked: boolean }> {
  let removedAtHost = false, blocked = false;
  const epoch = linkEpoch();
  try {
    const device = o.device ?? (await hostKey(r.id, true, o.keys));
    if (linkEpoch() !== epoch) return { removedAtHost, blocked };
    const h = await openHost(r, { ...o, device });
    if ("client" in h) {
      // (this host is forgotten, not this browser: it may be let in there again)
      const rr = await h.client.call("device.remove", { key: b64u(device.publicRaw), forget: true });
      removedAtHost = (rr.result as { removed?: boolean } | undefined)?.removed === true || (rr.closed?.code === 4403 && rr.closed.reason === "this device was removed");
      h.client.close();
    } else blocked = h.blocked === true;
  } catch {}
  // (signed out meanwhile: the record went with the rest, and one there now is a newer pairing's)
  if (linkEpoch() === epoch) {
    forgetHostRecord(r.id, o.storage ?? localStorage);
    const keys = o.keys ?? idbStore;
    if (!o.device) try { await keys(r.id).clear(); if (!hostRecords(o.storage ?? localStorage).length) await keys().clear(); } catch {}
  }
  return { removedAtHost, blocked };
}
