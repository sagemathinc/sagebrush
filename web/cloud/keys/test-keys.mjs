// ci: web-sync.1 order=23
// Tests for the keys Worker (web/cloud/keys/), the signer origin (browser-first fleet security d3 §1;
// signer-session-gate-d1.md §1, §7 G2 and G5, §8 H1, §9 H3), in Miniflare: its own route, the headers on every answer,
// the host check, its forwarding of the shared table's routes (./allow.ts) to the site's SignerGate through its SITE
// service binding (here bound to a stand-in SignerGate that echoes what it was sent, so every header, the body and the
// URL that reach the site are seen), the signer page it serves (/fleet/, page.gen.ts, under its own CSP), and its config (its own origin, the SITE binding, no static assets, the domains its
// two modes name). The real SignerGate's rows are web/cloud/share/test-signer-sessions.mjs's and
// web/cloud/fleet/test-fleet-signer.mjs's.
//
//   node web/cloud/keys/test-keys.mjs     (after `cd web/site && npm ci`: Miniflare comes from web/site's install)
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { allowTable, SIGNER_COOKIE } from "../share/signer-harness.mjs";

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
const script = execFileSync(process.env.BUN ?? "bun", ["build", join(here, "src/dev.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
// (the stand-in SignerGate: a named WorkerEntrypoint, as the site's, answering with what it was sent: method, URL, every
// header, the body's length; and with the headers a site's answer might carry that the keys Worker must override or drop)
const SITE = `import { WorkerEntrypoint } from "cloudflare:workers";
export class SignerGate extends WorkerEntrypoint {
  async fetch(req) {
    const body = req.body ? new Uint8Array(await req.arrayBuffer()) : null;
    const h = new Headers({ "content-type": "application/json", "content-security-policy": "default-src *", "cross-origin-opener-policy": "unsafe-none",
      "cross-origin-resource-policy": "cross-origin", "x-frame-options": "ALLOWALL", "cache-control": "public, max-age=600", "access-control-allow-origin": "*",
      "Access-Control-Allow-Credentials": "true", "access-control-expose-headers": "set-cookie", "x-site-own": "kept", location: "https://keys-dev.sagebrush.space/after" });
    h.append("set-cookie", "a=1; Path=/; Secure; HttpOnly");
    h.append("set-cookie", "b=2; Path=/; Secure; HttpOnly");
    return new Response(JSON.stringify({ echo: true, method: req.method, url: req.url, headers: [...req.headers], body: body === null ? null : body.length,
      bodyHead: body === null ? null : new TextDecoder().decode(body.slice(0, 16)) }), { status: 299, headers: h });
  }
}
export default { fetch() { return new Response("the site's default", { status: 500 }); } };`;
const worker = (bindings = { KEYS_ORIGIN: ORIGIN }, site = true) => new Miniflare(convertV4MiniflareOptions({ workers: [
  { name: "keys", modules: true, script, compatibilityDate: "2026-10-01", bindings, ...(site ? { serviceBindings: { SITE: { name: "site", entrypoint: "SignerGate" } } } : {}) },
  ...(site ? [{ name: "site", modules: true, script: SITE, compatibilityDate: "2026-10-01" }] : []),
] }));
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
  ok(post.status === 405 && headersOk(post) && post.headers.get("allow") === "GET, HEAD", "K1: POST /healthz: 405, Allow: GET, HEAD");
  // K2: everything else is 404, with the same headers (no page, no script, no site route outside the table)
  for (const path of ["/?", "/?x=1", "/index.html", "/auth/dev", "/auth/logout-everywhere", "/api/share/me", "/api/sync/v1/chain", "/api/admin/x", "/api/fleet/v1/host/lease", "/healthz/", "/healthz?x=1", "/HEALTHZ", "/assets/app.js"]) {
    const r = await get(mf, `${ORIGIN}${path}`);
    ok(r.status === 404 && r.body === "" && headersOk(r), `K2: ${path}: 404, empty, with the headers`, { status: r.status });
  }
  // P1-P6: the signer page (the Dec 12 path, piece 7): /fleet/, its script and its stylesheet, exactly, under the page's
  // own CSP (its literal value here, as EXPECT's: a weakened directive fails), every other header as everywhere
  const PAGE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; " +
    "frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'";
  // (COOP unsafe-none on the page alone: the bind flow answers its opener; framing stays refused by CSP and XFO)
  const pageHeadersOk = (r) => r.headers.get("content-security-policy") === PAGE_CSP && r.headers.get("cross-origin-opener-policy") === "unsafe-none" &&
    Object.entries(EXPECT).every(([k, v]) => k === "content-security-policy" || k === "cross-origin-opener-policy" || r.headers.get(k) === v);
  const gen = readFileSync(join(here, "page.gen.ts"), "utf8");
  const genValue = (name) => JSON.parse(new RegExp(`^export const ${name} = (.*);$`, "m").exec(gen)?.[1] ?? "null");
  for (const [path, type, name] of [["/fleet/", "text/html; charset=utf-8", "PAGE_HTML"], ["/fleet/fleet.js", "text/javascript; charset=utf-8", "PAGE_JS"], ["/fleet/fleet.css", "text/css; charset=utf-8", "PAGE_CSS"]]) {
    const r = await get(mf, `${ORIGIN}${path}`);
    ok(r.status === 200 && r.headers.get("content-type") === type && pageHeadersOk(r) && r.body === genValue(name) && r.body.length > 0, `P1: GET ${path}: 200, ${type}, the built ${name}, under the page's CSP`, { status: r.status, type: r.headers.get("content-type"), csp: r.headers.get("content-security-policy") });
    const hd = await get(mf, `${ORIGIN}${path}`, { method: "HEAD" });
    ok(hd.status === 200 && hd.body === "" && pageHeadersOk(hd), `P1: HEAD ${path}: 200, no body`);
    for (const method of ["POST", "PUT", "DELETE"]) {
      const w = await get(mf, `${ORIGIN}${path}`, { method, ...(method === "POST" || method === "PUT" ? { body: "x" } : {}) });
      ok(w.status === 405 && w.body === "" && headersOk(w) && w.headers.get("allow") === "GET, HEAD", `P2: ${method} ${path}: 405, Allow: GET, HEAD, with the origin's own CSP`, { status: w.status, allow: w.headers.get("allow") });
    }
  }
  // P3: only those three paths, exactly: a near miss is the plain 404, with the origin's CSP (nothing served)
  for (const path of ["/fleet?", "/fleet?x=1", "/fleet/?x=1", "/fleet/?", "/fleet/fleet.js?", "/fleet/fleet.css?", "/fleet/fleet.js?v=2", "/fleet/index.html", "/FLEET/", "/fleet//", "/fleet/fleet.ts", "/fleet/build.ts", "/fleet/page.gen.ts", "/page/fleet.ts", "/fleet/fleet.js/"]) {
    const r = await get(mf, `${ORIGIN}${path}`);
    ok(r.status === 404 && r.body === "" && headersOk(r), `P3: ${path}: 404, nothing served`, { status: r.status });
  }
  // P7: / and /fleet, exactly, redirect to /fleet/ (a sign-in's return lands on one of them), with the origin's headers;
  // any other method is 405, and with a query (even a bare "?") they are the plain 404 above
  for (const path of ["/", "/fleet"]) {
    for (const method of ["GET", "HEAD"]) {
      const r = await get(mf, `${ORIGIN}${path}`, { method, redirect: "manual" });
      ok(r.status === 302 && r.headers.get("location") === "/fleet/" && r.body === "" && headersOk(r), `P7: ${method} ${path}: 302 to /fleet/`, { status: r.status, location: r.headers.get("location") });
    }
    const w = await get(mf, `${ORIGIN}${path}`, { method: "POST", body: "x" });
    ok(w.status === 405 && w.body === "" && headersOk(w) && w.headers.get("allow") === "GET, HEAD", `P7: POST ${path}: 405, Allow: GET, HEAD`, { status: w.status, allow: w.headers.get("allow") });
  }
  ok((await get(mf, "https://dev.sagebrush.space/fleet", { redirect: "manual" })).status === 421, "P7: /fleet under another host: 421, not redirected");
  // P4: the page from another origin's name is refused like everything else (the host check comes first)
  ok((await get(mf, "https://dev.sagebrush.space/fleet/")).status === 421, "P4: /fleet/ under another host: 421");
  // P5: the HTML loads only its own two files, by those paths: no inline script or style, no handler attribute, no other
  // origin (the CSP refuses them anyway; this keeps the page from depending on that)
  {
    const html = genValue("PAGE_HTML");
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    ok(scripts.length === 1 && /\bsrc="\/fleet\/fleet\.js"/.test(scripts[0][1]) && scripts[0][2].trim() === "" && /\btype="module"/.test(scripts[0][1]), "P5: one script, the page's own module, nothing inline");
    ok(!/<style\b|\sstyle=|\son[a-z]+=|javascript:|https?:\/\//i.test(html), "P5: no inline style, no handler attribute, no javascript: URL, no absolute URL");
    const links = [...html.matchAll(/<link\b[^>]*>/gi)];
    ok(links.length === 1 && /rel="stylesheet"/.test(links[0][0]) && /href="\/fleet\/fleet\.css"/.test(links[0][0]), "P5: exactly one stylesheet link, the page's own");
    // (the sign-in returns to a path this Worker serves: /fleet/, exactly)
    const signin = /<a id="signin-link" href="([^"]+)"/.exec(html)?.[1] ?? "";
    const ret = new URL(signin, ORIGIN).searchParams.get("return");
    ok(new URL(signin, ORIGIN).pathname === "/auth/login" && ret === "/fleet/" && (await get(mf, ORIGIN + ret)).status === 200, "P5: the sign-in link returns to /fleet/, which is served", signin);
    ok(!/keys(-dev)?\.sagebrush\.space/.test(html), "P5: the page names no host of its own (DEV and production serve the same page)");
    ok(!/\.innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(genValue("PAGE_JS")), "P5: the script writes no HTML string to the DOM and evaluates no code");
  }
  // P6: page.gen.ts is what web/cloud/keys/page/ makes, built by CI's pinned Bun (page/build.ts --check)
  {
    const bin = process.env.BUN ?? "bun";
    let out = "", code = 0;
    try { out = execFileSync(bin, [join(here, "page", "build.ts"), "--check"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); }
    catch (e) { code = e.status ?? 1; out = String(e.stdout ?? "") + String(e.stderr ?? "").split("\n").filter((l) => /error|Error|FAIL/.test(l)).slice(0, 3).join("\n"); }
    ok(code === 0 && /page\.gen\.ts is current/.test(out), "P6: page.gen.ts is current (bun web/cloud/keys/page/build.ts --check, with CI's Bun)", out.trim().slice(0, 300));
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
  // K5: the config: its own origin per mode, its domains, no assets, and no binding but its origin and SITE
  const cfg = readFileSync(join(here, "cloudflare.config.ts"), "utf8");
  ok(/name: dev \? "sagebrush-keys-dev" : "sagebrush-keys"/.test(cfg), "K5: the Worker names");
  ok(/domains: \[dev \? "keys-dev\.sagebrush\.space" : "keys\.sagebrush\.space"\]/.test(cfg), "K5: the domains are keys-dev and keys, nothing else");
  ok(/KEYS_ORIGIN: bindings\.text\(dev \? "https:\/\/keys-dev\.sagebrush\.space" : "https:\/\/keys\.sagebrush\.space"\)/.test(cfg), "K5: KEYS_ORIGIN per mode");
  ok(cfg.includes('\n        SITE: bindings.worker({ worker: dev ? "sagebrush-site-dev" : "sagebrush-site", exportName: "SignerGate" }),\n'), "K5: SITE is exactly the service binding to each mode's site Worker's SignerGate");
  ok(!/\bassets\s*:/.test(cfg) && JSON.stringify(cfg.match(/bindings\.[a-z0-9]+\(/gi)) === JSON.stringify(["bindings.text(", "bindings.worker("]), "K5: no static assets, and exactly two bindings (its origin, then SITE)");
  // (the binding as the config evaluates it, per mode: the deploy's reviewed form)
  {
    const fn = /worker: \(\{ mode \}\) => \{\n([\s\S]*?)\n  \},\n\}\);/.exec(cfg);
    const stub = { text: (v) => ({ type: "text", value: v }), worker: (o) => ({ type: "worker", ...o }) };
    const run = fn && new Function("bindings", "entrypoint", "devEntrypoint", "mode", fn[1]);
    const d = run?.(stub, "prod", "dev", "dev"), p = run?.(stub, "prod", "dev", "production");
    ok(JSON.stringify(d?.env) === JSON.stringify({ KEYS_ORIGIN: { type: "text", value: "https://keys-dev.sagebrush.space" }, SITE: { type: "worker", worker: "sagebrush-site-dev", exportName: "SignerGate" } }), "K5: DEV's env: its origin, and SITE = {type: worker, worker: sagebrush-site-dev, exportName: SignerGate}", d?.env);
    ok(JSON.stringify(p?.env) === JSON.stringify({ KEYS_ORIGIN: { type: "text", value: "https://keys.sagebrush.space" }, SITE: { type: "worker", worker: "sagebrush-site", exportName: "SignerGate" } }), "K5: production's env: its origin, and SITE = {type: worker, worker: sagebrush-site, exportName: SignerGate}", p?.env);
  }
  ok(/\n\s*workersDev: false,/.test(cfg) && /\n\s*previewUrls: false,/.test(cfg), "K5: no workers.dev name and no preview URLs");

  // ---- forwarding (G5, H1, H3): the stand-in SignerGate echoes what reached it; a 404 here is the keys Worker's own
  // (empty, with its headers), never the site's (the stand-in answers 299 with a JSON echo)
  const allow = await allowTable();
  const send = async (path, init = {}) => {
    const r = await dispatch(mf, ORIGIN + path, { redirect: "manual", ...init });
    const text = await r.text();
    let echo = null;
    try { echo = JSON.parse(text).echo ? JSON.parse(text) : null; } catch { /* (not the echo) */ }
    return { status: r.status, text, echo, headers: r.headers };
  };
  const unforwarded = (r) => r.status === 404 && r.text === "" && r.echo === null && headersOk(r);
  const valid = { "/auth/login": "?return=%2Ffleet&reauth=1", "/auth/callback": "?code=abc&state=def", "/api/fleet/v1/chain": "?after=12" };
  // F1 (H1): the table, iterated: each entry is forwarded, exactly; its near-misses are 404 and reach nothing
  ok(allow.SIGNER_ROUTES.length === 11, "F1: the shared table has G2's ten routes and the host grant's", allow.SIGNER_ROUTES.length);
  // (a "{host}" segment, sent as a real fleet id)
  const HOST = "rwpehpiivqhr3i2qqz45o4gqx4";
  for (const r0 of allow.SIGNER_ROUTES) {
    const route = { ...r0, path: r0.path.replace("{host}", HOST) };
    const q = route.method === "GET" ? (valid[route.path] ?? "") : "";
    const init = (method) => ({ method, ...(method === "POST" ? { body: "{}" } : {}) });
    const r = await send(route.path + q, init(route.method));
    ok(r.status === 299 && r.echo?.method === route.method && r.echo?.url === ORIGIN + route.path + q, `F1: ${route.method} ${route.path}${q}: forwarded, to KEYS_ORIGIN, path and query as sent`, r.echo ?? r.status);
    const other = route.method === "GET" ? "POST" : "GET";
    for (const method of ["PUT", "DELETE", "PATCH", ...(allow.SIGNER_ROUTES.some((x) => x.path === route.path && x.method === other) ? [] : [other])])
      ok(unforwarded(await send(route.path + q, init(method))), `F1: ${method} ${route.path}: 404, not forwarded`);
    ok(unforwarded(await send(route.path + "/" + q, init(route.method))), `F1: ${route.method} ${route.path}/ (trailing slash): 404, not forwarded`);
    ok(unforwarded(await send(route.path + (q ? q + "&zz=1" : "?zz=1"), init(route.method))), `F1: ${route.method} ${route.path} with an extra query key: 404, not forwarded`);
    ok(unforwarded(await send(route.path.replace("/v1/", "/v2/").replace("/auth/", "/Auth/") + q, init(route.method))), `F1: ${route.method} a near path of ${route.path}: 404`);
  }
  // F1b: the "{host}" segment forwards exactly a fleet id: anything else there is 404, not forwarded
  for (const seg of ["x", HOST.toUpperCase(), HOST + "a", HOST.slice(1), "..", "%2e%2e", `${HOST}/x`])
    ok(unforwarded(await send(`/api/fleet/v1/hosts/${seg}/grants`, { method: "POST", body: "{}" })), `F1b: POST /api/fleet/v1/hosts/${seg}/grants: 404, not forwarded`);
  // F2 (H3): the closed query schemas
  for (const q of ["?after=1234567890123456", "?after=", "?after=1&after=2", "?after=-1", "?before=1"]) ok(unforwarded(await send(`/api/fleet/v1/chain${q}`)), `F2: GET /chain${q}: 404, not forwarded`);
  ok((await send("/api/fleet/v1/chain?after=123456789012345")).status === 299, "F2: GET /chain?after= with 15 digits: forwarded");
  for (const [what, q] of [["a duplicate state", "?code=a&state=s&state=s"], ["a missing state", "?code=a"], ["an extra key", "?code=a&state=s&x=1"], ["an over-long code", `?code=${"c".repeat(513)}&state=s`], ["code and error together", "?code=a&error=access_denied&state=s"]])
    ok(unforwarded(await send(`/auth/callback${q}`)), `F2: callback with ${what}: 404, not forwarded`);
  ok((await send("/auth/callback?error=access_denied&state=s&error_description=x")).status === 299, "F2: callback's error form: forwarded");
  for (const q of ["?screen=sign-up", "?reauth=0", "?x=1", "?return=/a&return=/b", "?reauth=1&popup=short", `?reauth=1&popup=${"a".repeat(23)}`, `?reauth=1&popup=${"a".repeat(21)}%2F`]) ok(unforwarded(await send(`/auth/login${q}`)), `F2: login ${q}: 404, not forwarded`);
  ok((await send(`/auth/login?reauth=1&popup=${"a".repeat(22)}`)).status === 299, "F2: login with a dialog's id: forwarded");
  for (const path of ["/api/fleet/v1/session?x=1", "/api/fleet/v1/hosts?after=1", "/api/fleet/v1/fleet?"]) {
    const r = await send(path);
    ok(path.endsWith("?") ? r.status === 299 : unforwarded(r), `F2: GET ${path}: ${path.endsWith("?") ? "an empty query is no query" : "404"}`);
  }
  // F3 (G5): only the allowed headers reach the site, as sent: none added, none rewritten
  const sent = {
    cookie: `${SIGNER_COOKIE}=tok; other=1`, origin: ORIGIN, "content-type": "application/json", "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
    "x-fleet-expect-account": "acct", "x-fleet-expect-reauth-ms": "123", "cf-connecting-ip": "203.0.113.9",
    "x-sagebrush-account": "evil", "x-sagebrush-signer": "1", "x-forwarded-host": "dev.sagebrush.space", "x-forwarded-for": "198.51.100.1", authorization: "Bearer x", "x-test-signer": "1", referer: "https://dev.sagebrush.space/", "user-agent": "agent",
  };
  const f3 = await send("/api/fleet/v1/chain", { method: "POST", headers: sent, body: "0123456789" });
  const got = Object.fromEntries(f3.echo?.headers ?? []);
  const ALLOWED = ["cookie", "origin", "content-type", "content-length", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest", "x-fleet-expect-account", "x-fleet-expect-reauth-ms", "cf-connecting-ip"];
  ok(f3.status === 299 && Object.keys(got).every((k) => ALLOWED.includes(k)), "F3: the site sees no header outside G5's list", Object.keys(got));
  ok(!Object.keys(got).some((k) => k.startsWith("x-sagebrush-") || k.startsWith("x-forwarded-") || k === "authorization" || k === "x-test-signer" || k === "referer"), "F3: an injected x-sagebrush-* (or x-forwarded-*, authorization, a test seam) isn't forwarded", Object.keys(got));
  ok(ALLOWED.filter((k) => k !== "content-length").every((k) => got[k] === sent[k]) && got["content-length"] === "10", "F3: every allowed header reaches the site exactly as sent (cookie and origin never rewritten)", got);
  ok(f3.echo?.body === 10 && f3.echo?.bodyHead === "0123456789", "F3: the body, as sent");
  const plain = await send("/api/fleet/v1/chain", { method: "POST", body: "{}" });
  const bareGot = Object.fromEntries(plain.echo?.headers ?? []);
  ok(plain.status === 299 && !("origin" in bareGot) && !("cookie" in bareGot) && !("sec-fetch-site" in bareGot), "F3: a request without Origin or Cookie reaches the site without them: nothing is added", bareGot);
  const getEcho = await send("/api/fleet/v1/session", { headers: { cookie: "x=1" } });
  ok(getEcho.echo?.method === "GET" && getEcho.echo?.body === null, "F3: a GET carries no body");
  // F4 (G5): the answer: the keys Worker's HEADERS over the site's, every access-control-* dropped, the rest kept
  const ans = await dispatch(mf, `${ORIGIN}/api/fleet/v1/session`, { redirect: "manual" });
  await ans.text();
  ok(headersOk(ans), "F4: a forwarded answer carries every one of the signer origin's headers (CSP, COOP, CORP, ...), by value, over the site's");
  ok(ans.headers.get("content-security-policy") === CSP && ans.headers.get("cross-origin-opener-policy") === "same-origin" && ans.headers.get("cross-origin-resource-policy") === "same-origin", "F4: the keys CSP, COOP and CORP, not the site's");
  ok(![...ans.headers.keys()].some((k) => k.startsWith("access-control-")), "F4: no Access-Control-* header (no ACAO), whatever the site sent", [...ans.headers.keys()]);
  ok(JSON.stringify(ans.headers.getSetCookie()) === JSON.stringify(["a=1; Path=/; Secure; HttpOnly", "b=2; Path=/; Secure; HttpOnly"]) && ans.headers.get("location") === "https://keys-dev.sagebrush.space/after", "F4: set-cookie (both) and location are kept");
  ok(ans.status === 299 && ans.headers.get("content-type") === "application/json" && ans.headers.get("x-site-own") === "kept", "F4: the status, content-type and the site's other headers are the site's");
  // F5: the body bound (allow.ts SIGNER_BODY_MAX, the approve's APPROVE_BODY_MAX)
  const pairingSrc = readFileSync(join(here, "../fleet/pairing.ts"), "utf8");
  ok(allow.SIGNER_BODY_MAX === 2 * 65536 + 1024 && pairingSrc.includes("export const APPROVE_BODY_MAX = 2 * 65536 + 1024;") && pairingSrc.includes("export const PAIRING_BODY_MAX = 4096;"), "F5: the body bound is the largest forwarded route's: APPROVE_BODY_MAX, 132,096 bytes");
  const atMax = await send("/api/fleet/v1/pairings/approve", { method: "POST", body: "x".repeat(allow.SIGNER_BODY_MAX) });
  ok(atMax.status === 299 && atMax.echo?.body === allow.SIGNER_BODY_MAX, "F5: a body of exactly the bound is forwarded whole", atMax.status);
  const over = await send("/api/fleet/v1/pairings/approve", { method: "POST", body: "x".repeat(allow.SIGNER_BODY_MAX + 1) });
  ok(over.status === 413 && over.echo === null && over.text === "" && headersOk(over), "F5: one byte more is 413, before forwarding", over.status);
  const streamed = await send("/api/fleet/v1/chain", { method: "POST", duplex: "half", body: new ReadableStream({ start(c) { for (let i = 0; i < 40; i++) c.enqueue(new Uint8Array(4096)); c.close(); } }) });
  ok(streamed.status === 413 && streamed.echo === null, "F5: a streamed body (no length given) past the bound: 413, not forwarded", streamed.status);
  // F6: SITE unbound: the signer routes are 503, never anything else; /healthz is the keys Worker's own still
  const lone = worker({ KEYS_ORIGIN: ORIGIN }, false);
  try {
    const r = await get(lone, `${ORIGIN}/api/fleet/v1/session`);
    ok(r.status === 503 && r.body === "" && headersOk(r), "F6: without SITE, a signer route is 503", r.status);
    ok((await get(lone, `${ORIGIN}/healthz`)).status === 200 && (await get(lone, `${ORIGIN}/api/sync/v1/chain`)).status === 404, "F6: /healthz and the 404s stand");
  } finally { await lone.dispose(); }
  // F7: the host check comes first: a signer route under another host is 421, not forwarded
  ok((await get(mf, "https://dev.sagebrush.space/api/fleet/v1/session")).status === 421, "F7: a signer route for another host: 421");
  // F9 (T3, T4): handleKeys itself, in Node, with a recording stand-in for SITE: a POST whose stated length isn't its
  // body is 400 and never reaches the site; the site's redirect comes back as it is, never followed (the request it got
  // says redirect: manual)
  {
    const tmp = mkdtempSync(join(tmpdir(), "keys-unit-"));
    let K;
    try {
      writeFileSync(join(tmp, "keys.mjs"), execFileSync(process.env.BUN ?? "bun", ["build", join(here, "keys.ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" }));
      K = await import(pathToFileURL(join(tmp, "keys.mjs")).href);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
    const seen = [];
    const site = (answer) => ({ async fetch(r) { seen.push(r); return answer(r); } });
    const env = (answer) => ({ KEYS_ORIGIN: ORIGIN, SITE: site(answer) });
    const echo = () => new Response("{}", { status: 200 });
    for (const [what, cl, body] of [["a stated length shorter than the body", "5", "0123456789"], ["a stated length longer than the body", "20", "0123456789"]]) {
      seen.length = 0;
      let r;
      try { r = await K.handleKeys(new Request(`${ORIGIN}/api/fleet/v1/chain`, { method: "POST", headers: { "content-length": cl, origin: ORIGIN }, body, duplex: "half" }), env(echo)); } catch (e) { r = { status: `threw ${e.message}` }; }
      ok(r.status === 400 && seen.length === 0, `F9 (T3): ${what}: 400, the site never called`, { status: r.status, calls: seen.length });
    }
    seen.length = 0;
    const ok3 = await K.handleKeys(new Request(`${ORIGIN}/api/fleet/v1/chain`, { method: "POST", headers: { "content-length": "10" }, body: "0123456789", duplex: "half" }), env(echo));
    ok(ok3.status === 200 && seen.length === 1, "F9 (T3, control): the stated length its body's: forwarded");
    seen.length = 0;
    const r302 = await K.handleKeys(new Request(`${ORIGIN}/auth/login`), env(() => new Response(null, { status: 302, headers: { location: "https://api.workos.test/user_management/authorize?x=1" } })));
    ok(r302.status === 302 && r302.headers.get("location") === "https://api.workos.test/user_management/authorize?x=1" && headersOk(r302), "F9 (T4): the site's 302 comes back as a 302, its Location as the site gave it", r302.status);
    ok(seen.length === 1 && seen[0].redirect === "manual", "F9 (T4): and the request the site was sent says redirect: manual (never followed)", seen[0]?.redirect);
  }
  // F8: the keys Worker's bundle holds none of the site's signer code (no session, no WorkOS, no SignerGate)
  ok(!/workos|SignerGate|sessionResult|__Host-sb_session/i.test(script) && script.includes("/api/fleet/v1/pairings/approve"), "F8: the keys Worker's bundle has the table but no session, WorkOS or SignerGate code");
} finally {
  await mf.dispose();
}
console.log(`${count - failures}/${count} keys checks passed`);
process.exit(failures ? 1 : 0);
