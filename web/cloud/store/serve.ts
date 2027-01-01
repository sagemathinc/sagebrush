// sb-store under Bun, with the disk backend: self-hosting and dev.
//
//   bun web/cloud/store/serve.ts --port 41981 --data <dir> --key-file <file> [--host 127.0.0.1] [--base-path /sb-store]
//       [--public-url URL] [--trust-forwarded] [--admin-key-file <file>] [--open-create] [--tls-cert <pem> --tls-key <pem>]
// --open-create lets anyone create a volume (a self-hosted store for one person, or a test); without it only the
// admin can.
//
// The store key (32 random bytes) is read from --key-file, made (0600) if it doesn't exist; it is never printed.
// SB_STORE_PRUNE_GRACE_HOURS sets prune's age guard (default 48). Limits come from the environment: SB_STORE_MAX_BODY_BYTES, SB_STORE_QUOTA_BYTES, SB_STORE_QUOTA_OBJECTS,
// SB_STORE_RATE_RPS, SB_STORE_RATE_BURST, SB_STORE_CREATE_PER_MIN, SB_STORE_MINT_PER_MIN (see handler.ts for defaults).

import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync, statSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";
import { flushUsage, handle, type Env } from "./handler.ts";
import { COPY_MS, usageKey } from "./usage.ts";
import { DiskBackend } from "./backend-disk.ts";
import { FileLedgers } from "./ledger-disk.ts";
import { b64uEncode } from "./backend.ts";

function args(argv: string[]) {
  const o: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`unexpected argument ${a}`);
    const n = argv[i + 1];
    if (n === undefined || n.startsWith("--")) o[a.slice(2)] = true;
    else { o[a.slice(2)] = n; i++; }
  }
  return o;
}

/** A 32-byte key file: read, or made 0600 if missing. */
function keyFile(path: string): Uint8Array {
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, randomBytes(32), { mode: 0o600, flag: "wx" });
  }
  if ((statSync(path).mode & 0o077) !== 0) chmodSync(path, 0o600);
  const k = readFileSync(path);
  if (k.length !== 32) throw new Error(`${path}: not a 32-byte key file`);
  return new Uint8Array(k);
}

const a = args(process.argv.slice(2));
const str = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : undefined);
if (a.help || !str("data") || !str("key-file")) {
  console.error("usage: bun web/cloud/store/serve.ts --port 41981 --data <dir> --key-file <file> [--host H] [--base-path /sb-store] [--public-url URL] [--trust-forwarded] [--admin-key-file F] [--tls-cert F --tls-key F]");
  process.exit(2);
}
const data = resolve(str("data")!);
mkdirSync(data, { recursive: true, mode: 0o700 });
const e = process.env;
const backend = new DiskBackend(data);
// (each volume's ledger, in <data>/ledger/; open reservations past their grace are settled every minute)
const ledgers = new FileLedgers(data);
setInterval(() => {
  ledgers.reconcileAll(async (bucket, key) => {
    try {
      const h = await backend.head(bucket, key);
      return h ? { etag: h.etag, size: h.size } : null;
    } catch {
      return "error";
    }
  }).catch(() => {});
  copyUsage().catch(() => {});
}, COPY_MS).unref();
// (the usage records that changed are copied into the volume's bucket, as the Worker does)
const copyUsage = () => ledgers.copyUsageAll(async (b, v, name) => {
  const g = await backend.get(b, usageKey(b, v, name));
  return g?.body ? JSON.parse(await new Response(g.body as BodyInit).text()) : null;
}, async (b, v, name, x) => {
  const body = new TextEncoder().encode(JSON.stringify(x));
  await backend.put(b, usageKey(b, v, name), body, { size: body.length, contentType: "application/json" });
});
const env: Env = {
  STORE_KEY: b64uEncode(keyFile(resolve(str("key-file")!))),
  ...(str("admin-key-file") ? { ADMIN_KEY: b64uEncode(keyFile(resolve(str("admin-key-file")!))) } : {}),
  ...(a["open-create"] === true ? { OPEN_CREATE: "1" } : {}),
  // (prune's age guard: 48 h unless this self-hosted store's operator sets another, e.g. 0 for a test)
  ...(e.SB_STORE_PRUNE_GRACE_HOURS !== undefined && /^\d+(\.\d+)?$/.test(e.SB_STORE_PRUNE_GRACE_HOURS) ? { pruneGraceMs: Number(e.SB_STORE_PRUNE_GRACE_HOURS) * 3600_000 } : {}),
  backend,
  ledger: (b, v) => ledgers.for(b, v),
  BASE_PATH: str("base-path"),
  PUBLIC_URL: str("public-url"),
  TRUST_FORWARDED: a["trust-forwarded"] ? "1" : undefined,
  // (as before; "0": each write says the SHA-256 of its body)
  UNSIGNED_BODIES: e.SB_STORE_UNSIGNED_BODIES ?? "1",
  MAX_BODY_BYTES: e.SB_STORE_MAX_BODY_BYTES,
  QUOTA_BYTES: e.SB_STORE_QUOTA_BYTES,
  QUOTA_OBJECTS: e.SB_STORE_QUOTA_OBJECTS,
  RATE_RPS: e.SB_STORE_RATE_RPS,
  RATE_BURST: e.SB_STORE_RATE_BURST,
  CREATE_PER_MIN: e.SB_STORE_CREATE_PER_MIN,
  MINT_PER_MIN: e.SB_STORE_MINT_PER_MIN,
};
const maxBody = Number(e.SB_STORE_MAX_BODY_BYTES || 512 * 2 ** 20);
const tls = str("tls-cert") && str("tls-key") ? { cert: Bun.file(str("tls-cert")!), key: Bun.file(str("tls-key")!) } : undefined;

const server = Bun.serve({
  port: Number(str("port") ?? 41981),
  hostname: str("host") ?? "127.0.0.1",
  maxRequestBodySize: maxBody + 2 ** 20,
  idleTimeout: 255,
  ...(tls ? { tls } : {}),
  fetch(req, srv) {
    return handle(req, env, { clientIp: srv.requestIP(req)?.address });
  },
});
console.log(`sb-store: listening on ${tls ? "https" : "http"}://${server.hostname}:${server.port}${env.BASE_PATH ?? ""} (data ${data})`);

// (reads still counted in memory reach the ledger on the way out)
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    setTimeout(() => process.exit(0), 3000).unref();
    server.stop(true);
    try { await flushUsage(env); await copyUsage(); } catch {}
    process.exit(0);
  });
}
