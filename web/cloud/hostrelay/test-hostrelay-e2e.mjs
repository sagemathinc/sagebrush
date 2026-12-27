// ci: web-sync.1 order=20
// End to end through the hosted relay: its Worker and HostRelay object in Miniflare, listening on a real port, a real
// Sagebrush host (host/src/transport.ts, its relay link) registered with a relay token made on the site, and a client
// pairing and calling over Noise through it with its own token (host/test/hostrelay-e2e-host.mjs runs both, in Bun).
// Then twenty connections of the page's own client at once, large answers and calls on several; and the relay starting again.
// What the relay saw is checked too: its metering, and that no payload, code or token reached its output.
//   node web/cloud/hostrelay/test-hostrelay-e2e.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { migrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const A = "11111111-1111-4111-8111-111111111111";

let failures = 0, count = 0;
function ok(cond, what, detail) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(-2600)); }
  else console.log("ok  ", what);
}
const watchdog = setTimeout(() => { console.log("FAIL the suite finished within 150 s"); process.exit(1); }, 150_000);

const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const logs = [];
const mf = new Miniflare(convertV4MiniflareOptions({
  host: "127.0.0.1", port: 0,
  handleRuntimeStdio(stdout, stderr) { stdout.on("data", (b) => logs.push(String(b))); stderr.on("data", (b) => logs.push(String(b))); },
  workers: [{ name: "hostrelay", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", HOST_RELAY_ACCOUNTS: A },
    durableObjects: { HOST_RELAY: { className: "TestHostRelay", useSQLite: true } } }],
}));
const base = String(await mf.ready).replace(/\/$/, "");
const db = await mf.getD1Database("SHARE_DB");
for (const { path: m } of migrations())
  for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();

const post = (path, body, headers = {}) => dispatch(mf, base + path, { method: "POST", redirect: "manual", headers: { "content-type": "application/json", origin: base, ...headers }, body: JSON.stringify(body) });
const r = await post("/auth/dev", { token: "dev-token", account_id: A });
const cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
const tok = async (label) => (await (await post("/api/relay/v1/tokens", { label }, { cookie })).json()).token;
const HOST_TOKEN = await tok("e2e host"), CLIENT_TOKEN = await tok("e2e terminal");
ok(/^sbr_/.test(HOST_TOKEN ?? "") && /^sbr_/.test(CLIENT_TOKEN ?? ""), "(two relay tokens made on the site)");

const run = spawnSync("bun", [join(here, "../../../host/test/hostrelay-e2e-host.mjs")], { encoding: "utf8", timeout: 90_000, env: { ...process.env, RELAY: `${base}/relay`, HOST_TOKEN, CLIENT_TOKEN, COOKIE: cookie, ACCOUNT: A } });
let o = {};
try { o = JSON.parse(run.stdout.trim().split("\n").pop()); } catch { o = {}; }
ok(o.up === true, "a host registers at the hosted relay (signed for the origin it dialed, admitted by its relay token)", { o, err: run.stderr?.slice(-2000) });
ok(o.notoken === 4403, "a client without a token (and no session): refused before any pipe, 4403", o.notoken);
ok(o.paired === "new", "a client pairs with the code, over Noise, through the hosted relay", o.paired);
ok(o.echo === true, "a call and its answer, end to end");
ok(o.fat === true, "a text larger than one relay frame (in channel pieces)");
ok(o.known === "known", "the paired device again, with its key alone", o.known);
ok(o.many?.whole === 20 && o.many.closed === 0 && o.many.ms < 40_000, "twenty connections at once, 6 MiB to seven of them and from four: all of it arrives whole, and none is cut", o.many ?? run.stderr?.slice(-2000));
ok(o.many?.first === 2 << 20 && o.many.least < 500_000, "…each has less on its way than one alone may", o.many);
ok(o.again?.ended === 1006 && o.again.echo === true, "the relay starts again: the host comes back by itself, a page that opens again gets in, and calls go on", o.again);
ok(o.together === true && o.crossed === true, "two hosts of the account, each with its own token: connected with each other, and a note crosses each way, with no client there", { o: { ...o, lines: o.lines?.slice(-12) } });
const x = o.outside ?? {};
ok(x.let === 200 && x.met === "sagebrush" && x.connected?.code === 0, "an agent outside: its link, Allow on the site, and its person's page tells it who its person is", x);
ok(x.sent?.code === 0 && x.came?.includes("over the hosted relay") && x.woke?.code === 0 && x.woke.out.includes("> and back"), "…it writes to an agent on a host with its key alone, and the answer wakes it", x);
ok(x.removed === 200 && x.ended?.code === 4, "…its key taken away: what it had open ends, and it knows", x);
await new Promise((r) => setTimeout(r, 300));
const use = await db.prepare("SELECT pipes, bytes_up, bytes_down FROM relay_usage WHERE account_id = ?1").bind(A).first();
ok(use && use.pipes >= 2 && use.bytes_up > 200_000, "the pipes are metered to the host's account", use);
const said = logs.join("");
ok(!said.includes(o.mark ?? "plaintext-marker") && !said.includes(HOST_TOKEN) && !said.includes(CLIENT_TOKEN) && !said.includes("hello there"), "the relay's output has no payload and no token");

clearTimeout(watchdog);
await mf.dispose();
console.log(failures ? `hostrelay-e2e: ${failures} of ${count} failed` : `hostrelay-e2e: all ${count} passed`);
process.exit(failures ? 1 : 0);
