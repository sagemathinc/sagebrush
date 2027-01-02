// A direct connection to a host (host/src/link/direct.ts): a WebRTC data channel, offered to the host over the connection
// this page has with it through the relay. What goes through it is the Noise channel of any other way in
// (host-client.ts), so the host proves its pinned key and this browser its device key again, and WebRTC itself is trusted
// with nothing. For host-client.ts it's a socket like a WebSocket, with three differences:
//   - it's open already: begin() says so, once whoever uses it is listening;
//   - a data channel closes without a word, so the host sends a text with the code and the reason before;
//   - one that broke isn't noticed for many seconds, so `onquiet` is told when something was sent and nothing at all came
//     back for a while, or the browser says that it lost the other side.
import { isPrivate, MAX_MESSAGE, mayReach, mayUse, readSide, sdpOf, sideOf, STUN, type DirectMode, type Side } from "../../../host/src/link/direct-offer.ts";
import { hostKey, type DeviceKey } from "./device-key";
import { connectHost, hello, type ConnectOptions, type HostClient, type Reply } from "./host-client";
import { metAs, type HostRecord } from "./hosts";
import { linkEpoch, trackLink } from "./sign-out";

/** Finding out this device's addresses; the host's answer; then the channel, open. */
const GATHER_MS = 1500, ANSWER_MS = 8000, OPEN_MS = 8000;
/** Nothing heard for so long after something was sent: whoever holds the connection asks the host (host-live.ts). A lost
 *  packet is sent again well within that. */
const QUIET_MS = 1000;
/** Given to the browser at once (it refuses more than 16 MB waiting); the rest waits here. */
const AT_ONCE = 1 << 20;
/** How much slower than the relay it may be and still be taken, in ms: about what a measurement is off. */
const SLOWER_MS = 3;

export class DirectSocket {
  binaryType = "arraybuffer";
  /** a WebSocket's */
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onquiet: (() => void) | null = null;
  private queue: (string | Uint8Array<ArrayBuffer>)[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private over: { code: number; reason: string } | null = null;
  private told = false;
  constructor(private pc: RTCPeerConnection, private dc: RTCDataChannel) {
    dc.bufferedAmountLowThreshold = AT_ONCE >> 1;
    dc.onbufferedamountlow = () => this.drain();
    dc.onmessage = (e) => {
      clearTimeout(this.timer); this.timer = undefined;
      if (typeof e.data !== "string") { this.onmessage?.({ data: e.data }); return; }
      let c: unknown; try { c = (JSON.parse(e.data.slice(0, 1000)) as { close?: unknown }).close; } catch {}
      const [code, reason] = Array.isArray(c) ? c : [];
      this.end(Number.isInteger(code) && code >= 1000 && code < 5000 ? code : 1006, typeof reason === "string" ? reason : "");
    };
    dc.onclose = () => this.end(1006, "the direct connection broke");
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") this.end(1006, "the direct connection broke");
      else if (pc.connectionState === "disconnected") this.onquiet?.();
    };
  }
  begin() { if (this.over) this.tell(); else this.onopen?.(); }
  send(m: string | Uint8Array<ArrayBuffer>) {
    if (this.over) return;
    this.queue.push(m);
    this.drain();
    this.watch();
  }
  private drain() {
    try { while (this.queue.length && this.dc.bufferedAmount < AT_ONCE) this.dc.send(this.queue.shift() as Uint8Array<ArrayBuffer>); }
    catch { this.end(1006, "the direct connection broke"); }
  }
  /** Is anything heard after this was sent? (Asked again while it's still going out.) */
  private watch() {
    if (this.timer !== undefined) return;
    const left = this.waiting;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.over) return;
      if (this.waiting && this.waiting < left) this.watch(); else this.onquiet?.();
    }, QUIET_MS);
  }
  /** a WebSocket's: what waits here too */
  get bufferedAmount() { return this.waiting; }
  private get waiting() { return this.dc.bufferedAmount + this.queue.reduce((n, m) => n + m.length, 0); }
  close(code = 1000, reason = "") { this.end(code, reason); }
  private end(code: number, reason: string) {
    if (this.over) return;
    this.over = { code, reason };
    this.readyState = 3;
    clearTimeout(this.timer);
    this.queue = [];
    this.dc.onclose = this.dc.onmessage = null; this.pc.onconnectionstatechange = null;
    try { this.dc.close(); } catch {}
    try { this.pc.close(); } catch {}
    this.tell();
  }
  private tell() { if (this.over && this.onclose && !this.told) { this.told = true; this.onclose(this.over); } }
}

/** This browser asks the person before a page may connect to an address of their own network, by WebRTC too. (Chromium
 *  has that, not turned on as of 157; its Local Network Access asks for the other kinds since 142.) All that shows it is
 *  that the browser lists none of the addresses it was given. Nobody asked for a direct connection, so the question comes
 *  once in a page's life at most: from then on it's given such addresses only once the person has allowed it. */
let asks = false;
const localNetwork = async () => { try { return (await navigator.permissions.query({ name: "local-network" as PermissionName })).state; } catch { return undefined; } };
/** `given`: the private addresses of the host. (IPv4 ones only count: one of a kind this device has no network for isn't
 *  listed either.) */
async function heldBack(pc: RTCPeerConnection, given: string[]): Promise<boolean> {
  const four = given.filter((ip) => !ip.includes(":"));
  if (!four.length || (await localNetwork()) === undefined || pc.connectionState === "failed" || pc.connectionState === "closed") return false;
  const has: (string | undefined)[] = [];
  for (const s of (await pc.getStats()).values() as Iterable<{ type: string; address?: string }>) if (s.type === "remote-candidate") has.push(s.address);
  // (one listed without its address: this browser doesn't say)
  return !has.includes(undefined) && !four.some((ip) => has.includes(ip));
}

/** Offer the host a data channel, over `c`: its socket once it's open, or null. */
export async function offerDirect(c: Pick<HostClient, "call">, mode: DirectMode): Promise<DirectSocket | null> {
  if (typeof RTCPeerConnection !== "function") return null;
  const epoch = linkEpoch();
  const pc = new RTCPeerConnection({ iceServers: mode === "on" ? [{ urls: STUN }] : [] });
  // (signed out meanwhile: it's given up at once)
  const untrack = trackLink(() => pc.close());
  let socket: DirectSocket | null = null;
  try {
    const dc = pc.createDataChannel("sagebrush");
    dc.binaryType = "arraybuffer";
    const within = (ms: number, on: (done: (yes: boolean) => void) => void) => new Promise<boolean>((r) => { setTimeout(() => r(false), ms); on(r); });
    const open = new Promise<boolean>((r) => { dc.onopen = () => r(true); dc.onclose = () => r(false); });
    await pc.setLocalDescription(await pc.createOffer());
    if (pc.iceGatheringState !== "complete") await within(GATHER_MS, (done) => { pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === "complete") done(true); }; });
    // (a browser gives its own addresses as names only it can make sense of, and they stay here: the host sees where this
    //  browser's checks come from)
    const answer = await c.call("link.offer", sideOf(pc.localDescription!.sdp), ANSWER_MS);
    if (!answer.result || linkEpoch() !== epoch) return null;
    const said: Side = readSide(answer.result), all = !asks || (await localNetwork()) === "granted";
    // (where this browser sends its checks: by the rule the host has for the page's; "local": only over a network both
    //  are on, so to private addresses)
    const side = { ...said, candidates: said.candidates.filter((x) => mayUse(x.port) && mayReach(x.ip, null) && (mode === "on" || isPrivate(x.ip)) && (all || !isPrivate(x.ip))) };
    await pc.setRemoteDescription({ type: "answer", sdp: sdpOf("answer", side) });
    const opened = await within(OPEN_MS, (done) => void open.then(done));
    if (!asks) asks = await heldBack(pc, side.candidates.map((x) => x.ip).filter(isPrivate)).catch(() => false);
    if (!opened || linkEpoch() !== epoch || (pc.sctp && pc.sctp.maxMessageSize && pc.sctp.maxMessageSize < MAX_MESSAGE)) return null;
    return (socket = new DirectSocket(pc, dc));
  } catch { return null; }
  finally { untrack(); if (!socket) try { pc.close(); } catch {} }
}

/** A direct connection to `r`, offered over `over` and up to its hello: null when there's none, or it's no faster. */
export async function openDirect(r: HostRecord, over: HostClient, mode: DirectMode, o: Omit<ConnectOptions, "device"> & { device?: DeviceKey }): Promise<{ client: HostClient; hello: Reply } | null> {
  const epoch = linkEpoch(), socket = await offerDirect(over, mode);
  if (!socket) return null;
  let device: DeviceKey;
  try { device = o.device ?? (await hostKey(r.id, true)); } catch { socket.close(); return null; }
  const c = await connectHost({ host: r.id, key: r.key, way: { direct: socket } }, { ...o, device });
  if ("failed" in c) { socket.close(); return null; }
  const client = c.client, no = (why: string) => { client.close(1000, why); return null; };
  const said = await hello(client);
  if (!said.result || linkEpoch() !== epoch) return no("not used");
  // (a way round by a tunnel can be longer than the relay's)
  const ask = async (x: HostClient) => { for (let i = 0; i < 3; i++) await x.call("ping", {}, 3000); };
  await Promise.all([ask(client), ask(over)]);
  if (!client.trip || (over.trip && client.trip.ms > over.trip.ms + SLOWER_MS)) return no("no faster");
  // (closed while it was compared: nobody would be told of that any more)
  if (client.ended) return null;
  socket.onquiet = () => o.onSilent?.();
  metAs.set(client, { channel: device.publicRaw, said: false });
  return { client, hello: said };
}
