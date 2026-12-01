// ci: web-sync.1 order=23
// Tests for the keys Worker (web/cloud/keys/), the signer origin (browser-first fleet security d3 §1), in Miniflare:
// its one route, the headers on every answer, the host check, and its config (its own origin, no static assets, no
// binding but its origin, the domains its two modes name).
//
//   node web/cloud/keys/test-keys.mjs     (after `cd web/site && npm ci`: Miniflare comes from web/site's install)
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const siteDir = [join(process.cwd(), "web/site"), join(here, "../../site")].find((d) => existsSync(join(d, "node_modules/miniflare")));
if (!siteDir) throw new Error("no web/site install with Miniflare (cd web/site && npm ci)");
const require = createRequire(join(siteDir, "package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

const ORIGIN = "https://keys-dev.sagebrush.space";
let failures = 0, count = 0;
function ok(cond, what, extra) {
  count++;
  if (!cond) (failures++, console.log("FAIL", what, extra === undefined ? "" : JSON.stringify(extra)));
}

const CSP = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const script = execFileSync("bun", ["build", join(here, "src/dev.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
const worker = (bindings = { KEYS_ORIGIN: ORIGIN }) => new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "keys", modules: true, script, compatibilityDate: "2026-10-01", bindings }] }));
const mf = worker();
const get = async (m, url, init = {}) => {
  const r = await dispatch(m, url, init);
  return { status: r.status, body: await r.text(), headers: r.headers };
};
// (every header, each against its literal value, not the module's own HEADERS: a header deleted there fails here)
const PERMISSIONS = "publickey-credentials-get=(self), publickey-credentials-create=(self), accelerometer=(), ambient-light-sensor=(), autoplay=(), bluetooth=(), browsing-topics=(), camera=(), clipboard-read=(), clipboard-write=(), display-capture=(), encrypted-media=(), fullscreen=(), gamepad=(), geolocation=(), gyroscope=(), hid=(), identity-credentials-get=(), idle-detection=(), local-fonts=(), magnetometer=(), microphone=(), midi=(), otp-credentials=(), payment=(), picture-in-picture=(), screen-wake-lock=(), serial=(), storage-access=(), usb=(), web-share=(), window-management=(), xr-spatial-tracking=()";
const EXPECT = {
  "content-security-policy": CSP, "x-frame-options": "DENY", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin", "cross-origin-resource-policy": "same-origin", "cross-origin-embedder-policy": "require-corp",
  "permissions-policy": PERMISSIONS, "strict-transport-security": "max-age=31536000", "cache-control": "no-store",
};
const headersOk = (r) => Object.entries(EXPECT).every(([k, v]) => r.headers.get(k) === v);

try {
  // K1: the one route
  const h = await get(mf, `${ORIGIN}/healthz`);
  ok(h.status === 200 && h.body === "sagebrush-keys ok\n" && headersOk(h), "K1: GET /healthz answers its line, with the signer origin's headers", { status: h.status, body: h.body });
  const head = await get(mf, `${ORIGIN}/healthz`, { method: "HEAD" });
  ok(head.status === 200 && head.body === "" && headersOk(head), "K1: HEAD /healthz: 200, no body");
  const post = await get(mf, `${ORIGIN}/healthz`, { method: "POST", body: "x" });
  ok(post.status === 405 && headersOk(post), "K1: POST /healthz: 405");
  // K2: everything else is 404, with the same headers (no page, no script, no site route)
  for (const path of ["/", "/index.html", "/auth/login", "/auth/callback", "/api/fleet/v1/chain", "/healthz/", "/healthz?x=1", "/HEALTHZ", "/assets/app.js"]) {
    const r = await get(mf, `${ORIGIN}${path}`);
    ok(r.status === 404 && r.body === "" && headersOk(r), `K2: ${path}: 404, empty, with the headers`, { status: r.status });
  }
  // K3: only its own origin: another host, a plain-http request or another port is refused
  for (const url of ["https://dev.sagebrush.space/healthz", "https://keys.sagebrush.space/healthz", "http://keys-dev.sagebrush.space/healthz", "https://keys-dev.sagebrush.space:8443/healthz"]) {
    const r = await get(mf, url);
    ok(r.status === 421 && r.body === "" && headersOk(r), `K3: ${url}: 421`, { status: r.status });
  }
  // K4: no origin configured is refused, never served under any name
  const bare = worker({});
  try {
    const r = await get(bare, `${ORIGIN}/healthz`);
    ok(r.status === 421, "K4: without KEYS_ORIGIN every request is 421", { status: r.status });
  } finally { await bare.dispose(); }
  // K5: the config: its own origin per mode, its domains, no assets and no binding but its origin
  const cfg = readFileSync(join(here, "cloudflare.config.ts"), "utf8");
  ok(/name: dev \? "sagebrush-keys-dev" : "sagebrush-keys"/.test(cfg), "K5: the Worker names");
  ok(/domains: \[dev \? "keys-dev\.sagebrush\.space" : "keys\.sagebrush\.space"\]/.test(cfg), "K5: the domains are keys-dev and keys, nothing else");
  ok(/KEYS_ORIGIN: bindings\.text\(dev \? "https:\/\/keys-dev\.sagebrush\.space" : "https:\/\/keys\.sagebrush\.space"\)/.test(cfg), "K5: KEYS_ORIGIN per mode");
  ok(!/\bassets\s*:/.test(cfg) && (cfg.match(/bindings\.[a-z0-9]+\(/gi) ?? []).length === 1, "K5: no static assets, and exactly one binding (its origin)");
  ok(/\n\s*workersDev: false,/.test(cfg) && /\n\s*previewUrls: false,/.test(cfg), "K5: no workers.dev name and no preview URLs");
} finally {
  await mf.dispose();
}
console.log(`${count - failures}/${count} keys checks passed`);
process.exit(failures ? 1 : 0);
