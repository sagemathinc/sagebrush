// The hosts this browser has paired with (P1), and pairing from a link. A record is the host's id, its pinned Noise
// key, its name and its ways in: nothing secret (the host knows this browser by its device key, device-key.ts; there's
// no session secret to keep). Kept in this origin's localStorage, so PROD and DEV each have their own.
// A record's key never changes: a link naming a known host with another key is refused (a host whose key really
// changed is forgotten and paired again), so a later link can't redirect a pairing.
import { deviceKey, type DeviceKey } from "./device-key";
import { b64u, connectHost, hello, type ConnectOptions, type HostAddress, type HostClient, type Reply } from "./host-client";
import { allowedRelay, HOST_ID, NOISE_KEY, relayOrigin, type Pairing } from "./pair-url";

export type HostRecord = { id: string; name: string; key: string; relay?: string; port?: number; paired: number };
const KEY = "sb-hosts-v1";

function valid(r: Partial<HostRecord>): r is HostRecord {
  return typeof r.id === "string" && HOST_ID.test(r.id) && typeof r.key === "string" && NOISE_KEY.test(r.key) && typeof r.name === "string" && r.name.length <= 80
    && (r.relay === undefined || relayOrigin(r.relay) === r.relay) && (r.port === undefined || (Number.isInteger(r.port) && r.port > 0 && r.port < 65536))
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

export type PairOptions = Omit<ConnectOptions, "device"> & { device?: DeviceKey; relays: readonly string[]; storage?: Storage; name?: string; now?: () => number };
export type PairResult = { ok: true; record: HostRecord; fingerprint: string } | { ok: false; message: string; reply?: Reply };

/** Pair with the host a link names: its code at hello, over the first way in that opens; kept on success. */
export async function pairFromLink(p: Pairing, o: PairOptions): Promise<PairResult> {
  const storage = o.storage ?? localStorage;
  if (!p.code) return { ok: false, message: "This link has no pairing code. Make a new one on the host." };
  if (p.relay && !allowedRelay(p.relay, o.relays)) return { ok: false, message: `This page doesn't use the relay ${p.relay}. Pair from the host's own site, or on this computer.` };
  const known = hostRecords(storage).find((x) => x.id === p.host);
  if (known && known.key !== p.key) return { ok: false, message: "This browser already knows that host with another key. Forget it first, then pair again." };
  let device: DeviceKey;
  try { device = o.device ?? (await deviceKey()); } catch (e) { return { ok: false, message: (e as Error).message }; }
  let last = "the host couldn't be reached";
  for (const a of addressesOf(p)) {
    const c = await connectHost(a, { ...o, device });
    if ("failed" in c) { last = c.failed.reason || `closed (${c.failed.code})`; continue; }
    const r = await hello(c.client, { code: p.code, name: o.name });
    c.client.close(1000, "paired");
    const res = r.result as { host?: { id: string; name: string }; device?: { fingerprint: string } } | undefined;
    if (!res?.host || res.host.id !== p.host) return { ok: false, message: r.error?.message ?? "the host refused the pairing", reply: r };
    const record: HostRecord = { id: p.host, name: String(res.host.name ?? "").slice(0, 80) || "a host", key: p.key, ...(p.relay ? { relay: p.relay } : {}), ...(p.port ? { port: p.port } : {}), paired: (o.now ?? Date.now)() };
    if (!keepHost(record, storage)) return { ok: false, message: "this pairing couldn't be kept in this browser" };
    return { ok: true, record, fingerprint: res.device?.fingerprint ?? "" };
  }
  return { ok: false, message: `The host couldn't be reached: ${last}.` };
}

/** Connect to a remembered host and say hello (this browser's device key, no code): the client, or why not. */
export async function openHost(r: HostRecord, o: Omit<PairOptions, "storage" | "name">): Promise<{ client: HostClient; hello: Reply } | { failed: string }> {
  let device: DeviceKey;
  try { device = o.device ?? (await deviceKey()); } catch (e) { return { failed: (e as Error).message }; }
  let last = "the host couldn't be reached";
  for (const a of addressesOf(r)) {
    if ("relay" in a.way && !allowedRelay(a.way.relay, o.relays)) continue;
    const c = await connectHost(a, { ...o, device });
    if ("failed" in c) { last = c.failed.reason || `closed (${c.failed.code})`; continue; }
    const h = await hello(c.client);
    if (h.error) { c.client.close(1000, "refused"); return { failed: h.error.message }; }
    return { client: c.client, hello: h };
  }
  return { failed: last };
}

/** Forget a host: this browser asks the host to drop its device key (when it can reach it), then forgets the record. */
export async function forgetHost(r: HostRecord, o: Omit<PairOptions, "name">): Promise<{ removedAtHost: boolean }> {
  let removedAtHost = false;
  try {
    const device = o.device ?? (await deviceKey());
    const h = await openHost(r, { ...o, device });
    if ("client" in h) {
      const rr = await h.client.call("device.remove", { key: b64u(device.publicRaw) });
      removedAtHost = (rr.result as { removed?: boolean } | undefined)?.removed === true || rr.closed?.code === 4403;
      h.client.close();
    }
  } catch {}
  forgetHostRecord(r.id, o.storage ?? localStorage);
  return { removedAtHost };
}
