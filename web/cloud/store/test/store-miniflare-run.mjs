// Runs sb-store's Worker entry (web/cloud/store/worker.ts, bundled) in workerd through Miniflare, with R2 simulated on disk,
// for web/cloud/store/test/test-store-sbcloud-e2e.mjs (SB_STORE_MINIFLARE=<a miniflare package directory>). Prints the same "listening on"
// line as web/cloud/store/serve.ts. Nothing is installed: the miniflare package is whatever directory is given.
//   node web/cloud/store/test/store-miniflare-run.mjs <miniflare dir> <worker.js> <port> <tls.crt> <tls.key> <r2 dir>
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
const [mfDir, script, port, crt, key, persist] = process.argv.slice(2);
const { Miniflare, convertV4MiniflareOptions } = await import(mfDir + "/dist/src/index.js");
const mf = new Miniflare(convertV4MiniflareOptions({
  host: "127.0.0.1", port: Number(port), https: true, httpsKey: readFileSync(key, "utf8"), httpsCert: readFileSync(crt, "utf8"),
  resourcePersistencePath: persist,
  workers: [{
    name: "store", modules: true, scriptPath: script, modulesRoot: dirname(script), compatibilityDate: "2026-10-01",
    r2Buckets: ["BUCKET"],
    durableObjects: { LEDGER: { className: "VolumeLedger", useSQLite: true } },
    bindings: { STORE_KEY: randomBytes(32).toString("base64url"), OPEN_CREATE: "1", BUCKET_JURISDICTIONS: { sb: "none" } },
  }],
}));
const url = await mf.ready;
console.log(`sb-store: listening on ${url.origin} (workerd, R2 simulated)`);
process.on("SIGTERM", async () => { await mf.dispose(); process.exit(0); });
