// ci: web-sync.11 order=80
// Tests for the fund ledger's DEV ops route (web/cloud/fund/dev-admin.ts), in Miniflare with a real D1 and the ledger's
// SQLite-backed object, as the dev site mounts it; and for its caller's signing (web/cloud/fund/dev-admin.mjs).  Synthetic
// data only.
//
//   node web/cloud/fund/test-fund-dev-admin.mjs     (after `cd web/cloud/site && npm ci`: Miniflare comes from web/cloud/site's install)
// In CI it runs inside scripts/with-core.sh's core worktree, which doesn't overlay web/cloud/fund: by its path in the
// cloud checkout, with Miniflare from the worktree's installed web/cloud/site (the current directory's).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { signed, PREFIX } from "./dev-admin.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const siteDir = [join(process.cwd(), "web/cloud/site"), join(here, "../site")].find((d) => existsSync(join(d, "node_modules/miniflare")));
if (!siteDir) throw new Error("no web/cloud/site install with Miniflare (cd web/cloud/site && npm ci)");
const require = createRequire(join(siteDir, "package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}

const KEY = "k".repeat(64);
const script = execFileSync("bun", ["build", join(here, "test-dev-admin-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8" });
const objects = { FUND_LEDGER: { className: "FundLedger", useSQLite: true } };
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [
    { name: "dev", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FUND_DB"], durableObjects: objects, bindings: { FUND_ADMIN_KEY: KEY }, routes: ["dev.test/*"] },
    // (the same code with no key bound: the route answers nothing, the site's own 404)
    { name: "nokey", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["FUND_DB"], durableObjects: { FUND_LEDGER: { className: "FundLedger", useSQLite: true, scriptName: "dev" } }, routes: ["nokey.test/*"] },
  ],
}));
const db = await mf.getD1Database("FUND_DB", "dev");
for (const f of readdirSync(join(here, "migrations")).filter((f) => f.endsWith(".sql")).sort()) {
  const sql = readFileSync(join(here, "migrations", f), "utf8").split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  for (const s of sql.split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
}
const one = async (sql, ...p) => (await db.prepare(sql).bind(...p).all()).results[0];
const DAY = 86_400_000;
const T0 = Date.now();

// the route module itself, called directly with spies for the ledger's object and the database: every call into
// either is recorded, in order, so a refusal can be shown to have made none
const routeJs = execFileSync("bun", ["build", join(here, "dev-admin.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8" });
const { handleFundDevAdmin } = await import("data:text/javascript;base64," + Buffer.from(routeJs).toString("base64"));
async function spied(op, fund_id, args, bend = {}) {
  const events = [];
  const env = {
    FUND_ADMIN_KEY: KEY,
    FUND_DB: { prepare: (sql) => ({ bind: (...p) => ({ run: async () => (events.push(["db", sql.split(" ")[0], p[0]]), { meta: { changes: 1 } }) }) }) },
    FUND_LEDGER: {
      idFromName: (name) => (events.push(["idFromName", name]), { name }),
      get: (id) => new Proxy({}, { get: (_, method) => async (a) => (events.push(["ledger", method, id.name, a]), { ok: true }) }),
    },
  };
  const { url, init } = request(op, fund_id, args, bend);
  const r = await handleFundDevAdmin(new Request(url, init), env);
  return { status: r?.status, body: r ? await r.json().catch(() => null) : null, events };
}

let seq = 0;
const rid = () => (++seq).toString(16).padStart(32, "0");
/** A signed request, as dev-admin.mjs makes it; `bend` alters it first, for the refusal rows. */
function request(op, fund_id, args, bend = {}) {
  const path = bend.path ?? PREFIX + op;
  const body = bend.body ?? JSON.stringify({ request_id: bend.request_id ?? rid(), fund_id, ...(args ? { args } : {}) });
  const headers = { "content-type": "application/json", ...signed(bend.key ?? KEY, path, bend.signBody ?? body, bend.time ?? Date.now()), ...(bend.headers ?? {}) };
  return { url: `https://${bend.host ?? "dev.test"}${path}`, init: { method: bend.method ?? "POST", headers, body: bend.method === "GET" ? undefined : body } };
}
async function call(op, fund_id, args, bend = {}) {
  const { url, init } = request(op, fund_id, args, bend);
  const r = await dispatch(mf, url, init);
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, body: json, text };
}

// ---- the operations, end to end
{
  const c = await call("createFund", "dev-fund-1", { currency: "GBP", ceiling: 10_000, starts_at: T0 - DAY, ends_at: T0 + 60 * DAY, per_member_weekly_max: 2_000, markup_bp: 2500 });
  const g = await call("setGroup", "dev-fund-1", { group_id: "g1", manager: "inst", weekly_max: 4_000, seat_ceiling: 2, tz: "Europe/London" });
  const i = await call("inspect", "dev-fund-1");
  const cc = await call("creditCarry", "dev-fund-1");
  const cm = await call("closeMonth", "dev-fund-1", { month: new Date(T0 - 40 * DAY).toISOString().slice(0, 7) });
  const k = await call("kill", "dev-fund-1");
  const i2 = await call("inspect", "dev-fund-1");
  ok(c.status === 200 && g.status === 200 && i.status === 200 && i.body.fund.ceiling === 10_000 && cc.status === 200 && cc.body.credit_carry === 0 && cm.status === 200 && k.status === 200 && i2.body.fund.enabled === 0,
    `the six operations work through the route: create, group, inspect, carry, close a past month, kill (${[c, g, i, cc, cm, k].map((r) => r.status)})`);
  const dup = await call("createFund", "dev-fund-1", { currency: "GBP", ceiling: 1, starts_at: T0, ends_at: T0 + DAY, per_member_weekly_max: 1, markup_bp: 0 });
  ok(dup.status === 409 && dup.body.code === "exists", `a refusal of the ledger comes back as 409 with its code (${dup.status} ${dup.body?.code})`);
}

// ---- the audit: one row per call, written before the call, completed with the answer
{
  const r = await call("inspect", "dev-fund-1", undefined, { request_id: "a".repeat(32) });
  const row = await one("SELECT op, fund_id, outcome FROM fund_admin_audit WHERE request_id = ?", "a".repeat(32));
  ok(r.status === 200 && row?.op === "inspect" && row.fund_id === "dev-fund-1" && row.outcome === "ok", `each call has its audit row, with its answer (${JSON.stringify(row)})`);
  const replay = await call("inspect", "dev-fund-1", undefined, { request_id: "a".repeat(32) });
  ok(replay.status === 409 && replay.body.error === "replay", `a request id used before is refused, by the audit row's key (${replay.status} ${replay.body?.error})`);
  const refusedRow = await one("SELECT outcome FROM fund_admin_audit WHERE op = 'createFund' AND outcome <> 'ok'");
  ok(refusedRow?.outcome === "exists", `a refused call's row records the refusal's code (${refusedRow?.outcome})`);
  // no audit row, no call: with the table gone, nothing is created
  await db.prepare("ALTER TABLE fund_admin_audit RENAME TO fund_admin_audit_away").run();
  const noAudit = await call("createFund", "dev-fund-2", { currency: "EUR", ceiling: 5, starts_at: T0, ends_at: T0 + DAY, per_member_weekly_max: 1, markup_bp: 0 });
  await db.prepare("ALTER TABLE fund_admin_audit_away RENAME TO fund_admin_audit").run();
  const made = await one("SELECT 1 AS x FROM fund WHERE fund_id = 'dev-fund-2'");
  ok(noAudit.status === 503 && noAudit.body.error === "audit" && !made, `when the audit row can't be written, the call isn't made (${noAudit.status} ${noAudit.body?.error}, fund made: ${!!made})`);
}

// ---- the signature, the time, the body: each refusal is run against a LIVE fund with a mutating operation (kill),
// through the Worker (the fund must stay enabled, and no audit row appear) and directly with spies (no call into the
// ledger or the database at all)
{
  const live = await call("createFund", "dev-live", { currency: "GBP", ceiling: 1_000, starts_at: T0 - DAY, ends_at: T0 + 60 * DAY, per_member_weekly_max: 100, markup_bp: 2500 });
  ok(live.status === 200, `setup: a live fund to aim the refused kills at (${live.status})`);
  const F = "dev-live";
  const specs = [
    ["no signature", () => ["kill", F, undefined, { headers: { "x-fund-signature": "" } }], 401, "signature"],
    ["the wrong key", () => ["kill", F, undefined, { key: "x".repeat(64) }], 401, "signature"],
    ["a signature over another body", () => ["kill", F, undefined, { signBody: JSON.stringify({ request_id: rid(), fund_id: "other" }) }], 401, "signature"],
    ["a signature for another path", () => ["kill", F, undefined, { headers: signed(KEY, PREFIX + "inspect", JSON.stringify({ request_id: rid(), fund_id: F })) }], 401, "signature"],
    ["a time over 5 minutes old", () => ["kill", F, undefined, { time: Date.now() - 5 * 60_000 - 5_000 }], 401, "time"],
    ["a time over 5 minutes ahead", () => ["kill", F, undefined, { time: Date.now() + 5 * 60_000 + 5_000 }], 401, "time"],
    ["no time", () => ["kill", F, undefined, { headers: { "x-fund-time": "" } }], 401, "time"],
    ["a body over 16 KiB", () => ["kill", F, undefined, { body: JSON.stringify({ request_id: rid(), fund_id: F, pad: "x".repeat(17_000) }) }], 413, "too_large"],
    ["a body that isn't JSON", () => ["kill", F, undefined, { body: "not json" }], 400, "json"],
    ["a JSON array", () => ["kill", F, undefined, { body: "[1]" }], 400, "json"],
    ["a bad request id", () => ["kill", F, undefined, { request_id: "nope" }], 400, "request_id"],
    ["a bad fund id", () => ["kill", "Dev Live/1"], 400, "fund_id"],
    ["an over-long fund id", () => ["kill", "a".repeat(65)], 400, "fund_id"],
    ["args that aren't an object", () => ["kill", F, undefined, { body: JSON.stringify({ request_id: rid(), fund_id: F, args: [1] }) }], 400, "args"],
    ["an operation not in the list", () => ["reserve", F, undefined, { path: PREFIX + "reserve" }], 404, "op"],
    ["a test seam as an operation", () => ["testClock", F, undefined, { path: PREFIX + "testClock" }], 404, "op"],
    ["GET", () => ["kill", F, undefined, { method: "GET" }], 405, "method"],
  ];
  const before = (await one("SELECT count(*) AS n FROM fund_admin_audit")).n;
  for (const [what, spec, status, error] of specs) {
    const r = await call(...spec());
    const d = await spied(...spec());
    ok(r.status === status && r.body?.error === error, `${what} is refused (${r.status} ${r.body?.error}, want ${status} ${error})`);
    ok(d.status === status && d.events.length === 0, `${what}: no call into the ledger or the database at all (${d.status}, ${JSON.stringify(d.events)})`);
  }
  const after = (await one("SELECT count(*) AS n FROM fund_admin_audit")).n;
  const still = await one("SELECT enabled, generation FROM fund WHERE fund_id = ?", F);
  ok(after === before && still.enabled === 1 && still.generation === 1, `after every refused kill, the live fund is untouched and no audit row was added (enabled ${still.enabled}, generation ${still.generation}, ${after - before} rows)`);
  // the control: an accepted call is the audit row, then the one ledger call, then the row's answer, in that order
  const good = await spied("kill", F);
  ok(good.status === 200 && JSON.stringify(good.events.map((e) => e.slice(0, 2))) === JSON.stringify([["db", "INSERT"], ["idFromName", F], ["ledger", "kill"], ["db", "UPDATE"]]) && good.events[2][3].fund_id === F,
    `(control) an accepted call: audit row, then the fund's object by name, then one ledger call, then the answer (${JSON.stringify(good.events.map((e) => e.slice(0, 2)))})`);
  const replay = await spied("kill", F, undefined, { request_id: "b".repeat(32) });
  ok(replay.events[0][0] === "db" && replay.events.findIndex((e) => e[0] === "ledger") > replay.events.findIndex((e) => e[0] === "db"), "(control) the audit insert comes before the ledger call");
}

// ---- the fund: only the request's, and the seams stay off
{
  // args naming another fund don't move the call: the object is the request's fund's, and so is the fund it's told
  const other = await call("createFund", "dev-fund-3", { fund_id: "dev-fund-4", currency: "EUR", ceiling: 100, starts_at: T0, ends_at: T0 + DAY, per_member_weekly_max: 10, markup_bp: 0 });
  const three = await one("SELECT ceiling FROM fund WHERE fund_id = 'dev-fund-3'");
  const four = await one("SELECT 1 AS x FROM fund WHERE fund_id = 'dev-fund-4'");
  ok(other.status === 200 && three?.ceiling === 100 && !four, `a fund id in args is overridden by the request's (fund 3 made: ${!!three}, fund 4: ${!!four})`);
  // the ledger's test seams are off on this path: a second argument (opts) can't be passed, and the test-only global is unset
  const seam = await call("setGroup", "dev-fund-3", { group_id: "g1", manager: "inst", weekly_max: 50, seat_ceiling: 2, tz: "Not/AZone", skipPrecheck: true });
  ok(seam.status === 409 && seam.body.code === "tz", `prechecks still run through the route (an invalid time zone refused: ${seam.body?.code})`);
}

// ---- unbound: the route answers nothing
{
  const r = await call("inspect", "dev-fund-1", undefined, { host: "nokey.test" });
  ok(r.status === 404 && r.text === "the site's own answer", `with no key bound, the route answers nothing and the site's own 404 stands (${r.status})`);
  const other = await dispatch(mf, "https://dev.test/api/other", { method: "POST" });
  ok(other.status === 404 && (await other.text()) === "the site's own answer", "paths outside the route are the site's");
}

// ---- the caller (dev-admin.mjs): its signature is what the route checks, and it never puts the key in argv
{
  const src = readFileSync(join(here, "dev-admin.mjs"), "utf8");
  const spawnLine = src.split("\n").find((l) => l.includes("spawn("));
  ok(/@\/dev\/stdin/.test(spawnLine) && !/\$\{key\}/.test(spawnLine) && /p\.stdin\.end\(key\)/.test(src), "dev-admin.mjs pipes the key to cf's stdin, never into argv");
  ok(!/--dry-run/.test(src.replace(/never\s*\n?\/\/\s*--dry-run/g, "").replace(/never --dry-run/g, "")), "dev-admin.mjs never uses cf's --dry-run (which prints the body)");
}

await mf.dispose();
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
