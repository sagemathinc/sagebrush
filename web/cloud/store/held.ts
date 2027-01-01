// A volume that is held: its folder isn't on its computer any more (or is about to be taken off it), so this copy may be the
// only one.  While it is held the store gives out no access that writes or deletes, for the admin's own cleaning up neither,
// and takes no delete and no new HEAD by access given before.  Reading goes on.
//
// What says so is an object in the volume's own bucket, `_sb/held/<volume>`, which no token's prefix can reach: it's written
// by /v1/held alone, for the admin.  So neither a site's database that was put back to a time before nor a ledger that
// began anew ends it.  No object: not held.  One that can't be read or understood: held.
//
//   hold   -> "begun"   with the HEAD it is about; then a new epoch, so that access given before is refused by the ledger
//   final  -> "final"   after a new epoch, once nothing that was on its way when it began is open, and the HEAD is still that one
//   take   -> "ended"   from "begun" or from "final", whichever the caller names (who may do which is the site's to say)
//   drop                the object goes, only when it is "ended": for a volume of which nothing is left
// Each may be sent again and answers the same.  `n` rises by one with each change, so whoever keeps a note of it elsewhere
// knows which of the two is older; an ended hold therefore stays written until the next one, or drop.
//
// The order that makes it sure: mint reads the volume's epoch first and looks for the object then; hold writes the object
// first and begins the epoch then.  Access whose mint didn't see the object is of the epoch before.

import { sha256hex } from "./auth.ts";
import type { Backend } from "./backend.ts";

export type HeldState = "begun" | "final" | "ended";
/** Whose it is, as the site says it, so that a row can be made again from it: no account id, no name and no path
 *  (`folder`: which of its computer's, a random id, "" for the one it saves all the time). */
export interface HeldOf { host: string; folder: string; account: string; created: number; signs: boolean }
export interface Held extends HeldOf {
  v: 1; volume: string;
  /** the hold's own id: a hold that ended is never begun again by a request that comes late */
  hold: string; state: HeldState;
  /** counts the changes */
  n: number;
  /** when it began, and when it came to be as it is now (ms) */
  at: number; since: number;
  /** the HEAD that is held: its ETag, its SHA-256 (hex), and its generation if it says one */
  head: string; sum: string; generation: number | null;
}

export const heldKey = (volume: string) => `_sb/held/${volume}`;
export const HOLD_RE = /^[0-9a-f]{32}$/;
const MAX = 4096, HEAD_MAX = 65536;

const int = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
export const isHeldOf = (x: any): x is HeldOf => !!x && typeof x.host === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(x.host) && typeof x.folder === "string" && /^([0-9a-f]{32})?$/.test(x.folder) && typeof x.account === "string" && /^[0-9a-f]{64}$/.test(x.account) && int(x.created) && typeof x.signs === "boolean";
const isHeld = (x: any, volume: string): x is Held => isHeldOf(x) && (x as Held).v === 1 && (x as Held).volume === volume && HOLD_RE.test((x as Held).hold) && ["begun", "final", "ended"].includes((x as Held).state)
  && int((x as Held).n) && int((x as Held).at) && int((x as Held).since) && typeof (x as Held).head === "string" && /^[0-9a-f]{64}$/.test((x as Held).sum) && ((x as Held).generation === null || int((x as Held).generation));

async function text(b: Backend, bucket: string, key: string, max: number): Promise<{ text: string; etag: string } | null> {
  const g = await b.get(bucket, key);
  if (!g) return null;
  if (g.size > max) { if (g.body instanceof ReadableStream) await g.body.cancel().catch(() => {}); return { text: "", etag: g.etag }; }
  return { text: g.body ? await new Response(g.body as BodyInit).text() : "", etag: g.etag };
}

/** What is written of a volume; "unclear" for something there that isn't what this writes.  Throws if it can't be looked at. */
export async function readHeld(b: Backend, bucket: string, volume: string): Promise<{ held: Held | "unclear"; etag: string } | null> {
  const t = await text(b, bucket, heldKey(volume), MAX);
  if (!t) return null;
  let x: unknown;
  try { x = JSON.parse(t.text); } catch { x = null; }
  return { held: isHeld(x, volume) ? x : "unclear", etag: t.etag };
}

/** Whether nothing of the volume may be written or deleted now.  Throws if it can't be looked at: then nothing may be, either. */
export async function isHeldNow(b: Backend, bucket: string, volume: string): Promise<boolean> {
  const r = await readHeld(b, bucket, volume);
  return r !== null && (r.held === "unclear" || r.held.state !== "ended");
}

export type HeldAsk =
  | { do: "look" }
  | { do: "hold"; hold: string; head: string; of: HeldOf }
  | { do: "final"; hold: string }
  | { do: "take"; hold: string; from: "begun" | "final" }
  | { do: "drop" };
export type HeldNo = "Held" | "Ended" | "NotHeld" | "State" | "Head" | "Unsettled" | "Changed" | "Unclear";

/** The volumes something is written of, held or not any more, by the page. */
export async function heldList(b: Backend, bucket: string, cursor?: string): Promise<{ volumes: string[]; cursor?: string }> {
  const at = heldKey(""), p = await b.list(bucket, { prefix: at, max: 1000, ...(cursor ? { cursor } : {}) });
  return { volumes: p.objects.map((o) => o.key.slice(at.length)), ...(p.truncated && p.cursor ? { cursor: p.cursor } : {}) };
}

/** The ledger's part: a new epoch, and how many writes and deletes aren't settled yet. */
export interface HeldLedger { fence(): Promise<unknown>; unsettled(): Promise<number> }

export async function heldDo(b: Backend, led: HeldLedger, bucket: string, volume: string, a: HeldAsk, now: number): Promise<{ held: Held | null } | { no: HeldNo; held: Held | null }> {
  const was = await readHeld(b, bucket, volume), h = was === null || was.held === "unclear" ? null : was.held;
  if (was?.held === "unclear") return { no: "Unclear", held: null };
  if (a.do === "look") return { held: h };
  if (a.do === "drop") {
    if (h && h.state !== "ended") return { no: "Held", held: h };
    if (h) await b.delete(bucket, heldKey(volume));
    return { held: null };
  }
  const put = async (next: Held): Promise<Held | null> => {
    const raw = new TextEncoder().encode(JSON.stringify(next));
    const r = await b.put(bucket, heldKey(volume), raw, { size: raw.length, contentType: "application/json", ...(was ? { ifMatch: was.etag } : { ifNoneMatch: true }) });
    return r.ok ? next : null;
  };
  /** the volume's HEAD now, if it's the one meant */
  const headIs = async (etag: string): Promise<{ sum: string; generation: number | null } | null> => {
    const t = await text(b, bucket, `vols/${volume}/HEAD`, HEAD_MAX);
    if (!t || t.etag !== etag) return null;
    let g: unknown;
    try { g = JSON.parse(t.text)?.generation; } catch { /* (it says none) */ }
    return { sum: await sha256hex(t.text), generation: int(g) ? g : null };
  };

  if (a.do === "hold") {
    if (h && h.hold === a.hold) {
      if (h.state === "ended") return { no: "Ended", held: h };
      // (sent again: the one before may have been cut off between the object and the epoch)
      if (h.state === "begun") await led.fence();
      return { held: h };
    }
    if (h && h.state !== "ended") return { no: "Held", held: h };
    const head = await headIs(a.head);
    if (!head) return { no: "Head", held: h };
    const { host, folder, account, created, signs } = a.of;
    const next = await put({ v: 1, volume, host, folder, account, created, signs, hold: a.hold, state: "begun", n: (h?.n ?? 0) + 1, at: now, since: now, head: a.head, ...head });
    if (!next) return { no: "Changed", held: null };
    await led.fence();
    return { held: next };
  }

  if (!h) return { no: "NotHeld", held: null };
  if (h.hold !== a.hold) return { no: h.state === "ended" ? "NotHeld" : "Held", held: h };
  if (a.do === "final") {
    if (h.state === "final") return { held: h };
    if (h.state === "ended") return { no: "Ended", held: h };
    // (an epoch of its own: the hold may have been cut off before its. What was admitted before may still land; after that the HEAD
    // can't move any more)
    await led.fence();
    if ((await led.unsettled()) > 0) return { no: "Unsettled", held: h };
    if (!(await headIs(h.head))) return { no: "Head", held: h };
  } else {
    if (h.state === "ended") return { held: h };
    if (h.state !== a.from) return { no: "State", held: h };
  }
  const next = await put({ ...h, state: a.do === "final" ? "final" : "ended", n: h.n + 1, since: now });
  return next ? { held: next } : { no: "Changed", held: null };
}
