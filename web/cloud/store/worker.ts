// sb-store as a Cloudflare Worker: the handler over R2. Bindings (store/wrangler.toml):
//   BUCKET        R2: serves the S3 bucket "sb" (and holds the store's own records under _sb/)
//   R2_<NAME>     R2, optional: serves the S3 bucket <name> (upper case, "-" and "." as "_"), e.g. CoCalc's
//                 R2_CC_VMHOME_WNAM for cc-vmhome-wnam
//   STORE_KEY     secret: base64url of 32 random bytes (`wrangler secret put STORE_KEY`)
//   ADMIN_KEY     secret, optional: enables SBAdmin minting
//   BASE_PATH, PUBLIC_URL, MAX_BODY_BYTES, QUOTA_BYTES, QUOTA_OBJECTS, RATE_RPS, RATE_BURST, CREATE_PER_MIN,
//   MINT_PER_MIN  vars, optional (see handler.ts)

import { handle, type Env } from "./handler.ts";
import { R2Backend, type R2Bucket } from "./backend-r2.ts";

type WorkerEnv = Omit<Env, "backend"> & { BUCKET: R2Bucket } & Record<string, unknown>;

// (one Env per isolate: the handler keeps its rate limits and unflushed usage per Env object)
let wired: { from: WorkerEnv; env: Env } | undefined;

function wire(w: WorkerEnv): Env {
  if (wired?.from === w) return wired.env;
  const bucket = (name: string) =>
    name === "sb" ? w.BUCKET : ((w[`R2_${name.toUpperCase().replace(/[-.]/g, "_")}`] as R2Bucket | undefined) ?? null);
  const env: Env = { ...(w as unknown as Env), backend: new R2Backend(bucket) };
  wired = { from: w, env };
  return env;
}

export default {
  fetch(req: Request, w: WorkerEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    // (Cloudflare sets CF-Connecting-IP itself: a client can't choose it here)
    return handle(req, wire(w), { waitUntil: (p) => ctx.waitUntil(p), clientIp: req.headers.get("cf-connecting-ip") ?? undefined });
  },
};
