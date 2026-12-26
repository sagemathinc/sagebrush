// How much of what a relay sent an end has read, for an end that takes part ("reads":1 in its connect or accept).
// A socket's own count of what waits says only what this machine's buffers hold, and a Cloudflare Worker's socket has
// none. So the relay puts a mark into the stream, a text frame the end sends straight back: what was sent before the mark
// has then been read. A pipe's own messages are binary Noise frames, and the relay passes no text frame from the other side
// on to an end that takes part: so a text frame such an end gets is always the relay's.
//   relay to an end that reads:  {"t":"mark","v":"<random>"}, and the end's answer: the same text. One at a time.
//   relay to a sender, when both ends take part:  {"t":"read","n":N,"max":M}: of what it sent since the pipe opened
//   (after its connect or accept), N bytes are read, and it sends nothing more while M or more are on the way (so the last
//   frame may go past M). The newest one holds. The first says N 0, when the pipe opens: without it a sender doesn't pace itself.
// No Node or Bun module: the hosted relay (web/cloud/hostrelay, a Worker) uses this file as the self-hosted one does.
import type { DEFAULTS } from "../defaults.ts";
import { b64u } from "./wire.ts";

/** One direction of a pipe: the bytes proven read, and the mark on its way (`to`: the bytes sent before it) */
export type Flow = { read: number; mark?: { v: string; to: number; at: number } };
type Limits = { [K in "markBytes" | "stalledBytes" | "stalledMs" | "slowestBytesPerS"]: (typeof DEFAULTS.relay)[K] | number };

const markText = (v: string) => JSON.stringify({ t: "mark", v });
export const readText = (n: number, max: number) => JSON.stringify({ t: "read", n, max });

/** After `sent` bytes in all: the mark to send now, or null (one is on its way, or too little is unproven for one). */
export function ask(f: Flow, sent: number, L: Limits, now = Date.now()): { flow: Flow; text: string } | null {
  if (f.mark || sent - f.read < L.markBytes) return null;
  const v = b64u(crypto.getRandomValues(new Uint8Array(12)));
  return { flow: { read: f.read, mark: { v, to: sent, at: now } }, text: markText(v) };
}

/** What an end that reads said: the flow after it, when it's the answer to the mark on its way; else null. */
export const answered = (f: Flow, m: unknown): Flow | null => (f.mark && m === markText(f.mark.v) ? { read: f.mark.to } : null);

/** When the end is given up if its answer hasn't come, or null: no more than stalledBytes is unproven, so little that it may
 *  stay (a laptop that sleeps), as on a socket that says what waits. It has stalledMs, and the time
 *  what's before the mark takes on the slowest line there is room for. */
export const dueAt = (f: Flow, sent: number, L: Limits): number | null =>
  f.mark && sent - f.read > L.stalledBytes ? f.mark.at + L.stalledMs + ((f.mark.to - f.read) * 1000) / L.slowestBytesPerS : null;
