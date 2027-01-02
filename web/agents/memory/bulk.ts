// Many notes at once, for the person: a file of theirs uploaded (memory.import), and those that wait for them confirmed
// (memory.confirm), however many there are: asked in parts the channel takes and a host does without holding anything up.
// Only what the person presses in the page calls these; that a file's marks are their word is a choice of theirs, off
// until they make it.
import { fingerprintOf, markedIn, wordsOf } from "../../../host/src/memory/read";
import { sha256Hex } from "../../sha256";
import type { Asks } from "../window/computers";
import type { Ends } from "./data";

/** notes in one call, and their characters (the verbs take 200; the channel, 16 MiB) */
export const PART = 200, PART_CHARS = 1_000_000, NOTE_CHARS = 200_000;
const isMarked = (x: Record<string, unknown>) => markedIn(x, (n) => sha256Hex(new TextEncoder().encode(fingerprintOf(n))));
/** How many notes of a file are marked in it as confirmed (a brief: approved), for the words beside the choice. */
export const marked = (notes: unknown[]) => notes.filter((x) => !!x && typeof x === "object" && !Array.isArray(x) && isMarked(x as Record<string, unknown>)).length;
function* parts<T>(l: T[]): Generator<{ from: number; part: T[] }> {
  for (let i = 0; i < l.length; ) {
    const from = i, part: T[] = [];
    for (let n = 0; i < l.length && part.length < PART; i++) { const k = JSON.stringify(l[i] ?? null).length; if (part.length && n + k > PART_CHARS) break; n += k; part.push(l[i]); }
    yield { from, part };
  }
}
const FIELDS = ["kind", "scope", "description", "body", "triggers", "name", "private"];
export type Imported = { made: number; same: number; confirmed: number; refused: { at: number; why: string }[]; /** those with a key the host knows, masked */ masked?: number; /** undoes it all */ entry?: string; /** it stopped before the end: why. The same file again goes on, as what's there is skipped */ stopped?: string };
/** Upload notes. confirmed: the person chose, by their own press, that the file's marks are their word here. */
export async function importAll(ask: Asks, notes: unknown[], o: { confirmed?: boolean; /** where they go, whatever the file says */ scope?: string; progress?: (done: number, of: number) => void } = {}): Promise<Imported> {
  const out: Imported = { made: 0, same: 0, confirmed: 0, refused: [] };
  // (only what the verb takes: a file has a note's other fields too, its id say)
  const l = notes.map((x) => {
    if (!x || typeof x !== "object" || Array.isArray(x)) return null;
    const i = x as Record<string, unknown>, n: Record<string, unknown> = Object.fromEntries(FIELDS.filter((k) => i[k] !== undefined).map((k) => [k, i[k]]));
    if (isMarked(i)) n.confirmed = true;
    if (o.scope !== undefined) n.scope = o.scope;
    // (never one that takes a call for itself: refused, as any too long is)
    return JSON.stringify(n).length > NOTE_CHARS ? null : n;
  });
  // (one there twice, with a mark on one of them: marked where it comes first, so it's the same in any order and in any part)
  if (o.confirmed === true) {
    const seen = new Map<string, Record<string, unknown>>();
    for (const n of l) {
      const w = n && wordsOf(n);
      if (!w || !w.ok) continue;
      const k = JSON.stringify([w.kind, w.name, w.description, w.body, [...w.triggers].sort(), n.scope ?? "host", n.private === true]), was = seen.get(k);
      if (!was) seen.set(k, n); else if (n.confirmed) was.confirmed = true;
    }
  }
  for (const { from, part } of parts(l)) {
    const r = await ask<{ made: string[]; same: number; confirmed?: number; refused: { at: number; why: string }[]; masked?: number; entry?: string }>("memory.import", { notes: part, ...(o.confirmed === true ? { confirmed: true } : {}), ...(out.entry ? { entry: out.entry } : {}) }, 120_000);
    if ("no" in r) { out.stopped = r.no; break; }
    out.made += r.ok.made.length; out.same += r.ok.same; out.confirmed += r.ok.confirmed ?? 0; out.entry ??= r.ok.entry;
    if (r.ok.masked) out.masked = (out.masked ?? 0) + r.ok.masked;
    for (const x of r.ok.refused) out.refused.push({ at: from + x.at, why: x.why });
    o.progress?.(from + part.length, l.length);
  }
  return out;
}
/** what a computer of before `ends` says to it */
export const NO_ENDS = /no field ends/, STAYS = "the program there is older and would keep the older note beside this one: update it first. Nothing was changed.";
/** versions: the notes as they are by it, where their computer says so (what takes it back names them) */
export type Confirmed = { confirmed: number; refused: number; versions: { id: string; version: number }[]; stopped?: string; /** no answer came: what it was asked for last may be done */ unsure?: true };
/** Confirm notes that wait (a brief: approve), each as the person was shown it. */
export async function confirmAll(ask: Asks, notes: ({ id: string; version: number; /** the older note stays there on an older computer (data.ts, further) */ further?: boolean } & Ends)[], progress?: (done: number, of: number) => void): Promise<Confirmed> {
  const out: Confirmed = { confirmed: 0, refused: 0, versions: [] };
  for (const { from, part } of parts(notes.map(({ id, version, ends }) => ({ id, version, ...(ends !== undefined ? { ends } : {}) })))) {
    const send = (l: object[]) => ask<{ confirmed: string[]; refused: unknown[]; versions?: Record<string, number> }>("memory.confirm", { notes: l }, 120_000);
    let r = await send(part);
    // (a computer that doesn't look at `ends` yet has done nothing: it's asked as before)
    if ("no" in r && NO_ENDS.test(r.no) && notes.slice(from, from + part.length).some((x) => x.further)) { out.stopped = STAYS; break; }
    if ("no" in r && NO_ENDS.test(r.no)) r = await send(part.map(({ ends: _, ...x }) => x));
    if ("no" in r) { out.stopped = r.no; if (r.unsure) out.unsure = true; break; }
    out.confirmed += r.ok.confirmed.length; out.refused += r.ok.refused.length;
    for (const [id, version] of Object.entries(r.ok.versions ?? {})) out.versions.push({ id, version });
    progress?.(from + part.length, notes.length);
  }
  return out;
}
/** What takes a confirm back, asked in parts as well. left: those it wasn't asked for, or said no to as a whole; of a part
 *  that got no answer nothing is known. */
export async function unconfirmAll(ask: Asks, notes: { id: string; version: number }[]): Promise<{ back: number; refused: number; left: { id: string; version: number }[]; unsure?: true }> {
  const out: Awaited<ReturnType<typeof unconfirmAll>> = { back: 0, refused: 0, left: [] };
  for (const { from, part } of parts(notes)) {
    const r = await ask<{ back: string[]; refused: unknown[] }>("memory.unconfirm", { notes: part }, 120_000);
    if ("no" in r) { out.left = notes.slice(r.unsure ? from + part.length : from); if (r.unsure) out.unsure = true; break; }
    out.back += r.ok.back.length; out.refused += r.ok.refused.length;
  }
  return out;
}
