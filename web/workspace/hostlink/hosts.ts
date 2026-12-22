// The hosts this browser has paired with (P1), and pairing from a link. A record is the host's id, its pinned Noise
// key, its name and its ways in: nothing secret (the host knows this browser by its device key, device-key.ts; there's
// no session secret to keep). Kept in this origin's localStorage, so PROD and DEV each have their own.
// A record's key never changes: a link naming a known host with another key is refused (a host whose key really
// changed is forgotten and paired again), so a later link can't redirect a pairing.
import { deviceKey, type DeviceKey } from "./device-key";
import { b64u, connectHost, hello, type ConnectOptions, type HostAddress, type HostClient, type Reply } from "./host-client";
import { blockedHere, loopbackState, onThisDevice, whyNot, type Failure, type LoopbackState } from "./loopback";
import { allowedRelay, HOST_ID, NOISE_KEY, relayAddress, type Pairing } from "./pair-url";

export type HostRecord = { id: string; name: string; key: string; relay?: string; port?: number; paired: number };
const KEY = "sb-hosts-v1";

function valid(r: Partial<HostRecord>): r is HostRecord {
  return typeof r.id === "string" && HOST_ID.test(r.id) && typeof r.key === "string" && NOISE_KEY.test(r.key) && typeof r.name === "string" && r.name.length <= 80
    && (r.relay === undefined || relayAddress(r.relay) === r.relay) && (r.port === undefined || (Number.isInteger(r.port) && r.port > 0 && r.port < 65536))
    && (r.relay !== undefined || r.port !== undefined) && typeof r.paired === "number";
}

export function hostRecords(storage: Storage = localStorage): HostRecord[] {
  try {
    const all = JSON.parse(storage.getItem(KEY) ?? "[]");
    return Array.isArray(all) ? all.filter(valid) : [];
  } catch { return []; }
}
function put(list: HostRecord[], storage: Storage) { storage.setItem(KEY, JSON.stringify(list)); }

/** Keep `r`. False when this browser knows that host with another key. */
export function keepHost(r: HostRecord, storage: Storage = localStorage): boolean {
  if (!valid(r)) return false;
  const list = hostRecords(storage);
  const had = list.find((x) => x.id === r.id);
  if (had && had.key !== r.key) return false;
  put([...list.filter((x) => x.id !== r.id), r], storage);
  return true;
}
export function forgetHostRecord(id: string, storage: Storage = localStorage) { put(hostRecords(storage).filter((x) => x.id !== id), storage); }

/** The ways to reach a host, the relay first (it works from anywhere), then loopback. */
export function addressesOf(r: { id?: string; host?: string; key: string; relay?: string; port?: number }): HostAddress[] {
  const host = (r.id ?? r.host)!;
  return [...(r.relay ? [{ host, key: r.key, way: { relay: r.relay } }] : []), ...(r.port ? [{ host, key: r.key, way: { port: r.port } }] : [])];
}

export type PairOptions = Omit<ConnectOptions, "device"> & {
  device?: DeviceKey; relays: readonly string[]; storage?: Storage; name?: string; now?: () => number;
  /** (tests: a stand-in for connectHost) */
  connect?: typeof connectHost;
  /** (tests: a stand-in for loopbackState) */
  loopback?: () => Promise<LoopbackState>;
};

/** Connect to `a`; once more when the person allowed this device meanwhile but the socket was already lost (loopback.ts).
 *  Nothing was sent on a socket that never opened, the pairing code included. */
async function dial(a: HostAddress, o: ConnectOptions & Pick<PairOptions, "connect" | "loopback">): ReturnType<typeof connectHost> {
  const connect = o.connect ?? connectHost, state = o.loopback ?? loopbackState;
  const asks = onThisDevice(a.way) && (await state()) === "prompt";
  const c = await connect(a, o);
  return asks && "failed" in c && c.failed.unopened && (await state()) === "granted" && !o.signal?.aborted ? connect(a, o) : c;
}

/** Whether this browser can keep one more host record (a full localStorage is found before the host is asked). */
function roomFor(storage: Storage): boolean {
  const before = storage.getItem(KEY);
  try {
    storage.setItem(KEY, JSON.stringify([...hostRecords(storage), { id: "a".repeat(26), name: "x".repeat(80), key: "A".repeat(43), relay: "wss://" + "r".repeat(60), port: 65535, paired: Date.now() }]));
    return true;
  } catch { return false; }
  finally { try { if (before === null) storage.removeItem(KEY); else storage.setItem(KEY, before); } catch {} }
}
export type PairResult = { ok: true; record: HostRecord; fingerprint: string } | { ok: false; message: string; reply?: Reply };

/** How the person stops a pairing: `signal`, until its code is sent (onCode, called just before). From then on the host
 *  may have paired this browser, so the pairing goes on to its end. */
export type Attempt = { signal?: AbortSignal; onCode?: () => void };

/** Pair with the host a link names: its code at hello, over the first way in that opens; kept on success. */
export async function pairFromLink(p: Pairing & Attempt, o: PairOptions): Promise<PairResult> {
  const storage = o.storage ?? localStorage;
  if (!p.code) return { ok: false, message: "This link has no pairing code. Make a new one on the host." };
  if (p.relay && !allowedRelay(p.relay, o.relays)) return { ok: false, message: `This page doesn't use the relay ${p.relay}. Pair from the host's own site, or on this computer.` };
  const known = hostRecords(storage).find((x) => x.id === p.host);
  if (known && known.key !== p.key) return { ok: false, message: "This browser already knows that host with another key. Forget it first, then pair again." };
  if (!roomFor(storage)) return { ok: false, message: "This browser's storage for this site is full, so it couldn't remember the host. Free some space (or clear this site's data), then pair again." };
  let device: DeviceKey;
  try { device = o.device ?? (await deviceKey()); } catch (e) { return { ok: false, message: (e as Error).message }; }
  const fails: Failure[] = [];
  for (const a of addressesOf(p)) {
    const c = p.signal?.aborted ? null : await dial(a, { ...o, device, signal: p.signal });
    if (!c || p.signal?.aborted) { if (c && "client" in c) c.client.close(1000, "stopped"); return { ok: false, message: "Pairing was cancelled." }; }
    if ("failed" in c) { fails.push({ way: a.way, ...c.failed }); continue; }
    p.onCode?.();
    const r = await hello(c.client, { code: p.code, name: o.name });
    const res = r.result as { host?: { id: string; name: string }; device?: { fingerprint: string }; paired?: string } | undefined;
    if (!res?.host || res.host.id !== p.host) { c.client.close(1000, "refused"); return { ok: false, message: r.error?.message ?? (r.closed || r.timeout ? "the host closed the connection while pairing" : "the host refused the pairing"), reply: r }; }
    const record: HostRecord = { id: p.host, name: String(res.host.name ?? "").slice(0, 80) || "a host", key: p.key, ...(p.relay ? { relay: p.relay } : {}), ...(p.port ? { port: p.port } : {}), paired: (o.now ?? Date.now)() };
    let kept = false, why = "";
    try { kept = keepHost(record, storage); } catch (e) { why = String((e as Error)?.message ?? e).slice(0, 200); }
    if (!kept) {
      // (the host has this browser, but this browser couldn't write its record. The host's side is left as it is: a
      //  removed key can never pair again, and a browser already paired before must stay paired. The same link,
      //  opened again once there's room, finishes the pairing: the host already knows this browser's key.)
      c.client.close(1000, "not kept");
      const where = why ? ` (${why})` : "";
      return {
        ok: false,
        message: known || res.paired === "known"
          ? `This browser couldn't update what it remembers about the host${where}. It's still paired. Free some space for this site to save the change.`
          : `The host now knows this browser, but this browser couldn't remember the host${where}. Free some space for this site, then open the same link again to finish.`,
      };
    }
    c.client.close(1000, "paired");
    return { ok: true, record, fingerprint: res.device?.fingerprint ?? "" };
  }
  return { ok: false, message: await whyNot(fails, o.loopback) };
}

/** Connect to a remembered host and say hello (this browser's device key, no code): the client, or why not (`blocked`:
 *  the browser says it blocks this device, the host's only way in). */
export async function openHost(r: HostRecord, o: Omit<PairOptions, "storage" | "name">): Promise<{ client: HostClient; hello: Reply } | { failed: string; blocked?: boolean }> {
  let device: DeviceKey;
  try { device = o.device ?? (await deviceKey()); } catch (e) { return { failed: (e as Error).message }; }
  let last = "the host couldn't be reached";
  const fails: Failure[] = [];
  for (const a of addressesOf(r)) {
    if ("relay" in a.way && !allowedRelay(a.way.relay, o.relays)) continue;
    const c = await dial(a, { ...o, device });
    if ("failed" in c) { last = c.failed.reason || `closed (${c.failed.code})`; fails.push({ way: a.way, ...c.failed }); continue; }
    const h = await hello(c.client);
    if (h.error) { c.client.close(1000, "refused"); return { failed: h.error.message }; }
    // (no answer to hello (the connection closed, or timed out): this way didn't work; the next is tried)
    if (h.result === undefined) { c.client.close(1000, "no hello"); last = h.closed ? (h.closed.reason || `closed (${h.closed.code})`) : "the host didn't answer"; fails.push({ way: a.way, code: h.closed?.code ?? 4408, reason: last }); continue; }
    return { client: c.client, hello: h };
  }
  return { failed: last, blocked: await blockedHere(fails, o.loopback) };
}

/** Forget a host: this browser asks the host to drop its device key (when it can reach it), then forgets the record. */
export async function forgetHost(r: HostRecord, o: Omit<PairOptions, "name">): Promise<{ removedAtHost: boolean; blocked: boolean }> {
  let removedAtHost = false, blocked = false;
  try {
    const device = o.device ?? (await deviceKey());
    const h = await openHost(r, { ...o, device });
    if ("client" in h) {
      const rr = await h.client.call("device.remove", { key: b64u(device.publicRaw) });
      removedAtHost = (rr.result as { removed?: boolean } | undefined)?.removed === true || rr.closed?.code === 4403;
      h.client.close();
    } else blocked = h.blocked === true;
  } catch {}
  forgetHostRecord(r.id, o.storage ?? localStorage);
  return { removedAtHost, blocked };
}
