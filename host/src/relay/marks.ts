// How much of what a relay sent an end has read, for an end that takes part ("reads":1 in its connect or accept).
// A socket's own count of what waits says only what this machine's buffers hold, and a Cloudflare Worker's socket has
// none. So the relay puts a mark into the stream, a text frame the end sends straight back: what was sent before the mark
// has then been read. A pipe's own messages are binary Noise frames, and the relay passes no text frame from the other side
// on to an end that takes part: so a text frame such an end gets is always the relay's.
//   relay to an end that reads:  {"t":"mark","v":"<random>"}, and the end's answer: the same text. One at a time.
//   relay to a sender, when both ends take part:  {"t":"read","n":N,"max":M}: of what it sent since the pipe opened
//   (after its connect or accept), N bytes are read, and it sends nothing more while M or more are on the way (so the last
//   frame may go past M). The newest one holds. The first says N 0, when the pipe opens: without it a sender doesn't pace itself.
// All the pipes to one host share what a relay holds for it (`total`), so M is a share: half of the total is given out
// (windowOf), and the other half is room for the least window and one frame more each way of every pipe there may be. So
// senders that keep to their windows never reach the total, whose limit ends a pipe.
// No Node or Bun module: the hosted relay (web/cloud/hostrelay, a Worker) uses this file as the self-hosted one does.
import type { DEFAULTS } from "../defaults.ts";
import { b64u } from "./wire.ts";

/** One direction of a pipe: the bytes proven read, and the mark on its way (`to`: the bytes sent before it). `may`: how far
 *  its sender was told it may send, counted from the pipe's start; `was`: a word before that let it send further, and may
 *  not be overtaken yet */
export type Flow = { read: number; mark?: { v: string; to: number; at: number }; may?: number; was?: { to: number; at: number } };
type Limits = { [K in "markBytes" | "stalledBytes" | "stalledMs" | "slowestBytesPerS"]: (typeof DEFAULTS.relay)[K] | number };
type Windows = { [K in "windowBytes" | "leastWindowBytes"]: number };
/** an older word counts this long after a smaller one: what was sent under it is on its way */
const WORD_MS = 10_000;
/** less than this unproven isn't asked about, however long */
export const QUIET_BYTES = 16 << 10;

const markText = (v: string) => JSON.stringify({ t: "mark", v });
export const readText = (n: number, max: number) => JSON.stringify({ t: "read", n, max });

/** After `sent` bytes in all: the mark to send now, or null (one is on its way, or too little is unproven for one: less than
 *  markBytes, or than half a smaller window, so a sender that waits always has one on its way). `quiet`: a little will do. */
export function ask(f: Flow, sent: number, L: Limits, now = Date.now(), quiet = false): { flow: Flow; text: string } | null {
  if (f.mark || sent - f.read < (quiet ? QUIET_BYTES : Math.min(L.markBytes, ((f.may ?? Infinity) - f.read) / 2))) return null;
  const v = b64u(crypto.getRandomValues(new Uint8Array(12)));
  return { flow: { ...f, mark: { v, to: sent, at: now } }, text: markText(v) };
}

/** What an end that reads said: the flow after it, when it's the answer to the mark on its way; else null. */
export const answered = (f: Flow, m: unknown): Flow | null => (f.mark && m === markText(f.mark.v) ? { ...f, read: f.mark.to, mark: undefined } : null);

/** How far past what's read its sender may be, in all it was told: what this direction holds of the total, or soon can */
const reach = (f: Flow, now: number) => Math.max(f.may ?? 0, f.was && now - f.was.at < WORD_MS ? f.was.to : 0);
/** The flow once its sender is told it may have `max` on the way */
export function told(f: Flow, max: number, now = Date.now()): Flow {
  const may = f.read + max, before = reach(f, now);
  return { ...f, may, was: before > may ? { to: before, at: f.was?.to === before ? f.was.at : now } : undefined };
}
/** what each way gets when `pipes` pipes share the total alike */
export const share = (pipes: number, total: number, L: Windows) => Math.floor(Math.max(L.leastWindowBytes, Math.min(L.windowBytes, total / 4 / pipes)));
/** What a sender may have on the way, when `others` are the other directions of this host's pipes whose reader says what it
 *  has read, and `pipes` of them have two ends that do: its share, or what the others leave of it */
export function windowOf(others: { f: Flow; sent: number }[], pipes: number, total: number, L: Windows, now = Date.now()): number {
  const left = total / 2 - others.reduce((t, { f, sent }) => t + Math.max(sent, reach(f, now)) - f.read, 0);
  return Math.floor(Math.max(L.leastWindowBytes, Math.min(share(pipes, total, L), left)));
}

/** When the end is given up if its answer hasn't come, or null: no more than stalledBytes is unproven, so little that it may
 *  stay (a laptop that sleeps), as on a socket that says what waits, and its sender doesn't wait for it. It has stalledMs,
 *  and the time what's before the mark takes on the slowest line there is room for. */
export const dueAt = (f: Flow, sent: number, L: Limits): number | null =>
  f.mark && (sent - f.read > L.stalledBytes || sent >= (f.may ?? Infinity)) ? f.mark.at + L.stalledMs + ((f.mark.to - f.read) * 1000) / L.slowestBytesPerS : null;
