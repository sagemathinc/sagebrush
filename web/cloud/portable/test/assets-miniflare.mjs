// The Miniflare side of test/assets-differential.ts: a Worker with static assets (html_handling "auto-trailing-slash",
// not_found_handling "404-page", the directory's own _headers), composed as the site is: the asset worker answers what
// it can, and the Worker, for everything else, ends with env.ASSETS.fetch.  Prints one observation per request.
//   node web/cloud/portable/test/assets-miniflare.mjs <assets dir> <requests.json>   (after `cd web/cloud/site; npm ci`)
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { dispatch } from "../../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const [dir, requestsFile] = process.argv.slice(2);
const requests = JSON.parse(readFileSync(requestsFile, "utf8"));
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    name: "site",
    modules: true,
    compatibilityDate: "2026-10-01",
    script: "export default { async fetch(request, env) { return env.ASSETS.fetch(request); } };",
    assets: { directory: dir, binding: "ASSETS", assetConfig: { html_handling: "auto-trailing-slash", not_found_handling: "404-page" } },
  }],
}));
const out = [];
for (const r of requests) {
  const res = await dispatch(mf, "https://site.example" + r.path, { method: r.method ?? "GET", redirect: "manual", headers: r.headers ?? {} });
  const body = Buffer.from(await res.arrayBuffer());
  out.push({ status: res.status, headers: [...res.headers].filter(([k]) => !["date", "cf-cache-status", "content-length", "mf-content-encoding", "transfer-encoding"].includes(k)), sha256: createHash("sha256").update(body).digest("hex") });
}
await mf.dispose();
console.log(JSON.stringify(out));
