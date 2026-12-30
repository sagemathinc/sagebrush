// One client's connection to this host, whichever way it came (the relay's pipe, or loopback): the Noise handshake as
// the responder (channel.mjs), then texts both ways. A connection is its device key (the client's Noise static key),
// never its path: loopback gets the same channel as the relay, and nothing is trusted because it's local.
import { makeNoise } from "../../../web/workspace/fleet/channel/noise-core.mjs";
import { nobleCrypto } from "../../../web/workspace/fleet/channel/crypto-noble.mjs";
import { respond } from "./channel.mjs";
import { theirLine } from "../memory/read.ts";
import { b64u } from "../relay/wire.ts";
import type { HostKeys } from "./keys.ts";

const noise = makeNoise(nobleCrypto);

export type Via = "relay" | "loopback" | "direct";
/** A byte socket under the channel. */
export type RawSock = { send(b: Uint8Array): void; close(code?: number, reason?: string): void };
/** A connection with its channel up. */
export type Conn = {
  /** the client's device key (its Noise static key), base64url */
  key: string;
  via: Via;
  send(text: string): void;
  close(code?: number, reason?: string): void;
  /** the largest text taken from the client from now on */
  setLimit(bytes: number): void;
};
export type ConnHandlers = { open(c: Conn): void; text(c: Conn, text: string): void; close(c: Conn): void };

/** The host's side of one raw socket: feed it each message and the close; it calls `h` once the channel is up. `only`: the one
 *  device key taken here. */
export function noiseServer(keys: HostKeys, via: Via, raw: RawSock, h: ConnHandlers, log: (s: string) => void, only?: string) {
  let conn: Conn | null = null, ch: ReturnType<typeof respond>["channel"] | null = null, dead = false;
  const kill = (code: number, reason: string) => { dead = true; try { raw.close(code, reason); } catch {} };
  return {
    message(m: string | Uint8Array) {
      if (dead) return;
      if (typeof m === "string") { kill(4400, "the channel is binary"); return; }
      try {
        if (!ch) {
          // (message 1: the device key comes out of it, encrypted to this host's key; message 2 goes back)
          const r = respond(noise, { s: keys.noise, hostId: keys.id }, m);
          if (only !== undefined && b64u(r.rs) !== only) throw new Error("another device than the one it's for");
          ch = r.channel;
          raw.send(r.message);
          const c = ch;
          conn = Object.freeze({
            key: b64u(r.rs), via,
            send: (text: string) => { if (!dead) for (const x of c.seal(text)) raw.send(x); },
            close: (code?: number, reason?: string) => kill(code && code >= 4000 && code < 5000 ? code : 1000, reason ?? ""),
            setLimit: (n: number) => c.setLimit(n),
          });
          h.open(conn);
          return;
        }
        const text = ch.open(m);
        if (text !== null && conn) h.text(conn, text);
      } catch (e) {
        // (anything that isn't this channel's next message: the connection goes, at once)
        log(`a ${via} connection refused: ${theirLine((e as Error)?.message) || "no reason"}`);
        kill(4400, "bad channel message");
      }
    },
    closed() { dead = true; if (conn) h.close(conn); },
  };
}
