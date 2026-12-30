// ci: web-sync.12 order=25 runner=bun
// The end of the site's daily job (src/daily.ts): one heartbeat when all went well, one that says it failed when a part
// failed or stopped at its deadline, when the database or the files' store is missing, when an account's deletion is open for more than three days, or when the database can't be asked; none without
// its setting, and never to another address than the monitor's; its address never in the log; and whatever the monitor
// does, the job ends as it would have: well, or failed with every part's reason.
//   bun web/cloud/site/test-daily.mjs
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { beat, daily, LATE_S } from "./src/daily.ts";
import { syncScheduled } from "../sync/server.ts";
import { billingScheduled } from "../billing/server.ts";

let count = 0, bad = 0;
const ok = (c, what, more) => { count++; if (!c) { bad++; console.log("FAIL " + what, more === undefined ? "" : JSON.stringify(more)); } };
const TO = "https://incidents.betterstack.com/api/v1/heartbeat/abcDEF1234567890", NOW = 1_800_000_000_000, S = NOW / 1000;

const sql = new Database(":memory:");
// (the table as the site's own migration makes it)
sql.run(/CREATE TABLE purges \([\s\S]*?\n\);/.exec(readFileSync(new URL("../../share/migrations/0001_init.sql", import.meta.url), "utf8"))[0]);
let broken = false, asked = 0;
const SHARE_DB = { prepare: (q) => ({ bind: (...v) => ({ first: async () => { asked++; if (broken) throw new Error("D1"); return sql.query(q).get(...v); } }) }) };
const row = (id, kind, status, age) => sql.run("INSERT INTO purges (request_id, account_hash, kind, status, created) VALUES (?, 'h', ?, ?, ?)", [id, kind, status, S - age]);

const lines = [], log = console.log;
const run = async (env, failed = false, answer = () => new Response("ok")) => {
  const sent = [];
  lines.length = 0;
  console.log = (...a) => lines.push(a.join(" "));
  try { await beat({ SHARE_DB, SHARE_BUCKET: {}, ...env }, failed, async (u, i) => { sent.push(u); ok(i.redirect === "manual" && i.signal && !i.body && !i.headers, "a request with nothing in it, that ends"); return answer(sent.length); }, NOW); } finally { console.log = log; }
  ok(!lines.some((l) => l.includes("abcDEF")), "the address isn't in the log", lines);
  return sent;
};
const is = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), what, got);

is(await run({}), [], "no setting: nothing asked");
ok(asked === 0, "...and nothing counted");
is(await run({ DAILY_HEARTBEAT: ` ${TO}\n` }), [TO], "all well: one heartbeat");
is(await run({ DAILY_HEARTBEAT: TO }, true), [TO + "/fail"], "a part failed: said so");
for (const x of ["http" + TO.slice(5), TO + "/fail", TO + "?x=1", TO.replace("betterstack.com", "betterstack.com.example.org"), "https://example.org/", "on"]) {
  is(await run({ DAILY_HEARTBEAT: x }), [], `not the monitor's address, nothing asked: ${x.slice(0, 24)}`);
  is(lines, ['{"code":"daily_heartbeat_address_invalid"}'], "...and the log says so");
}
row("done", "admin", "done", 90 * 86400);
row("shares", "self", "files", 90 * 86400);
row("young", "admin", "files", LATE_S - 60);
is(await run({ DAILY_HEARTBEAT: TO }), [TO], "a deletion that ended, one of shares only, and one begun lately: all well");
for (const status of ["pending", "running", "files"]) {
  row("late", "admin", status, LATE_S + 60);
  is(await run({ DAILY_HEARTBEAT: TO }), [TO + "/fail"], `an account's deletion ${status} after more than three days: said so`);
  sql.run("DELETE FROM purges WHERE request_id = 'late'");
}
broken = true;
is(await run({ DAILY_HEARTBEAT: TO }), [TO + "/fail"], "the database can't be asked: said so");
broken = false;
for (const none of ["SHARE_DB", "SHARE_BUCKET"]) is(await run({ DAILY_HEARTBEAT: TO, [none]: undefined }), [TO + "/fail"], `no ${none}, so that no part did anything: said so`);
is(await run({ DAILY_HEARTBEAT: TO }, false, (n) => { if (n === 1) throw new Error("network"); return new Response("ok"); }), [TO, TO], "no answer: asked once more");
is(lines, [], "...and all is well then");
is(await run({ DAILY_HEARTBEAT: TO }, false, () => new Response("", { status: 500 })), [TO, TO], "refused twice: no third time");
is(lines, ['{"code":"daily_heartbeat_not_taken"}'], "...and the log says so");

// ---- the job around it
{
  const told = [], tell = async (_e, failed) => { told.push(failed); };
  let slow = false;
  await daily({}, [Promise.resolve(1), new Promise((r) => setTimeout(() => { slow = true; r(); }, 20))], async (e, failed) => { ok(slow, "told only once every part has settled"); await tell(e, failed); });
  is(told, [false], "all parts well");
  slow = false;
  const e = await daily({}, [Promise.reject(new Error("one")), new Promise((r) => setTimeout(() => { slow = true; r(); }, 20)), Promise.reject(new Error("three"))], tell).then(() => null, (x) => x);
  is(told, [false, true], "a part failed: the monitor is told");
  ok(slow && e instanceof AggregateError && e.errors.map((x) => x.message).join() === "one,three", "...the others ran to their end, and the run fails with each reason", String(e));
  // (sync's own job, its first request never answered: it stops at its deadline and says so in what it returns)
  told.length = 0;
  globalThis.__SAGEBRUSH_SYNC_TEST__ = true;
  const hangs = { prepare: () => ({ bind: () => ({ run: () => new Promise(() => {}) }) }) };
  const sync = await syncScheduled({ SYNC_ACCOUNT: {}, SHARE_BUCKET: {}, SHARE_DB: hangs, SYNC_TEST_PIN_MS: "1000" }, { deadlineMs: 25 });
  ok(sync.stopped === true, "sync's job stops at its deadline", sync);
  const well = await daily({}, [Promise.resolve(), Promise.resolve(sync), Promise.resolve()], tell).then(() => true, () => false);
  is(told, [true], "a part stopped at its deadline: the monitor is told that it failed");
  ok(well, "...and the run itself ends well, as before");
  // (payments' own job, which can't read its table)
  told.length = 0;
  const down = { prepare: () => { throw new Error("no table"); } };
  const pay = await daily({}, [Promise.resolve(), billingScheduled({ SHARE_DB: down, STRIPE_MODE: "test", STRIPE_KEY: "rk_test_" + "x".repeat(24), AUTH_ENV: "dev", FIRST_CENTS: "500", MONTH_CENTS: "1000", TRIAL_DAYS: "14", TRIAL_BYTES: "20000000000", PLAN_BYTES: "100000000000" })], tell).then(() => null, (x) => x);
  is(told, [true], "payments' job failed: the monitor is told");
  ok(pay instanceof AggregateError && pay.errors.map((x) => x.message).join() === "no table", "...and the run fails with its reason", String(pay));
  // (the site gives every daily job it knows to this one place)
  const site = readFileSync(new URL("./src/index.ts", import.meta.url), "utf8"), given = /await daily\(env as DailyEnv, \[(.*)\]\);/.exec(site)?.[1] ?? "";
  const known = [...site.matchAll(/^import \{([^}]*)\}/gm)].flatMap((m) => m[1].split(",").map((x) => x.trim())).filter((x) => /^(\w+S|s)cheduled$/.test(x));
  ok(known.length === 4 && known.every((x) => new RegExp(`(^|[ (])${x}\\(env as `).test(given)), "sharing's, sync's, the hosts' folders' and payments' jobs are all told of", { known, given });
}
console.log(`${count - bad}/${count} passed`);
process.exit(bad ? 1 : 0);
