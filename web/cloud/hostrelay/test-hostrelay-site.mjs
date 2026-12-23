// ci: web-sync.1 order=20
// The hosted relay through the site Worker's own routing (web/cloud/site/src/index.ts, every route in its order, then
// its assets; ./test-site-entry.ts), in Miniflare on a real port: a host given the relay's URL (the site's origin plus
// /relay) registers, its pairing link names that base URL whole, and the Agents page's own code reads the link and
// pairs through exactly the relay it names (host/test/hostrelay-site-host.mjs, in Bun). The bare origin's /v1/* isn't
// the relay's on the site, so a link naming the origin alone (the old form) couldn't pair.
//   node web/cloud/hostrelay/test-hostrelay-site.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { migrations } from "../share/migrations.mjs";
import { siteBundle } from "../share/signer-harness.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const A = "22222222-2222-4222-8222-222222222222";
const HOST = "abcdefghijklmnopqrstuvwxyz";

let failures = 0, count = 0;
function ok(cond, what, detail) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 2000)); }
  else console.log("ok  ", what);
}
const watchdog = setTimeout(() => { console.log("FAIL the suite finished within 150 s"); process.exit(1); }, 150_000);

// (the site's assets: what the site answers for a path no route takes, here a plain 404)
const ASSETS = `export default { fetch: () => new Response("no such page", { status: 404 }) };`;
const mf = new Miniflare(convertV4MiniflareOptions({
  host: "127.0.0.1", port: 0,
  workers: [
    { name: "site", modules: true, script: siteBundle(join(here, "test-site-entry.ts")), compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
      bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", HOST_RELAY_ACCOUNTS: A },
      durableObjects: { HOST_RELAY: { className: "HostRelay", useSQLite: true } }, serviceBindings: { ASSETS: "assets" } },
    { name: "assets", modules: true, script: ASSETS, compatibilityDate: "2026-10-01" },
  ],
}));
const base = String(await mf.ready).replace(/\/$/, "");
const db = await mf.getD1Database("SHARE_DB", "site");
for (const { path: m } of migrations())
  for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();

// ---- the routes as the site answers them: the relay's sockets under /relay/v1/*, and nothing of it at /v1/*
const get = (path) => dispatch(mf, base + path, { redirect: "manual" });
ok((await get(`/relay/v1/connect?host=${HOST}`)).status === 426, "the site routes /relay/v1/connect to the relay (426 without an upgrade)");
ok((await get(`/v1/connect?host=${HOST}`)).status === 404, "the site's bare /v1/connect isn't the relay's (404): a relay link must carry /relay");

// ---- tokens made on the site, signed in
const post = (path, body, headers = {}) => dispatch(mf, base + path, { method: "POST", redirect: "manual", headers: { "content-type": "application/json", origin: base, ...headers }, body: JSON.stringify(body) });
const r = await post("/auth/dev", { token: "dev-token", account_id: A });
const cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
const tok = async (label) => (await (await post("/api/relay/v1/tokens", { label }, { cookie })).json()).token;
const HOST_TOKEN = await tok("site host"), CLIENT_TOKEN = await tok("site page");
ok(/^sbr_/.test(HOST_TOKEN ?? "") && /^sbr_/.test(CLIENT_TOKEN ?? ""), "(two relay tokens made on the site)");

// ---- the page is told of a site's own relay only by a self-hosted site (web/cloud/portable/sync-server.ts): never here
const me = await dispatch(mf, base + "/api/share/me", { headers: { cookie } });
const meText = await me.text();
ok(me.status === 200 && JSON.parse(meText).account_id === A && !("relay" in JSON.parse(meText)), "the hosted site's GET /api/share/me never has a `relay` field, though it serves the relay to this account", meText);
{
  // (a text or JSON binding of the self-hosted server's name wouldn't do it either: web/cloud/portable/test/relay.ts)
  const root = join(here, "../../.."), sh = (...a) => spawnSync("git", a, { cwd: root, encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean);
  const names = sh("grep", "-l", "HOST_RELAY_SELF", "--", "web/cloud", ".github", "scripts").filter((f) => !/^web\/cloud\/(portable|hostrelay)\//.test(f));
  ok(names.length === 0, "…and no Worker's configuration or deployment names it", names);
}

// ---- the host and the page
const run = spawnSync("bun", [join(here, "../../../host/test/hostrelay-site-host.mjs")], { encoding: "utf8", timeout: 100_000, env: { ...process.env, SITE: base, RELAY: `${base}/relay`, HOST_TOKEN, CLIENT_TOKEN } });
let o = {};
try { o = JSON.parse(run.stdout.trim().split("\n").pop()); } catch { o = {}; }
const relay = `${base.replace(/^http/, "ws")}/relay`;
ok(o.up === true, "a host given the site's relay URL (origin plus /relay) registers through the site's routing", { o, err: run.stderr?.slice(-2000) });
ok(o.linkRelay === relay, "its pairing link's relay field is the relay's base URL, /relay and all", o.linkRelay);
ok(o.pageRelay === relay && o.allowed === true, "the page reads that base whole, and allows it", { pageRelay: o.pageRelay, allowed: o.allowed });
ok(o.dials === `${relay}/v1/connect?host=${o.id}`, "the page dials <base>/v1/connect", o.dials);
ok(typeof o.bare === "number", "the relay's bare origin (the old link's form): the page's connect fails there", o.bare);
ok(o.paired === true && o.record === relay, "the page pairs from the link through exactly the relay it names, and keeps that base", { paired: o.paired, message: o.pairMessage, record: o.record });
ok(o.known === "known" && o.echo === true, "reconnecting by the device key alone through it, and a call answered", { known: o.known, echo: o.echo });
ok(o.up2 === true, "a host given the link's relay field itself as its relay URL registers too", o.up2);

clearTimeout(watchdog);
await mf.dispose();
console.log(failures ? `hostrelay-site: ${failures} of ${count} failed` : `hostrelay-site: all ${count} passed`);
process.exit(failures ? 1 : 0);
