// This host as the caller of another of the person's (peers/peers.ts): a pipe through its own relay, asked for with its
// own token as a client's is (relay/relay.ts), with its key named beside the token: a relay that wants to know that it's
// this host says a nonce, and gets this host's signature (an older one lets the token in by itself, and nothing here waits
// to learn which it is). Then the Noise channel on it with both hosts' keys (channel.mjs; the other's is
// known, so nothing in the path can stand in for it), then hello as the kind "host" and JSON-RPC calls. The other host
// makes no calls over it: it answers, and tells (onNote). Any fault, or an answer that doesn't come, ends the connection.
import { makeNoise } from "../../../web/workspace/fleet/channel/noise-core.mjs";
import { nobleCrypto } from "../../../web/workspace/fleet/channel/crypto-noble.mjs";
import { type Beat, MARGIN_MS } from "../beat.ts";
import { ERR, PROTOCOL } from "../protocol.ts";
import { relayBase, relayUrl } from "../relay/address.ts";
import { b64u, reachText, relayOrigin, unb64u } from "../relay/wire.ts";
import { initiate } from "./channel.mjs";
import type { HostKeys } from "./keys.ts";
import { dial, tokenGoesSafely } from "./relaylink.ts";

const noise = makeNoise(nobleCrypto);
/** the largest message taken from another host: more than any answer it gives (records.ts CALL_BYTES) */
const LIMIT = 5 << 20;
/** a relay's nonce: base64url, so that what is signed has one reading */
const NONCE_RE = /^[A-Za-z0-9_-]{16,128}$/;

export type Closed = { code: number; reason: string };
export type Reply = { result?: any; error?: { code: number; message: string; data?: any }; closed?: Closed };
export type HostCall = { /** how many calls it says it takes in a minute */ calls?: number; /** within: ms from now until which it may be begun there (beat.ts); later, it's refused and not done */ call(method: string, params?: unknown, within?: number): Promise<Reply>; close(code?: number, reason?: string): void; closed: Promise<Closed> };
export type DialOptions = { relay: { url: string; token?: string }; keys: HostKeys; to: { id: string; key: string }; onNote: (method: string, params: any) => void; /** for the way in to open, hello in it */ openMs?: number; /** for an answer */ answerMs?: number };

/** Connected, or why not. refused: that host answered, and said no. */
export async function dialHost(o: DialOptions): Promise<HostCall | { failed: Closed; refused?: true }> {
  const rs = unb64u(o.to.key, 32);
  if (!rs) return { failed: { code: 4400, reason: "not a computer's key" } };
  // (as for the registration (relaylink.ts): the token never crosses a network unencrypted)
  if (o.relay.token && !tokenGoesSafely(o.relay.url)) return { failed: { code: 4400, reason: "the relay token isn't sent unencrypted" } };
  const hs = initiate(noise, { s: o.keys.noise, rs, hostId: o.to.id });
  const ws = dial(relayUrl(relayBase(o.relay.url), `/v1/connect?host=${o.to.id}`));
  ws.binaryType = "arraybuffer";
  let ch: ReturnType<typeof hs.finish> | null = null, signed = false, n = 0, ended: Closed | null = null;
  const waiting = new Map<number, (r: Reply) => void>();
  // (the other host's time, as it last gave it, and when that came: by both clocks, as either may stand still or be set)
  let beat: (Beat & { steady: number; wall: number }) | null = null;
  const learn = (b: Beat | undefined) => { if (typeof b?.e === "string" && Number.isSafeInteger(b.t)) beat = { e: b.e, t: b.t, steady: performance.now(), wall: Date.now() }; };
  const by = (within: number) => beat && { e: beat.e, t: Math.floor(beat.t + Math.max(0, Math.min(performance.now() - beat.steady, Date.now() - beat.wall)) + within - MARGIN_MS) };
  let up!: () => void, over!: (c: Closed) => void;
  const opened = new Promise<void>((r) => { up = r; }), closed = new Promise<Closed>((r) => { over = r; });
  const end = (code: number, reason: string) => {
    if (ended) return;
    ended = { code, reason };
    try { ws.close(code >= 4000 && code < 5000 ? code : 1000, reason); } catch {}
    for (const f of waiting.values()) f({ closed: ended });
    waiting.clear();
    over(ended); up();
  };
  const call = (method: string, params: unknown = {}, within?: number) => new Promise<Reply>((resolve) => {
    if (ended || !ch) { resolve({ closed: ended ?? { code: 4400, reason: "not open" } }); return; }
    const id = ++n, t = setTimeout(() => end(4408, "no answer"), o.answerMs ?? 60_000);
    waiting.set(id, (r) => { clearTimeout(t); if (method === "hello" || method === "ping") learn(r.result?.beat); else if (r.error?.code === ERR.LATE) learn(r.error.data?.beat); resolve(r); });
    try { for (const m of ch.seal(JSON.stringify({ jsonrpc: "2.0", id, method, params, ...(within === undefined ? {} : { by: by(within) }) }))) ws.send(m); } catch { end(4400, "it couldn't be sent"); }
  });
  const connect = o.relay.token ? { t: "connect", token: o.relay.token, key: b64u(o.keys.signPub) } : { t: "connect" };
  ws.onopen = () => { ws.send(JSON.stringify(connect)); ws.send(hs.message); };
  ws.onclose = (e) => end(e.code, e.reason);
  ws.onerror = () => {};
  ws.onmessage = (e) => {
    if (ended) return;
    try {
      // (the relay's own word, the only text there is, once and before the other host is heard: signed for the relay this host
      // dialed and the host it asked for, whatever the relay says of itself)
      if (typeof e.data === "string") {
        const m = JSON.parse(e.data);
        if (m?.t !== "challenge" || typeof m.nonce !== "string" || !NONCE_RE.test(m.nonce) || !("key" in connect) || signed || ch) throw new Error("not a challenge");
        signed = true;
        ws.send(JSON.stringify({ ...connect, sig: o.keys.sign(reachText(relayOrigin(o.relay.url), o.to.id, m.nonce)) }));
        return;
      }
      const b = new Uint8Array(e.data as ArrayBuffer);
      if (!ch) { ch = hs.finish(b); ch.setLimit(LIMIT); up(); return; }
      const text = ch.open(b);
      if (text === null) return;
      const m = JSON.parse(text), f = waiting.get(m?.id);
      if (f) { waiting.delete(m.id); f(m); } else if (typeof m?.method === "string" && m.id === undefined) o.onNote(m.method, m.params);
    } catch { end(4400, "a bad channel message"); }
  };
  const slow = setTimeout(() => end(4408, "it didn't answer in time"), o.openMs ?? 20_000);
  await opened;
  const h = await call("hello", { protocol: PROTOCOL, client: { kind: "host" } });
  clearTimeout(slow);
  if (ended) return { failed: ended };
  if (h.error || h.result?.host?.id !== o.to.id) { end(1000, "refused"); return { failed: { code: 4401, reason: h.error?.message ?? "another computer answered" }, refused: true }; }
  const calls = h.result.calls;
  return { ...(Number.isSafeInteger(calls) && calls > 0 ? { calls } : {}), call, close: (code = 1000, reason = "") => end(code, reason), closed };
}
