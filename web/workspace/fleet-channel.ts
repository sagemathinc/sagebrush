// The page's one way to an agent host's channel (test-fleet-core.mjs N-3: the only module naming fleet/channel or
// fleet/client). A kernel on the host, as a WebSocket-shaped text socket the notebook's tunnel runs over: the browser
// channel (fleet/client/web-channel.mjs, Noise IK over a WebSocket, a record signed by the device) opens a scope-host
// session, and one kernel stream on it is the socket. The core it signs with is fleetCore()'s, so this page's
// WebCrypto is the one backend; the Noise itself is @noble's (fleet/channel/crypto-noble.mjs), which is why this module
// is a chunk of its own, loaded by a dynamic import and never at a page's start.
import { fleetCore } from "./fleet/install";
import { openWebChannel, streamSocket } from "./fleet/client/web-channel.mjs";
import { CAPS } from "./fleet/channel/streams.mjs";

/** Signs for this browser's device: fleet-device.ts deviceSigner(fleet, "sb.browser-session.v1") (the non-extractable
 * WebCrypto key, signing session records only). */
export interface DeviceSigner {
  type: "sb.browser-session.v1";
  publicRaw: Uint8Array;
  sign(msg: Uint8Array): Promise<Uint8Array>;
}

/** One host, as the person's fleet names it. Every key is base64url; hostKey is the host certificate's enc_key. */
export interface HostChannel {
  url: string;
  aud: string;
  fleet: string;
  host: string;
  hostKey: string;
  host_gen: number;
  chain_seq?: number;
  device: { id: string; signer: DeviceSigner };
  /** When the signer is a bound key (the site page's own, fleet-site-key.ts): its binding as the page's verified chain
   *  holds it. The record is then signed as kind "bound", its window inside the binding's (web-channel.mjs). */
  binding?: { id: string; at_ms: number; not_after_ms: number };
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

/** A scope-host session on the host, its record signed by the device's signer (no key material passes through here). */
async function openSession(h: HostChannel) {
  const core = fleetCore();
  if (h.device.signer?.type !== "sb.browser-session.v1") throw Object.assign(new Error("the device's signer isn't a session-record signer"), { code: "bad_form" });
  const key = await core.asKey(h.device.signer.publicRaw, (m: Uint8Array) => h.device.signer.sign(m));
  return openWebChannel({
    url: h.url, aud: h.aud, fleet: h.fleet, host: h.host, hostKey: core.unb64(h.hostKey, 32), host_gen: h.host_gen,
    chain_seq: h.chain_seq ?? 0, device: { id: h.device.id, key }, ...(h.binding ? { binding: h.binding } : {}), scope: "host", suite: h.suite ?? "aesgcm",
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
  constructor(readonly code: string, readonly detail?: unknown) { super(code); }
}

export interface HostFiles {
  /** One workspace verb (workspace.list, .stat, .read, .write, .mkdir, .rename, .remove) on the host's files: its
   *  result, or a HostFilesError. Calls are sent one at a time, in the order made. */
  call(verb: string, params: Record<string, unknown>): Promise<unknown>;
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
        if (a.ok) q.resolve(a.result); else q.reject(new HostFilesError(a.error, a.detail));
        pump();
      }
    } catch { /* (the end, below) */ }
    fault("closed");
  })();
  return {
    call(verb, params) {
      if (ended) return Promise.reject(ended);
      const id = ++seq;
      const bytes = enc.encode(JSON.stringify({ id, verb, params }));
      if (bytes.length > CAPS.files) return Promise.reject(new HostFilesError("too_large"));
      return new Promise((resolve, reject) => { queue.push({ id, bytes, resolve, reject }); pump(); });
    },
    close() { fault("closed"); ch.close(); },
  };
}
