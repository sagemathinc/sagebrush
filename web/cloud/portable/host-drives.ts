// A self-hosted site's own store for hosts' copies (web/cloud/hostdrive, host/docs/drive.md): the store's code
// (web/cloud/store) in this process, its objects and its ledger in data/host-drives (so a backup has them), its writes
// under the site's disk gate as the buckets' are.  A host reaches it at <site>/sb-store/s3/; its admin routes are this
// process's only, by the DRIVE_STORE binding.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { BadBody, type Backend } from "../store/backend.ts";
import { DiskBackend } from "../store/backend-disk.ts";
import { flushUsage, handle, type Env } from "../store/handler.ts";
import { FileLedgers } from "../store/ledger-disk.ts";
import { COPY_MS, usageKey } from "../store/usage.ts";
import { gate, openDatabase, syncNew } from "./disk-gate.ts";

export interface HostDrives {
  /** turned off: nobody may use it, and the store is there only so that what's to be removed is (a deleted account's) */
  off?: boolean;
  accounts: "*" | readonly string[];
  /** 32 random bytes each, base64url: what the store signs its credentials with, and this site's admin key there */
  store_key: string;
  admin_key: string;
  /** bytes each host's copy may take */
  bytes?: number;
  /** how many volumes one account may make, in so many seconds (tests; 5 a minute unless set) */
  makes?: [number, number];
  /** where the site has the store, if not at STORE_PATH */
  path?: string;
}
export const STORE_PATH = "/sb-store";

/** Every write to the disk is let through the gate first, and a disk error seen by it. */
function gated(b: Backend): Backend {
  const write = async <T>(f: () => Promise<T>): Promise<T> => {
    gate()?.enter("bucket");
    try { return await f(); } catch (e) { throw e instanceof BadBody ? e : gate()?.observe(e) ?? e; }
  };
  return {
    head: (...a) => b.head(...a), get: (...a) => b.get(...a), list: (...a) => b.list(...a),
    put: (...a) => write(() => b.put(...a)), delete: (...a) => write(() => b.delete(...a)),
  };
}

/** Whether a site has ever had hosts' copies. */
export const hadHostDrives = (dataDir: string) => existsSync(join(dataDir, "host-drives"));

export function startHostDrives(dataDir: string, origin: string, o: HostDrives) {
  const at = o.path ?? STORE_PATH;
  const dir = join(dataDir, "host-drives"), backend = gated(new DiskBackend(dir)), ledgers = new FileLedgers(dir, undefined, undefined, openDatabase, syncNew);
  const env: Env = {
    STORE_KEY: o.store_key, ADMIN_KEY: o.admin_key, backend, ledger: (b, v) => ledgers.for(b, v), BASE_PATH: at, PUBLIC_URL: origin + at,
    // (an object of a host's is at most some 17 MB: a pack of the format)
    MAX_BODY_BYTES: 64 * 2 ** 20,
    // (volumes are made by this site alone, for all its people from the one address)
    CREATE_PER_MIN: 600,
  };
  const copy = () => ledgers.copyUsageAll(async (b, v, name) => {
    const g = await backend.get(b, usageKey(b, v, name));
    return g?.body ? JSON.parse(await new Response(g.body as BodyInit).text()) : null;
  }, async (b, v, name, x) => {
    const body = new TextEncoder().encode(JSON.stringify(x));
    await backend.put(b, usageKey(b, v, name), body, { size: body.length, contentType: "application/json" });
  });
  // (as the store's own server does each minute, web/cloud/store/serve.ts: writes left open are settled)
  const timer = setInterval(() => {
    if (gate()?.poisoned) return;
    ledgers.reconcileAll(async (bucket, key) => {
      try { const h = await backend.head(bucket, key); return h ? { etag: h.etag, size: h.size } : null; } catch { return "error"; }
    }).then(copy).catch(() => {});
  }, COPY_MS);
  timer.unref();
  return {
    /** the DRIVE_STORE binding: this process's own requests, the admin's too */
    binding: { fetch: (req: Request) => handle(req, env) },
    /** a request that came to the site, or null when it isn't the store's: the S3 side only, which its credentials guard */
    async fetch(req: Request): Promise<Response | null> {
      if (o.off || !new URL(req.url).pathname.startsWith(at + "/")) return null;
      if (!new URL(req.url).pathname.startsWith(at + "/s3/")) return new Response("not found", { status: 404 });
      return handle(req, env, { clientIp: req.headers.get("cf-connecting-ip") ?? undefined });
    },
    async stop() { clearInterval(timer); await flushUsage(env).catch(() => {}); },
  };
}
