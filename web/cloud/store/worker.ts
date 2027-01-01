// sb-store as a Cloudflare Worker: the handler over R2. Bindings (web/cloud/store/wrangler.jsonc):
//   BUCKET        R2: serves the S3 bucket "sb" (and holds the store's own records under _sb/)
//   R2_<NAME>     R2, optional: serves the S3 bucket <name> (upper case, "-" and "." as "_"), e.g. R2_REGION_A for
//                 region-a
//   STORE_KEY     secret: base64url of 32 random bytes (`wrangler secret put STORE_KEY`)
//   ADMIN_KEY     secret, optional: enables SBAdmin requests; ADMIN_KEYS, more admin keys, each with its id
//   STORE_KEY_ID, STORE_KEY_PREV, STORE_KEY_PREV_ID   the store key's id, and the previous key during a rotation
//   LEDGER        Durable Object namespace: VolumeLedger (ledger-do.ts), one per (bucket, volume)
//   BUCKET_JURISDICTIONS   var: {"<bucket>": "eu" | "us" | "fedramp" | "none"} for every bucket served, "sb" included; a
//                 bucket that isn't listed isn't served (jurisdiction.ts)
//   UNSIGNED_BODIES   var: "1" lets a write come without the SHA-256 of its body
//   BASE_PATH, PUBLIC_URL, MAX_BODY_BYTES, QUOTA_BYTES, QUOTA_OBJECTS, RATE_RPS, RATE_BURST, CREATE_PER_MIN,
//   MINT_PER_MIN  vars, optional (see handler.ts)

import { handle, type Env } from "./handler.ts";
import { R2Backend, type R2Bucket } from "./backend-r2.ts";
import { JURISDICTIONS, bindingOf, readTable, type Jurisdiction } from "./jurisdiction.ts";
import { configProblem } from "./worker-config.ts";
import { everUsed, type Ledger, type Limits } from "./ledger.ts";
import type { VolumeLedger } from "./ledger-do.ts";

export { VolumeLedger } from "./ledger-do.ts";

interface LedgerNamespace { idFromName(name: string): unknown; get(id: unknown): VolumeLedger; jurisdiction(j: string): LedgerNamespace }

export type WorkerEnv = Omit<Env, "backend"> & { BUCKET: R2Bucket; LEDGER: LedgerNamespace } & Record<string, unknown>;

// (one Env per isolate: the handler keeps its rate limits and read counts not handed over yet per Env object)
let wired: { from: WorkerEnv; env: Env } | undefined;

function wire(w: WorkerEnv): Env {
  if (wired?.from === w) return wired.env;
  // (configProblem has checked the table; a bucket it doesn't list isn't served, bound or not)
  const table = readTable(w.BUCKET_JURISDICTIONS);
  if (typeof table === "string") throw new Error(table);
  const bucket = (name: string) => (table.has(name) ? ((w[bindingOf(name)] as R2Bucket | undefined) ?? null) : null);
  // (each volume's ledger: the Durable Object named "<bucket>/<volume>", in the bucket's jurisdiction)
  const space = (j: Jurisdiction) => (j === "none" ? w.LEDGER : w.LEDGER.jurisdiction(j));
  const object = (j: Jurisdiction, b: string, v: string) => { const ns = space(j); return ns.get(ns.idFromName(`${b}/${v}`)); };
  const claimLedger = async (b: string, v: string, recorded = false) => { const j = table.get(b); if (j) await object(j, b, v).claim(j, recorded, b, v); };
  // (looked for in every jurisdiction, by the object's id only: no name leaves the volume's own)
  const strayLedger = async (b: string, v: string) => {
    const now = table.get(b);
    const found = await Promise.all(JURISDICTIONS.map(async (j): Promise<string[]> => {
      let o: VolumeLedger;
      // (made without a call: a runtime that has no such jurisdiction has no objects there)
      try { o = object(j, b, v); } catch { return []; }
      const s = await o.state(), used = everUsed(s);
      // (here: its own claim, just made or left by a request that was cut off, isn't another's. One whose place was
      //  recorded is, and so is a used one, except an unrestricted one that was used before it was ever claimed: volumes
      //  had those before their places were recorded)
      const stray = j !== now ? used || s.claimed !== undefined : s.claimed === "recorded" || (used && !(j === "none" && s.claimed !== "new"));
      return stray ? [`jurisdiction ${j}, ${used ? "used" : s.claimed === "recorded" ? "recorded, never used" : "never used"}`] : [];
    }));
    return found.flat();
  };
  const ledger = (b: string, v: string): Ledger => {
    const j = table.get(b);
    if (j === undefined) throw new Error("a ledger was asked for in a bucket this store doesn't serve");
    const ns = space(j);
    // (a new stub per call: one that saw its object restart stays broken)
    const id = ns.idFromName(`${b}/${v}`), stub = () => ns.get(id);
    return {
      state: () => stub().state(),
      epoch: () => stub().epoch(),
      current: (epoch) => stub().current(epoch),
      reserve: (o: { key: string; bytes: number; epoch: number; limits: Limits; bindH?: string | null; pruning?: boolean; role?: string }) => stub().reserve({ ...o, bucket: b }),
      setBudget: (x) => stub().setBudget(x),
      adopt: (items) => stub().adopt(items, b),
      compare: (o) => stub().compare(o),
      commit: (o, key) => stub().commit(o, key),
      abandon: (id, refused) => stub().abandon(id, refused),
      deleting: (key, epoch, alone) => stub().deleting(key, epoch, alone, b),
      undelete: (key, id) => stub().undelete(key, id),
      deleted: (key, id, role) => stub().deleted(key, id, role),
      count: (days) => stub().count(days, b, v),
      usage: (day, old) => stub().usage(day, old),
      key: (key) => stub().key(key),
      fence: () => stub().fence(),
    };
  };
  // (prune's age guard is fixed on the Worker: whatever a binding says, the default)
  const env: Env = { ...(w as unknown as Env), backend: new R2Backend(bucket), ledger, jurisdictionOf: (b) => table.get(b), claimLedger, strayLedger, pruneGraceMs: undefined };
  wired = { from: w, env };
  return env;
}

/** Answer a request. `admin`: it came by a way of its own that nobody but the site has, said by the code of that entrypoint
 *  and by no setting or header (../folder-store/src/index.ts): then what the admin may do needs no signature. */
export async function serve(req: Request, w: WorkerEnv, ctx: { waitUntil(p: Promise<unknown>): void }, o: { admin?: boolean } = {}): Promise<Response> {
  const problem = configProblem(w);
  if (problem) {
    console.error("sb-store: refusing to serve: " + problem);
    return new Response(JSON.stringify({ error: "Misconfigured", message: "the store is misconfigured" }), { status: 500, headers: { "content-type": "application/json" } });
  }
  // (Cloudflare sets CF-Connecting-IP itself: a client can't choose it here)
  return handle(req, wire(w), { waitUntil: (p) => ctx.waitUntil(p), clientIp: req.headers.get("cf-connecting-ip") ?? undefined, ...(o.admin === true ? { admin: true } : {}) });
}

export default {
  fetch: (req: Request, w: WorkerEnv, ctx: { waitUntil(p: Promise<unknown>): void }) => serve(req, w, ctx),
};
