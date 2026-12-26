// The process that holds a host's direct connections (direct.ts starts it, `sagebrush-host direct-link`): WebRTC data
// channels, by werift. A process of its own, for it reads what anybody on the network sends to its ports: one that
// breaks ends direct connections, whose pages go back to the relay, and no agent. It's given no key and no secret, but it's
// a process of the person's like any other, not shut in. All that passes through is encrypted for the host itself
// (conn.ts), which decides who may do what.
// It runs only while there's a connection or an attempt, and ends with the host. The host tells it on its standard input,
// and it answers on its standard output, in frames (direct-pipe.ts), each about one connection:
//   offer {side, stun, nets?} → answer (its side) | ended   (nets: only over these networks)
//   data                    both ways (text: what a page sent that isn't the channel's)
//   close [code, reason]    (said to the page, as {close: [code, reason]}: a data channel closes without a word)
//                           → ended   (also as it breaks, or as the page closes it)
import type { RTCDataChannel, RTCPeerConnection } from "werift";
import { MAX_MESSAGE, onNet, sdpOf, sideOf, STUN, type Net, type Side } from "./direct-offer.ts";
import { Frames, frame, KIND, Out } from "./direct-pipe.ts";

/** Waiting to go to a page that doesn't take it: more than two of the largest texts, and it's closed. */
const WAITING_MAX = 40 << 20;
/** What a page may send of messages that aren't whole yet, past the window it was given (1 MB): a message has no end to
 *  itself, and one that is too long is never waited for. */
const PAST_WINDOW = 1 << 20;
/** How long finding out its addresses may take; how long a last word gets to arrive. */
const GATHER_MS = 1500, LAST_MS = 300;
/** Addresses a page's checks may come from, of one connection: its networks', and a new one each time a router renews its. */
const FROM_MAX = 64;
/** Checks remembered of one connection, the newest: hours of them. */
const CHECKS_MAX = 20_000;
/** Errors nobody caught, after which it starts afresh. */
const ERRORS_MAX = 50;

export async function runDirect() {
  // (its output is the host's: no library writes there)
  for (const k of ["log", "info", "debug", "warn", "error", "trace"] as const) console[k] = () => {};
  const { parseMessage, RTCPeerConnection, StunProtocol } = await import("werift");
  /** `mine`: what the page was told to show in its checks; `from`: where they came from; `seen`: each
   *  check's own number, and where it came from; `nets`: the only networks they may come from */
  type Held = { pc: RTCPeerConnection; nets?: Net[]; dc?: RTCDataChannel; mine?: { ufrag: string; pwd: Buffer }; from: Set<string>; seen: Map<string, string> };
  const all = new Map<number, Held>();
  // (the library answers a connection check, and checks back, whoever sent it: here only one made with the password of the
  //  answer that the page was given reaches it)
  type Takes = { datagramReceived(b: Buffer, from: readonly [string, number]): void };
  const checked = StunProtocol.prototype as unknown as Takes, take = checked.datagramReceived;
  if (typeof take !== "function") throw new Error("another library than the one this was written for");
  checked.datagramReceived = function (b, from) {
    // (a request, of whatever method: RFC 8489, 5)
    if (b.length >= 2 && (b[0] & 0xc1) === 0 && (b[1] & 0x10) === 0) {
      const name = parseMessage(b)?.getAttributeValue("USERNAME"), ufrag = typeof name === "string" ? name.split(":")[0] : "";
      const p = [...all.values()].find((x) => x.mine?.ufrag === ufrag), at = from.join(" ");
      if (!p || !parseMessage(b, p.mine!.pwd) || (!p.from.has(at) && p.from.size >= FROM_MAX) || (p.nets && !onNet(from[0], p.nets))) return;
      // (a check goes out again from where it was sent: the same one from elsewhere is a copy)
      const id = b.toString("latin1", 4, 20), was = p.seen.get(id);
      if (was !== undefined && was !== at) return;
      p.from.add(at);
      p.seen.delete(id); p.seen.set(id, at);
      if (p.seen.size > CHECKS_MAX) p.seen.delete(p.seen.keys().next().value!);
    }
    take.call(this, b, from);
  };
  const out = new Out(Bun.stdout.writer()), tell = (kind: number, n: number, body?: Uint8Array | string) => out.say(frame(kind, n, body));
  const end = (n: number) => {
    const p = all.get(n);
    if (!p) return;
    all.delete(n);
    tell(KIND.ended, n);
    void Promise.resolve().then(() => p.pc.close()).catch(() => {});
  };
  async function offer(n: number, side: Side, stun: boolean, nets?: Net[]) {
    // (without a server it would ask one of its own choosing, unless told not to)
    const pc = new RTCPeerConnection({ iceServers: stun ? [{ urls: STUN }] : [], iceUseDefaultStunServer: false, iceStunGatherTimeout: GATHER_MS, maxMessageSize: MAX_MESSAGE });
    const p: Held = { pc, nets, from: new Set(), seen: new Map() };
    all.set(n, p);
    pc.connectionStateChange.subscribe((s: string) => { if (s === "failed" || s === "closed") end(n); });
    pc.onDataChannel.subscribe((c) => {
      // (one channel is all there is)
      if (p.dc) { c.close(); return; }
      p.dc = c;
      c.onMessage.subscribe((m) => {
        if (all.get(n) !== p) return;
        // (as the other ways in: a message over the limit, or a host that can't take what comes, ends that connection)
        if (m.length > MAX_MESSAGE) void close(n, 4413, "a message that is too large");
        else if (out.waiting > WAITING_MAX) void close(n, 4413, "too much is waiting");
        else if (typeof m === "string") tell(KIND.text, n, m.replace(/[^\x20-\x7e]/g, "?").slice(0, 100)); else tell(KIND.data, n, m);
      });
      c.stateChanged.subscribe((s: string) => { if (s === "closed" || s === "closing") end(n); });
    });
    await pc.setRemoteDescription({ type: "offer", sdp: sdpOf("offer", side) });
    // (the library counts the room it has left with every piece that comes, below zero too; it may begin its count anew)
    type Count = { advertisedRwnd: number };
    const t = (pc as unknown as { sctpTransport?: { sctp: Count } }).sctpTransport;
    if (!t) throw new Error("no data channel is offered");
    const counted = (c: Count) => {
      let room = c.advertisedRwnd;
      return Object.defineProperty(c, "advertisedRwnd", { get: () => room, set: (v: number) => { room = v; if (v < -PAST_WINDOW) void close(n, 4413, "a message that is too large"); } });
    };
    let now = counted(t.sctp);
    Object.defineProperty(t, "sctp", { get: () => now, set: (c: Count) => { now = counted(c); } });
    const gathered = new Promise<void>((r) => { pc.iceGatheringStateChange.subscribe((s: string) => { if (s === "complete") r(); }); setTimeout(r, GATHER_MS + 500); });
    await pc.setLocalDescription(await pc.createAnswer());
    if (pc.iceGatheringState !== "complete") await gathered;
    if (all.get(n) !== p) return;
    const mine = sideOf(pc.localDescription!.sdp);
    if (nets) mine.candidates = mine.candidates.filter((c) => onNet(c.ip, nets));
    p.mine = { ufrag: mine.ufrag, pwd: Buffer.from(mine.pwd) };
    tell(KIND.answer, n, JSON.stringify(mine));
  }
  async function close(n: number, code: number, reason: string) {
    const p = all.get(n);
    if (!p) return;
    all.delete(n);
    try {
      p.dc?.send(JSON.stringify({ close: [code, reason] }));
      for (let i = 0; i < 20 && p.dc?.bufferedAmount; i++) await Bun.sleep(50);
      await Bun.sleep(p.dc ? LAST_MS : 0);
    } catch {}
    tell(KIND.ended, n);
    try { await p.pc.close(); } catch {}
  }
  const frames = new Frames([KIND.offer, KIND.close, KIND.data], ({ kind, n, body }) => {
    if (kind === KIND.data) {
      const c = all.get(n)?.dc;
      if (!c) return;
      if (c.bufferedAmount > WAITING_MAX) { void close(n, 4413, "too much is waiting"); return; }
      try { c.send(Buffer.from(body.buffer, body.byteOffset, body.byteLength)); } catch { end(n); }
      return;
    }
    const m = JSON.parse(new TextDecoder().decode(body));
    if (kind === KIND.offer) offer(n, m.side, m.stun, m.nets).catch(() => { if (!all.has(n)) tell(KIND.ended, n); end(n); });
    else void close(n, m[0], m[1]);
  });
  process.stdin.on("data", (b: Buffer) => { try { frames.take(b); } catch { process.exit(1); } });
  // (it goes with the host)
  process.stdin.on("end", () => process.exit(0));
  let errors = 0;
  const odd = () => { if (++errors > ERRORS_MAX) process.exit(1); };
  process.on("uncaughtException", odd);
  process.on("unhandledRejection", odd);
}
if (import.meta.main) await runDirect();
