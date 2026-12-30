// ci: web-sync.11 order=71 runner=bun
// A public GitHub repository's notebook or folder, /gh/... (web/gh): the site's Worker serves it as the shared-collection
// page's asset (/s/), never indexed, and never fetches GitHub itself. Checked on handleGhPage (web/cloud/site/src/preview.ts)
// and through the Worker's own fetch (web/cloud/site/src/index.ts), its `cloudflare:workers` env stood in for here, so a
// dispatch that no longer reaches handleGhPage fails as surely as a handleGhPage that answers nothing.
//   bun web/cloud/site/test-gh-route.mjs     (after the site build: src/build-id.ts exists)
import { plugin } from "bun";

let checks = 0;
const fails = [];
const ok = (cond, what, detail) => { checks++; console.log(`${cond ? "ok  " : "FAIL"} ${what}${cond || detail === undefined ? "" : " " + JSON.stringify(detail)}`); if (!cond) fails.push(what); };

// (the site's assets, as the Worker's ASSETS binding serves them: each request recorded; the page says which asset it is)
const fetched = [];
// (each with the site's page policy, as _headers gives /s/*: connect-src https: and http:)
const { pagePolicy } = await import("../../csp-policy.mts");
const PAGE = pagePolicy();
const ASSETS = { async fetch(req) { fetched.push({ url: req.url, method: req.method }); return new Response(`asset ${new URL(req.url).pathname}`, { headers: { "Content-Type": "text/html", "Content-Security-Policy": PAGE } }); } };
// (a GitHub page's fetches: GitHub's three hosts by exact origin, and no other site; every other directive the page's)
const GH_CONNECT = "connect-src 'self' data: blob: ws://127.0.0.1:* ws://localhost:* https://api.github.com https://raw.githubusercontent.com https://data.jsdelivr.com";
const connectOf = (r) => /connect-src [^;]+/.exec(r?.headers.get("Content-Security-Policy") ?? "")?.[0];
const restOf = (csp) => (csp ?? "").replace(/connect-src [^;]+/, "");
globalThis.__siteEnv = { ASSETS };
// (with the base classes the Worker's modules extend: index.ts re-exports the key signer's SignerGate, a WorkerEntrypoint)
class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
plugin({ name: "cloudflare-workers-env", setup(b) { b.module("cloudflare:workers", () => ({ exports: { env: globalThis.__siteEnv, WorkerEntrypoint, DurableObject }, loader: "object" })); } });
const { handleGhPage } = await import("./src/preview.ts");
const worker = (await import("./src/index.ts")).default;

// ---- handleGhPage itself
for (const path of ["/gh/o/r/blob/main/a.ipynb", "/gh/o/r/tree/main/examples/notebooks", "/gh/o/r", "/gh/https://github.com/o/r/blob/main/x.ipynb"]) {
  fetched.length = 0;
  const url = new URL("https://sagebrush.space" + path);
  const r = await handleGhPage(new Request(url), url, { ASSETS });
  ok(r !== null && (await r.text()) === "asset /s/" && fetched.length === 1 && fetched[0].url === "https://sagebrush.space/s/", `${path}: the /s/ page's asset, nothing else asked for`, fetched);
  ok(r?.headers.get("X-Robots-Tag") === "noindex, nofollow", `${path}: never indexed`, r?.headers.get("X-Robots-Tag"));
  ok(connectOf(r) === GH_CONNECT && restOf(r?.headers.get("Content-Security-Policy")) === restOf(PAGE), `${path}: its policy's connect-src GitHub's three hosts exactly, the rest the page's`, r?.headers.get("Content-Security-Policy"));
}
{
  fetched.length = 0;
  const url = new URL("https://sagebrush.space/gh/o/r/blob/main/a.ipynb");
  await handleGhPage(new Request(url, { method: "HEAD" }), url, { ASSETS });
  ok(fetched[0]?.method === "HEAD", "a HEAD stays a HEAD", fetched);
}
for (const path of ["/gh", "/ghost/x", "/s/abcdefghijkl", "/", "/agents/gh/x"]) {
  const url = new URL("https://sagebrush.space" + path);
  ok(handleGhPage(new Request(url), url, { ASSETS }) === null, `${path}: not a GitHub page (null)`);
}

// ---- the Worker's own fetch: a /gh/ page reaches handleGhPage; anything else is the asset it asked for
const ctx = { waitUntil() {}, passThroughOnException() {} };
for (const path of ["/gh/o/r/blob/main/a.ipynb", "/gh/o/r/tree/main/"]) {
  fetched.length = 0;
  const r = await worker.fetch(new Request("https://sagebrush.space" + path), globalThis.__siteEnv, ctx);
  ok((await r.text()) === "asset /s/" && r.headers.get("X-Robots-Tag") === "noindex, nofollow" && fetched.length === 1, `the Worker: ${path} is the /s/ page, noindex`, fetched);
  ok(connectOf(r) === GH_CONNECT, `the Worker: ${path}'s connect-src is GitHub's three hosts exactly`, connectOf(r));
}
// (a shared collection's page, /s/<id>, keeps the site's policy as it is)
for (const path of ["/s/", "/s/abcdefghijkl"]) {
  const r = await worker.fetch(new Request("https://sagebrush.space" + path), globalThis.__siteEnv, ctx);
  ok(r.headers.get("Content-Security-Policy") === PAGE, `the Worker: ${path}'s policy is the site's page policy, unchanged`, r.headers.get("Content-Security-Policy"));
}
{
  fetched.length = 0;
  const r = await worker.fetch(new Request("https://sagebrush.space/ghost/page"), globalThis.__siteEnv, ctx);
  ok((await r.text()) === "asset /ghost/page" && r.headers.get("X-Robots-Tag") === null, "the Worker: another path is its own asset, unchanged", fetched);
}

// ---- the Agents page's address before it was the first page: sent on to /, its query kept, and nothing after a # said, or the
//      browser wouldn't carry a pairing link's over (web/agents-moved.ts); the rest of /agents/ is as it was
for (const [path, to] of [["/agents/", "/"], ["/agents", "/"], ["/agents/index.html", "/"], ["/agents/?chat=one&msg=t1", "/?chat=one&msg=t1"], ["/agents/?pair=123456&port=4711", "/?pair=123456&port=4711"]]) {
  const r = await worker.fetch(new Request("https://sagebrush.space" + path), globalThis.__siteEnv, ctx);
  ok(r.status === 302 && r.headers.get("Location") === to && r.headers.get("Cache-Control") === "no-store", `the Worker: ${path} is sent on to ${to}`, [r.status, r.headers.get("Location")]);
}
for (const path of ["/agents/connect/", "/agents/fleet/", "/agents/agents.js", "/agentsx", "/", "/notebook"]) {
  const r = await worker.fetch(new Request("https://sagebrush.space" + path), globalThis.__siteEnv, ctx);
  ok(r.status === 200 && (await r.text()) === `asset ${path}`, `the Worker: ${path} is its own asset`);
}

// ---- a file that isn't here, at an address _headers keeps for good (/agents/agents-<build>.js, asked for while a deploy
//      goes round): Cloudflare puts the rule on the 404 too, and the Worker takes it off; one that is here keeps it
{
  const KEPT = "public, max-age=31536000, immutable", was = ASSETS.fetch, at = new Request("https://sagebrush.space/agents/agents-0123456789abcdef.js");
  ASSETS.fetch = async () => new Response("no such page", { status: 404, headers: { "Cache-Control": KEPT, "X-Content-Type-Options": "nosniff" } });
  const gone = await worker.fetch(at, globalThis.__siteEnv, ctx);
  ok(gone.status === 404 && gone.headers.get("Cache-Control") === "no-store" && gone.headers.get("X-Content-Type-Options") === "nosniff" && (await gone.text()) === "no such page", "the Worker: a missing file is never kept by a browser, whatever its name's rule", [...gone.headers]);
  ASSETS.fetch = async () => new Response("the script", { headers: { "Cache-Control": KEPT } });
  ok((await worker.fetch(at, globalThis.__siteEnv, ctx)).headers.get("Cache-Control") === KEPT, "…one that is there is kept as its rule says");
  ASSETS.fetch = was;
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}` : `ok: all ${checks} passed`);
process.exit(fails.length ? 1 : 0);
