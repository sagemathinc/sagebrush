// Where a bucket's data must stay. The Worker names every bucket it serves in one table (BUCKET_JURISDICTIONS), each with
// its jurisdiction or "none"; a bucket that isn't in the table isn't served. A volume's ledger lives in its bucket's
// jurisdiction, and the same name in another jurisdiction is another, empty ledger: so a volume's jurisdiction is
// recorded when the volume is first known to the store, and a table that later says otherwise is refused, never followed.

import { DEFAULT_BUCKET } from "./auth.ts";
import type { Backend } from "./backend.ts";

export const JURISDICTIONS = ["eu", "us", "fedramp", "none"] as const;
/** A Durable Object jurisdiction, or "none": no restriction, said on purpose. */
export type Jurisdiction = (typeof JURISDICTIONS)[number];

export const BUCKET_RE = /^[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]$/;
/** The R2 binding that serves the S3 bucket `name`. */
export const bindingOf = (name: string) => (name === DEFAULT_BUCKET ? "BUCKET" : `R2_${name.toUpperCase().replace(/[-.]/g, "_")}`);

/** The table (a JSON object, or its text), or why it can't be used. The reason names no bucket. */
export function readTable(v: unknown): Map<string, Jurisdiction> | string {
  if (v === undefined || v === "") return "BUCKET_JURISDICTIONS is needed: each bucket's jurisdiction, or \"none\"";
  let o: unknown = v;
  if (typeof v === "string") { try { o = JSON.parse(v); } catch { return "BUCKET_JURISDICTIONS isn't JSON"; } }
  if (!o || typeof o !== "object" || Array.isArray(o)) return "BUCKET_JURISDICTIONS isn't an object";
  // (of a name given twice, JSON.parse keeps the last and says nothing)
  if (typeof v === "string" && (v.match(/"\s*:/g) ?? []).length !== Object.keys(o).length) return "BUCKET_JURISDICTIONS gives a name twice, or holds more than a table";
  const t = new Map<string, Jurisdiction>(), bindings = new Set<string>();
  for (const [name, j] of Object.entries(o)) {
    if (!BUCKET_RE.test(name)) return "BUCKET_JURISDICTIONS has a name that isn't a bucket's";
    if (!(JURISDICTIONS as readonly unknown[]).includes(j)) return `BUCKET_JURISDICTIONS: each value is one of ${JURISDICTIONS.join(", ")}`;
    // ("a-b" and "a.b" are one binding, so one R2 bucket: it can't be listed twice)
    if (bindings.has(bindingOf(name))) return "BUCKET_JURISDICTIONS lists one binding under two names";
    bindings.add(bindingOf(name));
    t.set(name, j as Jurisdiction);
  }
  return t;
}

/**
 * Where a volume was made: {volume, bucket, jurisdiction}, in the volume's own bucket. Written once, before anything uses
 * the volume's ledger, and never changed. (The bucket's name is part of the ledger's, and two names can share a binding.)
 */
const placeKey = (volume: string) => `_sb/places/${volume}.json`;

interface Places {
  backend: Backend;
  jurisdictionOf?: (bucket: string) => Jurisdiction | undefined;
  /** tell the volume's ledger that it's the volume's: kept, so that it is found from anywhere else (worker.ts) */
  claimLedger?: (bucket: string, volume: string, recorded?: boolean) => Promise<void>;
  /** the ledgers the volume has that a volume without a record can't have: where each is, in words for the admin (worker.ts) */
  strayLedger?: (bucket: string, volume: string) => Promise<string[]>;
}

/**
 * Record where a new volume is made, its ledger first: of two stores that make one volume in two places at once, each
 * then finds the other's claim. (Create-only: of two first requests in one bucket, one record stands.)
 */
export async function recordPlace(env: Places, bucket: string, volume: string): Promise<void> {
  if (!env.jurisdictionOf) return;
  await env.claimLedger?.(bucket, volume);
  await writePlace(env, bucket, volume);
  await env.claimLedger?.(bucket, volume, true);
}

async function writePlace(env: Places, bucket: string, volume: string) {
  const body = new TextEncoder().encode(JSON.stringify({ volume, bucket, jurisdiction: env.jurisdictionOf!(bucket) }));
  await env.backend.put(bucket, placeKey(volume), body, { size: body.length, ifNoneMatch: true, contentType: "application/json" });
}

/** The volume's record against its bucket now: null if they agree, "none" with no record, else why not. */
export async function placeProblem(backend: Backend, bucket: string, volume: string, now: Jurisdiction | undefined): Promise<string | null> {
  if (now === undefined) return "this store doesn't serve that bucket";
  const g = await backend.get(bucket, placeKey(volume));
  if (!g || !g.body) return "none";
  const text = await new Response(g.body as BodyInit).text();
  let rec: { volume?: unknown; bucket?: unknown; jurisdiction?: unknown } | null = null;
  try { rec = JSON.parse(text); } catch { /* below */ }
  if (!rec || typeof rec !== "object" || rec.volume !== volume || typeof rec.bucket !== "string" || typeof rec.jurisdiction !== "string") return "the volume's record is damaged";
  if (rec.bucket !== bucket) return "the volume was made under another name of its bucket";
  return rec.jurisdiction === now ? null : "the volume was made in another jurisdiction than its bucket's now";
}

/**
 * Whether a volume may be served from this bucket now: null, or why not. `first` (a mint, or the admin's requests) records
 * a volume the store hasn't met; otherwise an unrecorded volume is refused. Only a recorded match returns null, so a
 * caller may remember it: the record never changes. A store with no table (the Bun entry) has no jurisdictions.
 */
export async function checkPlace(env: Places, bucket: string, volume: string, first: boolean): Promise<string | null> {
  if (!env.jurisdictionOf) return null;
  const now = env.jurisdictionOf(bucket);
  // (whichever look finds the record, the ledger is told, once by each caller that remembers the answer: of a volume whose
  //  record was written by hand, perhaps during this call, it may never have heard, and its alarm waits until it has)
  const look = async () => {
    const p = await placeProblem(env.backend, bucket, volume, now);
    if (p === null) await env.claimLedger?.(bucket, volume, true);
    return p;
  };
  let why = await look();
  if (why !== "none") return why;
  if (!first) return "the volume has no recorded jurisdiction: mint a token for it first";
  // (another ledger, or a used one with no record: the bucket's name was bound to another R2 bucket, its jurisdiction
  //  changed, or both. A new ledger would forget its epoch, so its revoked tokens would work again. Looked for before the
  //  claim, so that a request refused here leaves none behind; and after it, for one made meanwhile)
  for (const claimed of [false, true]) {
    if (claimed) await env.claimLedger?.(bucket, volume);
    const stray = (await env.strayLedger?.(bucket, volume)) ?? [];
    if (!stray.length) continue;
    // (unless another first request has recorded the volume meanwhile, and used its ledger)
    why = await look();
    return why === "none" ? `the volume has a ledger already (${stray.join("; ")}), but its bucket holds no record of it` : why;
  }
  await writePlace(env, bucket, volume);
  why = await look();
  return why === "none" ? "the volume's record can't be read back" : why;
}
