// sb-store as a Cloudflare Worker: the handler over R2. Bindings (web/cloud/store/wrangler.jsonc):
//   BUCKET        R2: serves the S3 bucket "sb" (and holds the store's own records under _sb/)
//   R2_<NAME>     R2, optional: serves the S3 bucket <name> (upper case, "-" and "." as "_"), e.g. R2_REGION_A for
//                 region-a
//   STORE_KEY     secret: base64url of 32 random bytes (`wrangler secret put STORE_KEY`)
//   ADMIN_KEY     secret, optional: enables SBAdmin requests; ADMIN_KEYS, more admin keys, each with its id
//   STORE_KEY_ID, STORE_KEY_PREV, STORE_KEY_PREV_ID   the store key's id, and the previous key during a rotation
//   LEDGER        Durable Object namespace: VolumeLedger (ledger-do.ts), one per (bucket, volume)
//   BASE_PATH, PUBLIC_URL, MAX_BODY_BYTES, QUOTA_BYTES, QUOTA_OBJECTS, RATE_RPS, RATE_BURST, CREATE_PER_MIN,
//   MINT_PER_MIN  vars, optional (see handler.ts)

import { handle, type Env } from "./handler.ts";
import { R2Backend, type R2Bucket } from "./backend-r2.ts";
import { configProblem } from "./worker-config.ts";
import type { Ledger, Limits } from "./ledger.ts";
import type { VolumeLedger } from "./ledger-do.ts";

export { VolumeLedger } from "./ledger-do.ts";

interface LedgerNamespace { idFromName(name: string): unknown; get(id: unknown): VolumeLedger }

type WorkerEnv = Omit<Env, "backend"> & { BUCKET: R2Bucket; LEDGER: LedgerNamespace } & Record<string, unknown>;

// (one Env per isolate: the handler keeps its rate limits and read counts not handed over yet per Env object)
let wired: { from: WorkerEnv; env: Env } | undefined;

function wire(w: WorkerEnv): Env {
  if (wired?.from === w) return wired.env;
  const bucket = (name: string) =>
    name === "sb" ? w.BUCKET : ((w[`R2_${name.toUpperCase().replace(/[-.]/g, "_")}`] as R2Bucket | undefined) ?? null);
  // (each volume's ledger: the Durable Object named "<bucket>/<volume>")
  const ledger = (b: string, v: string): Ledger => {
    // (a new stub per call: one that saw its object restart stays broken)
    const id = w.LEDGER.idFromName(`${b}/${v}`), stub = () => w.LEDGER.get(id);
    return {
      state: () => stub().state(),
      epoch: () => stub().epoch(),
      current: (epoch) => stub().current(epoch),
      reserve: (o: { key: string; bytes: number; epoch: number; limits: Limits; bindH?: string | null; pruning?: boolean; role?: string }) => stub().reserve({ ...o, bucket: b }),
      setBudget: (x) => stub().setBudget(x),
      adopt: (items) => stub().adopt(items, b),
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
  const env: Env = { ...(w as unknown as Env), backend: new R2Backend(bucket), ledger, pruneGraceMs: undefined };
  wired = { from: w, env };
  return env;
}

export default {
  fetch(req: Request, w: WorkerEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const problem = configProblem(w);
    if (problem) {
      console.error("sb-store: refusing to serve: " + problem);
      return new Response(JSON.stringify({ error: "Misconfigured", message: "the store is misconfigured" }), { status: 500, headers: { "content-type": "application/json" } });
    }
    // (Cloudflare sets CF-Connecting-IP itself: a client can't choose it here)
    return handle(req, wire(w), { waitUntil: (p) => ctx.waitUntil(p), clientIp: req.headers.get("cf-connecting-ip") ?? undefined });
  },
};
