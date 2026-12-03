// The page's one way to an agent host's channel (test-fleet-core.mjs N-3: the only module naming fleet/channel or
// fleet/client). A kernel on the host, as a WebSocket-shaped text socket the notebook's tunnel runs over: the browser
// channel (fleet/client/web-channel.mjs, Noise IK over a WebSocket, a record signed by the device) opens a scope-host
// session, and one kernel stream on it is the socket. The core it signs with is fleetCore()'s, so this page's
// WebCrypto is the one backend; the Noise itself is @noble's (fleet/channel/crypto-noble.mjs), which is why this module
// is a chunk of its own, loaded by a dynamic import and never at a page's start.
import { fleetCore } from "./fleet/install";
import { openWebChannel, streamSocket } from "./fleet/client/web-channel.mjs";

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

/**
 * A kernel for `lang` on the host: { socket, close } once the host has answered and the kernel stream is open. Ending
 * the socket ends the stream; close() ends the whole session. Rejects as openWebChannel does (code "unreachable",
 * "refused", "timeout", "bad_form").
 */
export async function openHostKernel(h: HostChannel, lang: string): Promise<{ socket: KernelSocket; close: () => void }> {
  const core = fleetCore();
  const seed = core.unb64(h.device.seed, 32);
  let key;
  try { key = await core.keyFromSeed(seed); } finally { seed.fill(0); }
  const ch = await openWebChannel({
    url: h.url, aud: h.aud, fleet: h.fleet, host: h.host, hostKey: core.unb64(h.hostKey, 32), host_gen: h.host_gen,
    chain_seq: h.chain_seq ?? 0, device: { id: h.device.id, key }, scope: "host", suite: h.suite ?? "aesgcm",
  });
  let st;
  try { st = await ch.session.open("kernel", { lang }); } catch (e) { ch.close(); throw e; }
  return { socket: streamSocket(st), close: () => ch.close() };
}
