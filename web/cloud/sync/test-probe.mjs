// ci: web-sync.10 order=70
// Tests for the DEV databaseSize probe (web/cloud/sync/dev-probe.ts,
// plan-sync-dev-dbsize-probe r3), in Miniflare with real Durable Objects
// (SQLite): the route's gate, the object's name, its sanitized environment,
// `busy`, the durable `used` refusal on a recreated instance, the clean-up
// chain when a fixture step or purge fails, the read-only check, the three
// fixtures through the route (each with its workerd process CPU and wall
// time), and the runner (web/cloud/sync/dev-dbsize-probe.mjs) end to end.
//
//   node web/cloud/sync/test-probe.mjs
import { readFileSync, readdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}
const TOKEN = "dev-probe-token";
const VERSION = "test-version-0001";
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const fixtureCode = execFileSync("bun", ["build", join(here, "size-fixture.mts"), "--format", "esm", "--target", "node"], { encoding: "utf8" });
const tmp = mkdtempSync(join(tmpdir(), "test-probe-"));
writeFileSync(join(tmp, "size-fixture.mjs"), fixtureCode);
const { SPECS, OWNER, evaluate, stepNames } = await import(join(tmp, "size-fixture.mjs"));

const base = { modules: true, script, compatibilityDate: "2026-10-01", durableObjects: { SYNC_DOC_PROBE: { className: "SyncDocProbe", useSQLite: true } } };
const preauth = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 100000, period: 60 } } });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [
    { ...base, name: "probe", bindings: { SHARE_DEV: "1", DEV_AUTH_TOKEN: TOKEN, CF_VERSION_METADATA: { id: VERSION } }, routes: ["probe.test/*"], ratelimits: preauth("2001") },
    // (the same Worker without SHARE_DEV: the route must be closed)
    { ...base, name: "nodev", bindings: { DEV_AUTH_TOKEN: TOKEN }, routes: ["nodev.test/*"], ratelimits: preauth("2002") },
    // (a tight pre-authentication limit: the route answers 404 past it)
    { ...base, name: "tight", bindings: { SHARE_DEV: "1", DEV_AUTH_TOKEN: TOKEN }, routes: ["tight.test/*"], ratelimits: { SYNC_PREAUTH: { namespace_id: "2003", simple: { limit: 1, period: 60 } } } },
    // (no object can be reached: the namespace is a string, so using it throws)
    { modules: true, script, compatibilityDate: "2026-10-01", name: "closed", bindings: { SHARE_DEV: "1", DEV_AUTH_TOKEN: TOKEN, SYNC_DOC_PROBE: "none", CF_VERSION_METADATA: { id: VERSION } }, routes: ["closed.test/*"], ratelimits: preauth("2004") },
  ],
}));
const url = await mf.ready;
const ns = await mf.getDurableObjectNamespace("SYNC_DOC_PROBE", "probe");
const sha = (s) => createHash("sha256").update(s).digest("hex");
const nameOf = (fixture, run) => {
  const owner_hash = sha("sagebrush-account\n" + OWNER);
  const doc = sha(`sagebrush-size-probe\n${fixture}\n${run}`).slice(0, 12);
  return { owner_hash, doc, name: `doc:${owner_hash}:${doc}` };
};
const stub = (fixture, run) => ns.get(ns.idFromName(nameOf(fixture, run).name));
let runs = 0;
const freshRun = () => (++runs).toString(16).padStart(16, "0");
let probe200 = 0, probeMiss = 0;
const post = async (host, body, init = {}) => {
  const res = await dispatch(mf, `https://${host}/api/sync/dev/size-probe`, { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body), ...init });
  const text = await res.text();
  // (G-3a: the probe's answer is typed and nosniff, as every product JSON body)
  if (res.status === 200) { probe200++; if (res.headers.get("x-content-type-options") !== "nosniff") probeMiss++; }
  return { status: res.status, text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};
const op = (o, fixture, run) => post("probe.test", { op: o, token: TOKEN, fixture, run });

// ---- the gate: 404 with an empty body for everything not allowed
{
  const good = { op: "check", token: TOKEN, fixture: "f2", run: freshRun() };
  const refused = async (what, r) => ok(r.status === 404 && r.text === "", `gate: ${what} answers 404 with an empty body (${r.status} ${r.text.slice(0, 80)})`);
  await refused("no token", await post("probe.test", { op: "check", fixture: "f2", run: good.run }));
  await refused("a wrong token", await post("probe.test", { ...good, token: TOKEN + "x" }));
  await refused("a token of another length", await post("probe.test", { ...good, token: "x" }));
  await refused("a prefix of the token", await post("probe.test", { ...good, token: TOKEN.slice(0, -1) }));
  await refused("an empty token", await post("probe.test", { ...good, token: "" }));
  await refused("SHARE_DEV unset", await post("nodev.test", good));
  await refused("an extra key", await post("probe.test", { ...good, extra: 1 }));
  await refused("a body over 1 KiB", await post("probe.test", JSON.stringify(good) + " ".repeat(1024)));
  await refused("not JSON", await post("probe.test", "{op: check"));
  await refused("the version with a wrong token", await post("probe.test", { ...good, op: "version", token: TOKEN + "x" }));
  await refused("the version with SHARE_DEV unset", await post("nodev.test", { ...good, op: "version" }));
  await refused("an unknown op", await post("probe.test", { ...good, op: "drop" }));
  // (a name SPECS doesn't have: f4 is a real fixture since 2b-2)
  await refused("an unknown fixture", await post("probe.test", { ...good, fixture: "f9" }));
  await refused("a malformed run id", await post("probe.test", { ...good, run: "ABC" }));
  await refused("a GET", await dispatch(mf, "https://probe.test/api/sync/dev/size-probe").then(async (r) => ({ status: r.status, text: await r.text() })));
  // (Miniflare counts a limit within a minute of the clock: begun with 10 s of one left or more)
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 10_000) await new Promise((r) => setTimeout(r, left + 50));
  const first = await post("tight.test", good), second = await post("tight.test", good);
  ok(first.status === 200 && second.status === 404 && second.text === "", `gate: past the pre-authentication limit, 404 (${first.status}, ${second.status})`);
  const r = await post("probe.test", good);
  ok(r.status === 200 && r.json?.version === VERSION && !r.text.includes(TOKEN), `gate: a well-formed check answers, with the version, and never the token (${r.text.slice(0, 200)})`);
}
// ---- the version op: the deployed version, and no object reached (in an environment where using the namespace throws)
{
  const run = freshRun();
  const v = await post("closed.test", { op: "version", token: TOKEN, fixture: "f2", run });
  ok(v.status === 200 && v.json?.version === VERSION && v.json.result === null && !v.text.includes(TOKEN), `version: answers the deployed version, without an object (${v.status} ${v.text.slice(0, 200)})`);
  const c = await post("closed.test", { op: "check", token: TOKEN, fixture: "f2", run }).catch((e) => ({ status: 500, text: String(e) }));
  ok(c.status !== 200, `version: (the control) any other op reaches the object there, and fails (${c.status})`);
}

// ---- the name: exactly SyncDoc.init's doc:<owner_hash>:<doc>, from (fixture, run) alone
{
  const run = freshRun();
  const r = await op("check", "f2", run);
  const want = nameOf("f2", run);
  ok(r.json?.name === want.name && /^doc:[0-9a-f]{64}:[0-9a-f]{12}$/.test(r.json.name), `name: doc:<owner_hash>:<hex12>, the same mapping as this test's (${r.json?.name})`);
  ok(want.owner_hash === sha("sagebrush-account\n" + OWNER), "name: the owner hash is the synthetic owner's accountHash");
}

// ---- the environment: none of the bindings SyncDoc could reach outside the object
{
  const env = await stub("f2", freshRun()).testEnv();
  const docSource = readFileSync(join(here, "doc.ts"), "utf8");
  const used = [...new Set([...docSource.matchAll(/this\.env\.([A-Z_]+)/g)].map((m) => m[1]))].sort();
  console.log("INFO doc.ts reads this.env." + used.join(", this.env.") + " (and SYNC_TEST_PIN_MS through testMode, SYNC_FENCE_SKEW_MS through skewMs)");
  ok(used.length > 0 && used.every((k) => !env.includes(k)), `env: none of doc.ts's outbound bindings (${used.join(", ")}) reaches the probe; it has: ${JSON.stringify(env)}`);
  ok(!env.includes("SYNC_TEST_PIN_MS") && env.every((k) => k === "SYNC_FENCE_SKEW_MS"), `env: only SYNC_FENCE_SKEW_MS at most, so test mode is off (${JSON.stringify(env)})`);
}

// ---- the read-only check: on a never-used object, it writes nothing
{
  const run = freshRun();
  const a = await op("check", "f2", run), b = await op("check", "f2", run);
  ok(a.json?.result?.tables?.length === 0 && a.json.result.alarm === null && Number.isFinite(a.json.result.databaseSize), `check: a fresh object has no tables and no alarm (${JSON.stringify(a.json?.result)})`);
  ok(b.json?.result?.databaseSize === a.json?.result?.databaseSize && b.json.result.tables.length === 0, "check: a second check sees the same size: the check wrote nothing");
  console.log(`INFO Miniflare's empty probe object: databaseSize ${a.json?.result?.databaseSize}, runtime tables ${JSON.stringify(a.json?.result?.runtime_tables)}`);
}

// ---- busy: a parked fixture holds the object; a duplicate run, a check and a cleanup each answer busy
{
  const run = freshRun(), s = stub("f2", run);
  await s.testPark({ on: true });
  const first = op("run", "f2", run);
  await new Promise((r) => setTimeout(r, 300));
  const dup = await op("run", "f2", run), chk = await op("check", "f2", run), cln = await op("cleanup", "f2", run);
  ok(dup.json?.result?.busy?.op === "run", `busy: a duplicate run answers busy (${JSON.stringify(dup.json?.result).slice(0, 120)})`);
  ok(chk.json?.result?.busy?.op === "run", "busy: a check answers busy");
  ok(cln.json?.result?.busy?.op === "run", "busy: a cleanup answers busy, and nothing is deleted under the fixture");
  await s.testPark({ on: false });
  const done = await first;
  const res = done.json?.result;
  ok(res?.record && res.error === null && evaluate(SPECS.f2, res.record).every((f) => f.ok), "busy: the parked fixture then completes, every predicate passing");
  ok(res?.cleanup?.length === 3 && res.cleanup.every((a) => a.ok) && res.after?.tables?.length === 0, "busy: and its clean-up empties the object");
  const after = await op("check", "f2", run);
  ok(after.json?.result?.tables?.length === 0 && after.json.result.alarm === null && after.json.result.databaseSize <= res?.baseline?.databaseSize, `busy: the check after it is empty (${JSON.stringify(after.json?.result)})`);
}

// ---- used: partial fixture storage, then a recreated instance: run is refused and writes nothing
{
  const run = freshRun(), at = nameOf("f2", run), s = stub("f2", run);
  const partial = await s.testPartial({ owner_hash: at.owner_hash, doc: at.doc });
  ok(partial?.made?.ok?.made === true && partial?.batch?.ok, `used: a partial fixture (init and a batch) under the probe's own name (${JSON.stringify(partial).slice(0, 200)})`);
  const before = await s.testInstance();
  await s.testProbeAbort().catch(() => {});
  const after = await stub("f2", run).testInstance();
  ok(after !== before, "used: the instance is recreated (a new instance id): no in-memory claim survives");
  // (the message that ends an epoch is refused on a probe's object too; only the fixtures' own code does it there)
  const msg = await stub("f2", run).clear({ account: OWNER, writer: "session:x", author: "person", device: "x", expect_head: { epoch: 1, seq: 1 }, root: { doc: at.doc, epoch: 2, patches: [], body: new Uint8Array() }, fgen: {}, pin_expires: Date.now() + 60_000 });
  ok(msg?.error?.code === "forbidden" && msg.error.detail?.why === "clear_off", `the message "clear" is refused on a probe's object (${JSON.stringify(msg)})`);
  const c0 = await op("check", "f2", run);
  const r = await op("run", "f2", run);
  const c1 = await op("check", "f2", run);
  ok(r.json?.result?.used === true, `used: a run on uncleared storage answers used (${JSON.stringify(r.json?.result).slice(0, 160)})`);
  ok(c0.json?.result?.tables?.length > 0 && JSON.stringify(c1.json?.result) === JSON.stringify(c0.json?.result), "used: and writes nothing (the same tables and size before and after)");
  const cl = await op("cleanup", "f2", run), c2 = await op("check", "f2", run);
  ok(cl.json?.result?.attempts?.every((a) => a.ok) && c2.json?.result?.tables?.length === 0 && c2.json.result.alarm === null, `used: a cleanup then empties it (${JSON.stringify(cl.json?.result)})`);
}

// ---- a fixture step that throws: the error is kept, the clean-up still runs
{
  const run = freshRun(), s = stub("f2", run);
  await s.testThrowAt({ n: 3 });
  const r = await op("run", "f2", run);
  const res = r.json?.result;
  ok(/failed on purpose/.test(res?.error ?? "") && res.record === null, `step failure: the record keeps the fixture's error (${res?.error})`);
  ok(res?.cleanup?.length === 3 && res.cleanup.every((a) => a.ok) && res.after?.tables?.length === 0, "step failure: every clean-up step still ran, and emptied the object");
}

// ---- purge fails: deleteAlarm and deleteAll are still attempted, each recorded
{
  const run = freshRun(), s = stub("f2", run);
  await s.testFailPurge({ on: true });
  const r = await op("run", "f2", run);
  const c = r.json?.result?.cleanup ?? [];
  ok(c.length === 3 && c[0].step === "purge" && !c[0].ok && /purge failed on purpose/.test(c[0].error) && c[1].ok && c[2].ok, `purge failure: purge's error is recorded, deleteAlarm and deleteAll still ran (${JSON.stringify(c)})`);
  const chk = await op("check", "f2", run);
  ok(chk.json?.result?.tables?.length === 0 && chk.json.result.alarm === null, "purge failure: the object is empty all the same");
  ok(r.json?.result?.record && evaluate(SPECS.f2, r.json.result.record).every((f) => f.ok), "purge failure: the measurement itself is kept, and passed");
}

// ---- the six fixtures through the route, each with its workerd process CPU and wall time
const CLK_TCK = Number(execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }).trim());
function workerdPid() {
  const kids = readdirSync("/proc").filter((p) => /^\d+$/.test(p)).filter((p) => {
    try {
      const st = readFileSync(`/proc/${p}/stat`, "utf8");
      const rest = st.slice(st.lastIndexOf(")") + 2).split(" ");
      return Number(rest[1]) === process.pid && readFileSync(`/proc/${p}/comm`, "utf8").trim() === "workerd";
    } catch {
      return false;
    }
  });
  return kids.length === 1 ? Number(kids[0]) : null;
}
function cpuTicks(pid) {
  const st = readFileSync(`/proc/${pid}/stat`, "utf8");
  const rest = st.slice(st.lastIndexOf(")") + 2).split(" ");
  // (fields 14 and 15 of proc(5), utime and stime: the 12th and 13th after the command)
  return { utime: Number(rest[11]), stime: Number(rest[12]) };
}
const pid = workerdPid();
ok(pid !== null && Number.isFinite(CLK_TCK) && CLK_TCK > 0, `cpu: the one workerd child process (${pid}), CLK_TCK ${CLK_TCK}`);
for (const fixture of ["f1", "f2", "f3", "f4", "f5", "f6"]) {
  const run = freshRun();
  const t0 = pid ? cpuTicks(pid) : null, w0 = performance.now();
  const r = await op("run", fixture, run);
  const wall = performance.now() - w0, t1 = pid ? cpuTicks(pid) : null;
  const res = r.json?.result;
  const findings = res?.record ? evaluate(SPECS[fixture], res.record) : [];
  for (const s of res?.record?.steps ?? []) console.log("PROBE " + JSON.stringify({ fixture, ...s }));
  for (const f of findings) ok(f.ok, `${fixture}: ${f.what}: ` + JSON.stringify(f.detail).slice(0, 300));
  ok(res?.record?.steps?.length === stepNames(SPECS[fixture]).length && res.error === null, `${fixture}: the whole fixture ran (${res?.error})`);
  ok(res?.baseline?.tables?.length === 0 && Number.isFinite(res.baseline.databaseSize), `${fixture}: the pre-init baseline (${JSON.stringify(res?.baseline)})`);
  ok(res?.cleanup?.every((a) => a.ok) && res.after?.tables?.length === 0, `${fixture}: the clean-up emptied it`);
  const chk = await op("check", fixture, run);
  ok(chk.json?.result?.tables?.length === 0 && chk.json.result.alarm === null && chk.json.result.databaseSize <= res?.baseline?.databaseSize, `${fixture}: the final check is empty, at most its baseline (${JSON.stringify(chk.json?.result)})`);
  if (t0 && t1) {
    const ticks = t1.utime + t1.stime - (t0.utime + t0.stime), cpu = ticks / CLK_TCK;
    console.log(`CPU ${fixture}: Miniflare workerd process CPU ${cpu.toFixed(2)} s (utime+stime ${t0.utime}+${t0.stime} -> ${t1.utime}+${t1.stime} ticks, CLK_TCK ${CLK_TCK}); wall ${(wall / 1000).toFixed(2)} s. Not deployed or billed CPU.`);
    ok(cpu <= 10, `${fixture}: within the plan's 10 s headroom gate (${cpu.toFixed(2)} s workerd process CPU)`);
  }
}

// ---- the runner end to end, against this Miniflare: PASS, a frozen record, the token nowhere in it
{
  const out = mkdtempSync(join(tmpdir(), "probe-runner-"));
  const env = { ...process.env, DEV_AUTH_TOKEN: TOKEN, EXPECT_VERSION: VERSION, PROBE_ORIGIN: url.origin, OUT_DIR: out, CLOUD_SHA: "a".repeat(40), CORE_SHA: "b".repeat(40) };
  const r = spawnSync(process.execPath, [join(here, "dev-dbsize-probe.mjs")], { env, encoding: "utf8", timeout: 900_000 });
  const files = readdirSync(out);
  const text = files.length === 1 ? readFileSync(join(out, files[0]), "utf8") : "";
  const rec = text ? JSON.parse(text) : null;
  ok(r.status === 0 && /^PASS/m.test(r.stdout) && rec?.evaluation?.pass === true, `runner: PASS against Miniflare (exit ${r.status}; ${r.stdout.split("\n").filter((l) => /PASS|FAIL/.test(l)).join(" ")} ${r.stderr.slice(0, 300)})`);
  ok(rec && Object.keys(rec.runs).join() === "f1,f2,f3,f4,f5,f6" && rec.requests.filter((q) => q.op === "run").length === 6 && rec.requests.filter((q) => q.op === "check").length === 6, "runner: one run and one check per fixture, under the ids it recorded first");
  ok(text && !text.includes(TOKEN) && !r.stdout.includes(TOKEN) && !r.stderr.includes(TOKEN), "runner: the token is in neither the record nor the output");
  ok(rec?.wait?.agreed === true && rec.wait.answers.length === 5, `runner: the expected version answered 5 times in a row before the first fixture (${JSON.stringify(rec?.wait)?.slice(0, 200)})`);
  // (the record is frozen: its mode is read-only)
  ok(files.length === 1 && (spawnSync("stat", ["-c", "%a", join(out, files[0])], { encoding: "utf8" }).stdout.trim() === "444"), "runner: the record is frozen (0444)");
  // (a wrong expected version is a FAIL, never a PASS)
  const out2 = mkdtempSync(join(tmpdir(), "probe-runner-"));
  const r2 = spawnSync(process.execPath, [join(here, "dev-dbsize-probe.mjs")], { env: { ...env, OUT_DIR: out2, EXPECT_VERSION: "another-version", WAIT_MS: "300", WAIT_POLL_MS: "50" }, encoding: "utf8", timeout: 900_000 });
  ok(r2.status === 1 && /^FAIL/m.test(r2.stdout), `runner: a mixed or wrong deployment version is a FAIL (exit ${r2.status})`);
}

// ---- the purge canary (2b-5): an object with more rows than one page, purged, then deleted by its own alarm's pages
{
  const run = freshRun();
  const c = await op("purge-canary", "f2", run);
  const r = c.json?.result;
  ok(c.status === 200 && r?.claimed === 1500 && r.rows > 1000 && r.purge?.ok?.state === "deleting" && r.error === null, "purge canary: made with 1,500 clients rows, purged: deleting (" + JSON.stringify(r).slice(0, 200) + ")");
  let p = null;
  const rows = new Set();
  for (let i = 0; i < 200; i++) {
    p = (await op("purge-poll", "f2", run)).json?.result;
    if (p?.purging) rows.add(p.rows);
    if (p && p.tables.length === 0 && p.alarm === null) break;
    await new Promise((res) => setTimeout(res, 50));
  }
  ok(p?.tables?.length === 0 && p.alarm === null, "purge canary: in the end the object is empty, with no alarm (" + JSON.stringify(p).slice(0, 200) + ")");
  ok(p?.pages?.length >= 2 && p.pages[0].before > 1000 && p.pages[0].after > 0 && p.pages.at(-1).storage === false, "purge canary: its alarm deleted it in 2 pages or more, the last one's storage gone (" + JSON.stringify(p?.pages) + ")");
}

// G-3a: the probe's 200 is nosniff (plan r4, C-P)
if (probeMiss) console.log("G3A-MISS probe 200");
console.log(`G3A-COUNTS probe:200=${probe200}`);
ok(probe200 >= 1 && probeMiss === 0, `G-3a: every probe 200 is nosniff (${probe200} checked, ${probeMiss} missing)`);
await mf.dispose();
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
