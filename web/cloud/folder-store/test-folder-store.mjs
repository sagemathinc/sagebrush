// ci: web-sync.1 order=24
// The folders' store (src/index.ts) in Miniflare, reached as the site reaches it, by its two bindings: `Site` is its admin
// without a signature; `Hosts` reaches the S3 side alone, however the path is written; its own fetch answers nothing.
//   node web/cloud/folder-store/test-folder-store.mjs
import { createHash, createHmac, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { siteBundle } from "../share/signer-harness.mjs";
import { signRequest } from "../store/test/store-sign.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url)), require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) failures++; console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail).slice(0, 900)); };
const watchdog = setTimeout(() => { console.log("FAIL the suite finished within 100 s"); process.exit(1); }, 100_000);
const key = () => randomBytes(32).toString("base64url"), STORE_KEY = key(), ADMIN = key(), BASE = "https://site.example/sb-store";
// (x-by names the way in; the rest goes on as it came, its path too)
const FRONT = `export default { fetch(r, env) { const h = new Headers(r.headers), by = h.get("x-by"), url = h.get("x-url"); h.delete("x-by"); h.delete("x-url"); return env[by].fetch(new Request(url, { method: r.method, headers: h, body: r.body })); } };`;
const store = { name: "store", modules: true, script: siteBundle(join(here, "src/index.ts")), compatibilityDate: "2026-10-01", r2Buckets: ["BUCKET"], durableObjects: { LEDGER: { className: "VolumeLedger", useSQLite: true } } };
const start = (bindings) => new Miniflare(convertV4MiniflareOptions({ host: "127.0.0.1", port: 0, workers: [
  { name: "front", modules: true, script: FRONT, compatibilityDate: "2026-10-01", serviceBindings: { Site: { name: "store", entrypoint: "Site" }, Hosts: { name: "store", entrypoint: "Hosts" }, Fetch: "store" } },
  { ...store, bindings: { STORE_KEY, BASE_PATH: "/sb-store", PUBLIC_URL: BASE, BUCKET_JURISDICTIONS: { sb: "none" }, CREATE_PER_MIN: "600", ...bindings } },
] }));
// (one with an admin key as well, to see that no signature opens the way for computers)
const mf = start({ ADMIN_KEYS: `site:${ADMIN}` }), bare = start({});
const go = async (m, by, method, path, o = {}) => {
  const r = await dispatch(m, "http://front/", { method, headers: { ...o.headers, "x-by": by, "x-url": path.startsWith("http") ? path : BASE + path }, ...(o.body === undefined ? {} : { body: o.body }) });
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch {}
  return { status: r.status, text, json, code: json.error ?? /<Code>([^<]*)/.exec(text)?.[1] };
};
const sha = (s) => createHash("sha256").update(s).digest("hex");
const signed = (what, body) => { const t = String(Math.floor(Date.now() / 1000)); return { "x-sb-time": t, authorization: `SBAdmin site:${createHmac("sha256", Buffer.from(ADMIN, "base64url")).update(what === "sb-admin" ? `${what}\n${t}\n${body}` : `${what}\n${t}\n${sha(body)}`).digest("base64url")}` }; };
const s3 = (m, by, cred, method, rel, o = {}) => { const [url, init] = signRequest(cred, method, `${BASE}/s3/sb/vols/${rel}`, o); return go(m, by, method, url, { headers: init.headers, body: init.body }); };

try {
  for (const [name, m] of [["no admin key set", bare], ["with one", mf]]) {
    const made = await go(m, "Site", "POST", "/v1/volumes", { body: "{}" }), volume = made.json.volume;
    const budget = await go(m, "Site", "POST", "/v1/budget", { body: JSON.stringify({ volume, b: 1000 }) }), t = await go(m, "Site", "POST", "/v1/tokens", { body: JSON.stringify({ volume, mode: "rw", role: "host", ttlSec: 3600 }) });
    ok(made.status === 200 && !made.json.ownerKey && budget.json.budget?.b === 1000 && t.status === 200 && t.json.endpoint === `${BASE}/s3`, `${name}: the site makes a volume, sets its limit and gets access, with no signature`, [made, budget, t]);
    const cred = t.json, put = await s3(m, "Hosts", cred, "PUT", `${volume}/repo/one`, { body: "one" }), got = await s3(m, "Hosts", cred, "GET", `${volume}/repo/one`);
    ok(put.status === 200 && got.text === "one", `${name}: a computer writes and reads with that access`, [put, got]);
    const over = await s3(m, "Hosts", cred, "PUT", `${volume}/repo/big`, { body: "x".repeat(2000) });
    ok(over.code === "QuotaExceeded", `${name}: …within the limit`, over);
    const bad = [];
    const body = JSON.stringify({ volume, mode: "rw", role: "host" });
    for (const [path, what, b] of [["/v1/volumes", "sb-admin-volume", "{}"], ["/v1/tokens", "sb-admin", body], ["/v1/epoch", "sb-admin-epoch", JSON.stringify({ volume })], ["/v1/budget", "sb-admin-budget", JSON.stringify({ volume, b: 1e9 })], ["/v1/inventory", "sb-admin-inventory", JSON.stringify({ volume })], ["/v1/compare", "sb-admin-compare", "{}"], ["/v1/owner-key", "sb-admin-owner", JSON.stringify({ volume })]])
      for (const p of [path, "/s3/.." + path, "/s3/%2e%2e" + path, "/s3/sb/%2E%2E/.." + path, "/" + path, "/s3/..;" + path, "/s3\\..\\" + path.slice(1), "/s3/..%2f" + path.slice(1)]) {
        const r = await go(m, "Hosts", "POST", p, { headers: signed(what, b), body: b });
        if (r.status < 400 || !["", "AccessDenied", "NoSuchBucket", "NotImplemented", "MethodNotAllowed", "InvalidArgument", "NoSuchKey", "AuthorizationHeaderMalformed"].includes(r.code ?? "")) bad.push([p, r.status, r.text]);
      }
    const after = await go(m, "Site", "POST", "/v1/budget", { body: JSON.stringify({ volume }) });
    ok(!bad.length && after.json.budget?.b === 1000, `${name}: by the computers' way nothing of the admin's is reached, signed as the admin or not, however the path is written`, [bad, after]);
    const roots = await Promise.all(["/", "/v1/health", "/v1/usage?volume=" + volume, "/s3"].map((p) => go(m, "Hosts", "GET", p)));
    ok(roots.every((r) => r.status === 404 && r.text === ""), `${name}: …nor anything else that isn't the S3 side`, roots);
    const own = await Promise.all(["/v1/health", `/s3/sb/vols/${volume}/repo/one`].map((p) => go(m, "Fetch", "GET", p)));
    ok(own.every((r) => r.status === 404 && r.text === ""), `${name}: its own fetch answers nothing`, own);
    // (the access ends with the epoch, by whichever way it's used)
    await go(m, "Site", "POST", "/v1/epoch", { body: JSON.stringify({ volume }) });
    const ended = [await s3(m, "Hosts", cred, "PUT", `${volume}/repo/two`, { body: "two" }), await s3(m, "Site", cred, "PUT", `${volume}/repo/two`, { body: "two" })].map((r) => r.status);
    ok(ended.join() === "403,403", `${name}: ended, the access is over by both ways: the objects need access from the site too`, ended);
  }
  // the count's number and its comparison, through the ledger's own object
  const v = (await go(bare, "Site", "POST", "/v1/volumes", { body: "{}" })).json.volume, says = async (b) => (await go(bare, "Site", "POST", "/v1/budget", { body: JSON.stringify({ volume: v, ...b }) })).json.stored;
  await says({ b: 1e6 });
  const cred = (await go(bare, "Site", "POST", "/v1/tokens", { body: JSON.stringify({ volume: v, mode: "rw", role: "host" }) })).json;
  for (const [k, n] of [["repo/a", 3], ["repo/b", 5], ["repo/c", 7]]) await s3(bare, "Hosts", cred, "PUT", `${v}/${k}`, { body: "x".repeat(n) });
  const s = await says({}), part = (o) => go(bare, "Site", "POST", "/v1/compare", { body: JSON.stringify({ volume: v, line: s.line, n: s.n, last: true, ...o }) });
  ok(s.bytes === 15 && s.n === 3 && s.unsettled === 0 && /^[0-9a-f-]{36}$/.test(s.line), "the budget's answer names the count", s);
  const same = [await part({ items: [["repo/a", 3], ["repo/b", 5]], last: false }), await part({ after: "repo/b", items: [["repo/c", 7]] })];
  ok(same.every((r) => r.json.marked === 0), "a listing that agrees, in two parts: nothing marked", same);
  const no = [await part({ items: [["repo/b", 5], ["repo/a", 3]] }), await part({ items: [["../x", 1]] }), await part({ items: [["repo/a", -1]] }), await part({ items: [], last: false }), await part({ items: [], n: s.n + 1 }), await part({ items: [], line: "x" })].map((r) => `${r.status} ${r.code}`);
  ok(no.join() === "400 InvalidArgument,400 InvalidArgument,400 InvalidArgument,400 InvalidArgument,409 Changed,409 Changed" && (await says({})).unsettled === 0, "out of order, not a key, not a size, no part, another number, another ledger: refused, nothing marked", no);
  // (behind the ledger's back: one bigger, one gone, one more)
  const b = await bare.getR2Bucket("BUCKET", "store");
  await b.put(`vols/${v}/repo/b`, "x".repeat(50)); await b.delete(`vols/${v}/repo/c`); await b.put(`vols/${v}/repo/d`, "x".repeat(9));
  const marked = await part({ items: [["repo/a", 3], ["repo/b", 50], ["repo/d", 9]] }), waiting = await says({});
  ok(marked.json.marked === 3 && waiting.unsettled === 3 && waiting.bytes === 15 && waiting.n === s.n, "what differs is marked, and nothing is counted by it", [marked, waiting]);
  const ns = await bare.getDurableObjectNamespace("LEDGER", "store"), L = ns.get(ns.idFromName(`sb/${v}`));
  ok(typeof (await L.alarmAt()) === "number", "the ledger will look by itself");
  await L.reconcile();
  const then = await says({});
  ok(then.bytes === 62 && then.objects === 3 && then.unsettled === 0 && then.n > s.n && then.line === s.line, "…and then has what is there", then);
} catch (e) { failures++; console.log("FAIL", e); }
clearTimeout(watchdog);
await Promise.all([mf.dispose(), bare.dispose()]);
console.log(failures ? `folder-store: ${failures} of ${count} failed` : `folder-store: all ${count} passed`);
process.exit(failures ? 1 : 0);
