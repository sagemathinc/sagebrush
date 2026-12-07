// The page's one way to an agent host's channel (test-fleet-core.mjs N-3: the only module naming fleet/channel or
// fleet/client). A kernel on the host, as a WebSocket-shaped text socket the notebook's tunnel runs over: the browser
// channel (fleet/client/web-channel.mjs, Noise IK over a WebSocket, a record signed by the device) opens a scope-host
// session, and one kernel stream on it is the socket. The core it signs with is fleetCore()'s, so this page's
// WebCrypto is the one backend; the Noise itself is @noble's (fleet/channel/crypto-noble.mjs), which is why this module
// is a chunk of its own, loaded by a dynamic import and never at a page's start.
import { fleetCore } from "./fleet/install";
import { openWebChannel, streamSocket } from "./fleet/client/web-channel.mjs";
import { CAPS } from "./fleet/channel/streams.mjs";

/** One host, as the person's fleet names it. Every key is base64url; hostKey is the host certificate's enc_key. */
export interface HostChannel {
  url: string;
  aud: string;
  fleet: string;
  host: string;
  hostKey: string;
  host_gen: number;
  chain_seq?: number;
  device: { id: string; seed: string };
  suite?: "aesgcm" | "chachapoly";
}

export interface KernelSocket {
  readyState: number;
  onmessage: ((ev: { data: string }) => void) | null;
  onclose: ((ev: { code: number; reason: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(text: string): void;
  close(code?: number): void;
}

/** A scope-host session on the host, signed with the device key made from its seed (the seed's bytes wiped after). */
async function openSession(h: HostChannel) {
  const core = fleetCore();
  const seed = core.unb64(h.device.seed, 32);
  let key;
  try { key = await core.keyFromSeed(seed); } finally { seed.fill(0); }
  return openWebChannel({
    url: h.url, aud: h.aud, fleet: h.fleet, host: h.host, hostKey: core.unb64(h.hostKey, 32), host_gen: h.host_gen,
    chain_seq: h.chain_seq ?? 0, device: { id: h.device.id, key }, scope: "host", suite: h.suite ?? "aesgcm",
  });
}

/** The languages a host's kernel provider runs (sagebrush-agent kernel-provider.mjs: any other is refused there). */
export const KERNEL_LANGS = Object.freeze(["sage", "python", "magma", "matlab"]);

/**
 * A kernel for `lang` on the host: { socket, close } once the host has answered and the kernel stream is open. Ending
 * the socket ends the stream; close() ends the whole session. Rejects as openWebChannel does (code "unreachable",
 * "refused", "timeout", "bad_form").
 */
export async function openHostKernel(h: HostChannel, lang: string): Promise<{ socket: KernelSocket; close: () => void }> {
  // (checked here too, before any socket: the host would refuse it "forbidden" after a whole handshake)
  if (!KERNEL_LANGS.includes(lang)) throw Object.assign(new Error(`not a kernel language: ${lang}`), { code: "bad_form" });
  const ch = await openSession(h);
  let st;
  try { st = await ch.session.open("kernel", { lang }); } catch (e) { ch.close(); throw e; }
  return { socket: streamSocket(st), close: () => ch.close() };
}

/** A files verb's refusal: its code (bad_form, not_found, exists, conflict, not_folder, is_folder, symlink, too_large,
 *  io; or closed, protocol here) and the host's detail (conflict's current entry, say). */
export class HostFilesError extends Error {
  constructor(readonly code: string, readonly detail?: unknown, message?: string) { super(message ?? code); }
}

/** The host's caps on a write (sagebrush-agent files-provider.mjs WRITE_MAX, STAGE_MAX): a file over HOST_WRITE_MAX is
 *  sent in staged parts of at most HOST_WRITE_MAX each, up to HOST_STAGE_MAX in all. */
export const HOST_WRITE_MAX = 512 * 1024;
export const HOST_STAGE_MAX = 64 * 1024 * 1024;
const MiB = (n: number) => `${(n / (1024 * 1024)).toFixed(n < 1024 * 1024 ? 2 : 1)} MiB`;
const sized = (n: number) => `${MiB(n)} (${n} bytes)`; // (exact bytes too: at a boundary the MiB figures alone are equal)
/** too_large, said plainly: the message a save shows (never a silent failure). */
const tooLarge = (size: number, limit: number) =>
  new HostFilesError("too_large", { size, limit }, `The file is too large to save on this host: ${sized(size)}, and the limit is ${sized(limit)}.`);
/** A host's refusal as a HostFilesError, its too_large said plainly from the host's own sizes; a refusal for too many
 *  saves at once (open_max) is said as that, never as a file size. */
function refusal(code: string, detail: unknown): HostFilesError {
  const d = detail && typeof detail === "object" ? (detail as Record<string, unknown>) : {};
  if (code === "too_large" && Number.isSafeInteger(d.open_max)) return new HostFilesError(code, detail, "Too many saves are in progress on this host; try again in a moment.");
  const limit = [d.write_max, d.stage_max].find((x) => Number.isSafeInteger(x)) as number | undefined;
  if (code === "too_large" && Number.isSafeInteger(d.size) && limit !== undefined) {
    const e = tooLarge(d.size as number, limit);
    return new HostFilesError(code, detail, e.message);
  }
  return new HostFilesError(code, detail);
}
const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

export interface HostFiles {
  /** One workspace verb (workspace.list, .stat, .read, .write, .mkdir, .rename, .remove) on the host's files: its
   *  result, or a HostFilesError. Calls are sent one at a time, in the order made. */
  call(verb: string, params: Record<string, unknown>): Promise<unknown>;
  /** Save a whole file: workspace.write with these bytes (base: the revision read, else the file must not exist),
   *  in staged parts when it is over HOST_WRITE_MAX. Its entry, or a HostFilesError; too_large carries a plain message
   *  (over HOST_STAGE_MAX, or a host without staged writes refusing a big file). */
  write(path: string, bytes: Uint8Array, base?: string): Promise<unknown>;
  close(): void;
}

/**
 * The host's files, a REMOTE view only (ruling Dec 2: a pod's files never land in the project): one host-scope `files`
 * stream (sagebrush-agent lib/fleet/host/files-provider.mjs), rooted at the host's kernel_workdir (the person's home).
 * Each call is one request message {id, verb, params} answered by one {id, ok, result | error, detail}; answers come in
 * order, one request at a time. An answer that isn't JSON, isn't for the request in flight, or has another shape ends
 * the stream ("error", detail "protocol") and every call waiting fails with code "protocol"; the stream's end fails
 * them "closed".
 */
export async function openHostFiles(h: HostChannel): Promise<HostFiles> {
  const ch = await openSession(h);
  let st;
  try { st = await ch.session.open("files", {}); } catch (e) { ch.close(); throw e; }
  const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true });
  const queue: { id: number; bytes: Uint8Array; resolve: (r: unknown) => void; reject: (e: HostFilesError) => void }[] = [];
  let seq = 0, inFlight: (typeof queue)[number] | null = null, ended: HostFilesError | null = null;
  // (the stream closed, then the session: a host that misbehaved keeps nothing open)
  const fault = (code: string) => {
    if (ended) return;
    ended = new HostFilesError(code);
    try { st.close(code === "protocol" ? "error" : "cancel", code === "protocol" ? "protocol" : undefined); } catch { /* (ended) */ }
    for (const q of [inFlight, ...queue.splice(0)]) q?.reject(ended);
    inFlight = null;
    ch.close();
  };
  const pump = () => {
    if (ended || inFlight || !queue.length) return;
    inFlight = queue.shift()!;
    Promise.resolve(st.send(inFlight.bytes)).catch(() => fault("closed"));
  };
  (async () => {
    try {
      for await (const m of st) {
        let a;
        try { a = JSON.parse(dec.decode(m)); } catch { return fault("protocol"); }
        const q = inFlight;
        // (an answer with no request in flight is the host's error, never matched by a missing id)
        if (!q) return fault("protocol");
        const shaped = a && typeof a === "object" && !Array.isArray(a) && a.id === q.id && typeof a.ok === "boolean" && (a.ok ? "result" in a : typeof a.error === "string");
        if (!shaped) return fault("protocol");
        inFlight = null;
        if (a.ok) q.resolve(a.result); else q.reject(refusal(a.error, a.detail));
        pump();
      }
    } catch { /* (the end, below) */ }
    fault("closed");
  })();
  const call = (verb: string, params: Record<string, unknown>): Promise<unknown> => {
    if (ended) return Promise.reject(ended);
    const id = ++seq;
    const bytes = enc.encode(JSON.stringify({ id, verb, params }));
    if (bytes.length > CAPS.files) return Promise.reject(tooLarge(bytes.length, CAPS.files));
    return new Promise((resolve, reject) => { queue.push({ id, bytes, resolve, reject }); pump(); });
  };
  // (a whole file's answer: an entry, never a stage's acknowledgement)
  const entryOrFault = (r: unknown) => {
    if (r && typeof r === "object" && typeof (r as { path?: unknown }).path === "string" && !("stage" in (r as object))) return r;
    throw new HostFilesError("protocol");
  };
  // (saves go one at a time on this connection: a staged one holds one of the host's few open stages for all its parts;
  //  the bytes are copied when write() is called, so a buffer changed or transferred afterwards saves what was given)
  let saving: Promise<unknown> = Promise.resolve();
  const write = (path: string, given: Uint8Array, base?: string) => {
    const bytes = given.slice();
    const run = saving.then(() => writeNow(path, bytes, base));
    saving = run.catch(() => {});
    return run;
  };
  const writeNow = async (path: string, bytes: Uint8Array, base?: string) => {
    const at = base === undefined ? {} : { base };
    if (bytes.length <= HOST_WRITE_MAX) {
      return entryOrFault(await call("workspace.write", { path, content: { base64: b64(bytes) }, ...at }));
    }
    if (bytes.length > HOST_STAGE_MAX) throw tooLarge(bytes.length, HOST_STAGE_MAX);
    const r = crypto.getRandomValues(new Uint8Array(16));
    const id = b64(r).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    let r0: unknown = null;
    for (let part = 0, off = 0; off < bytes.length; part++, off += HOST_WRITE_MAX) {
      const last = off + HOST_WRITE_MAX >= bytes.length;
      const params = { path, content: { base64: b64(bytes.subarray(off, off + HOST_WRITE_MAX)) }, stage: { id, part, ...(last ? { last } : {}) }, ...(part === 0 ? at : {}) };
      try { r0 = await call("workspace.write", params); } catch (e) {
        // (a host from before staged writes refuses the stage key: bad_form at part 0, which is "too large" for it;
        //  unless the path is what it refuses, asked of stat, and then the refusal is the path's)
        if (part === 0 && e instanceof HostFilesError && e.code === "bad_form") {
          const pathRefused = await call("workspace.stat", { path }).then(() => false, (s) => s instanceof HostFilesError && s.code === "bad_form");
          throw pathRefused ? e : tooLarge(bytes.length, HOST_WRITE_MAX);
        }
        throw e;
      }
    }
    return entryOrFault(r0);
  };
  return { call, write, close() { fault("closed"); ch.close(); } };
}
