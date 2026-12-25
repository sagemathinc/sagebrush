#!/usr/bin/env node
// The DEV databaseSize probe's runner (plan-sync-dev-dbsize-probe r3 §4, §6):
// the fixtures of web/cloud/sync/size-fixture.mts (f1-f4), each run once in a fresh
// probe object on the DEV deployment, each object then checked empty; the raw
// record kept, frozen, whether it passes or fails.
//
//   DEV_AUTH_TOKEN=… EXPECT_VERSION=<the deployment's version id> CLOUD_SHA=… CORE_SHA=… \
//     node web/cloud/sync/dev-dbsize-probe.mjs
//
// Run by whoever holds DEV's token, from a managed job, after the DEV deploy of
// the reviewed commit.  The token is read from the environment only, sent only
// in request bodies, and never printed or recorded.  PROBE_ORIGIN (default
// https://dev.sagebrush.space) and OUT_DIR (default probe-out)
// are for tests.
//
// A new version takes a while to answer everywhere: before the first fixture the
// runner asks which version answers (op `version`, which reaches no object) until
// AGREE answers in a row are EXPECT_VERSION's, for a minute at most.  The wait
// only delays: past it the fixtures run all the same, and the finding that every
// answer carried the expected version decides.
//
// Once-ever use is this runner's guarantee (r3 §3): it writes the record, with
// each fixture's fresh run id, before any request; sends exactly one run per
// id and never retries it; checks every allocated object in a finally (a
// cleanup first if the run's outcome is unknown or its clean-up failed); and
// never replaces a failed or ambiguous result.  Exit 0 only on PASS.
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SPECS, evaluate } from "./size-fixture.mts";

const PATH = "/api/sync/dev/size-probe";
const RUN_DEADLINE_MS = 300_000;
const SMALL_DEADLINE_MS = 60_000;
// (the wait for the new version: every WAIT_POLL_MS, WAIT_MS at most, a last request cut off there; the route takes 60 a
//  minute from one address, and the fixtures' own and the purge canary's come right after: test-probe-runner.mjs adds them up.  WAIT_MS and WAIT_POLL_MS in the environment are for tests)
const AGREE = 5, WAIT_MS = Number(process.env.WAIT_MS ?? 60_000), WAIT_POLL_MS = Number(process.env.WAIT_POLL_MS ?? 3000), WAIT_DEADLINE_MS = 10_000;
const token = process.env.DEV_AUTH_TOKEN ?? "";
const origin = process.env.PROBE_ORIGIN ?? "https://dev.sagebrush.space";
const expectVersion = process.env.EXPECT_VERSION ?? "";
const cloudSha = process.env.CLOUD_SHA ?? "";
const coreSha = process.env.CORE_SHA ?? "";
const outDir = process.env.OUT_DIR ?? "probe-out";
if (!token || !expectVersion || !/^[0-9a-f]{40}$/.test(cloudSha) || !/^[0-9a-f]{40}$/.test(coreSha)) {
  console.error("needs DEV_AUTH_TOKEN, EXPECT_VERSION, and CLOUD_SHA and CORE_SHA (40 hex digits each) in the environment");
  process.exit(2);
}
const driver = createHash("sha256").update(JSON.stringify(SPECS)).digest("hex");
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `dev-dbsize-probe-${cloudSha.slice(0, 8)}-${stamp}.json`);
if (existsSync(file)) {
  console.error(`${file} exists`);
  process.exit(2);
}
const fixtures = Object.keys(SPECS);
const record = {
  plan: "plan-sync-dev-dbsize-probe-r3.md",
  origin,
  cloud_sha: cloudSha,
  core_sha: coreSha,
  expect_version: expectVersion,
  driver,
  started: new Date().toISOString(),
  // (persisted before any request: every object this run allocates)
  runs: Object.fromEntries(fixtures.map((f) => [f, randomBytes(8).toString("hex")])),
  // (the wait's answers, apart from the fixtures' requests: an old version's answer here is no failure)
  wait: { agreed: false, answers: [] },
  requests: [],
  evaluation: null,
};
const save = () => writeFileSync(file, JSON.stringify(record, null, 1) + "\n");
save();

/** One request: its status, raw body and parse, wall time, or its transport error.  Never retried. */
async function send(op, fixture, deadline, headers = {}) {
  const r = { op, fixture, run: record.runs[fixture], at: new Date().toISOString() };
  const t0 = performance.now();
  try {
    const res = await fetch(origin + PATH, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ op, token, fixture, run: r.run }),
      signal: AbortSignal.timeout(deadline),
    });
    r.status = res.status;
    r.raw = await res.text();
    try {
      r.json = JSON.parse(r.raw);
    } catch (e) {
      r.parse_error = String(e?.message ?? e);
    }
  } catch (e) {
    r.transport_error = String(e?.name ?? "") + ": " + String(e?.message ?? e);
  }
  r.wall_ms = Math.round(performance.now() - t0);
  return r;
}
/** A fixture's request, kept in the record. */
async function call(op, fixture, deadline) {
  const r = await send(op, fixture, deadline);
  record.requests.push(r);
  save();
  return r;
}

/** Wait until AGREE answers in a row are the expected version's, each on a connection of its own; at most WAIT_MS. */
async function waitForVersion() {
  const t0 = performance.now(), answers = record.wait.answers;
  for (let row = 0; ; await new Promise((r) => setTimeout(r, WAIT_POLL_MS))) {
    const left = Math.max(1, Math.floor(WAIT_MS - (performance.now() - t0)));
    const r = await send("version", fixtures[0], Math.min(WAIT_DEADLINE_MS, left), { connection: "close" });
    const version = r.status === 200 ? r.json?.version ?? null : null;
    answers.push({ at: r.at, wall_ms: r.wall_ms, status: r.status ?? null, version, ...(r.transport_error ? { transport_error: r.transport_error } : {}) });
    row = version === expectVersion ? row + 1 : 0;
    record.wait.agreed = row >= AGREE;
    record.wait.ms = Math.round(performance.now() - t0);
    save();
    if (record.wait.agreed || record.wait.ms + WAIT_POLL_MS >= WAIT_MS) return;
  }
}
await waitForVersion();
console.log(record.wait.agreed ? `version ${expectVersion} answers (${record.wait.answers.length} requests, ${record.wait.ms} ms)`
  : `version ${expectVersion} didn't answer ${AGREE} times in a row in ${record.wait.ms} ms (${record.wait.answers.length} requests): the fixtures run, and their answers' versions decide`);

for (const f of fixtures) {
  let run = null;
  try {
    run = await call("run", f, RUN_DEADLINE_MS);
  } finally {
    const res = run?.json?.result;
    const cleanOk = Array.isArray(res?.cleanup) && res.cleanup.length > 0 && res.cleanup.every((a) => a?.ok === true);
    // (an unknown outcome, or a clean-up that didn't finish: the bounded clean-up of the same object first)
    if (!run || run.status !== 200 || !res || !cleanOk) await call("cleanup", f, SMALL_DEADLINE_MS);
    await call("check", f, SMALL_DEADLINE_MS);
  }
}

// ---- the evaluation (r3 §0): every predicate, each reported; the first failure named.  A missing or malformed
// field is a named failed finding; any other error in evaluating is one too: the record is always finished, frozen
// and hashed, and the exit is nonzero unless everything passed
const findings = [];
const add = (what, ok, detail) => findings.push({ what, ok: !!ok, ...(detail === undefined ? {} : { detail }) });
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const arr = (x) => Array.isArray(x);
const versions = new Set();
function evaluateFixture(f) {
  const reqs = record.requests.filter((r) => r.fixture === f);
  const runs = reqs.filter((r) => r.op === "run");
  const checks = reqs.filter((r) => r.op === "check");
  add(`${f}: exactly one run was sent`, runs.length === 1, runs.length);
  const run = runs[0];
  const ok200 = (r) => !!r && r.status === 200 && obj(r.json) && !r.transport_error && !r.parse_error;
  add(`${f}: the run answered 200 with JSON`, ok200(run), run && { status: run.status, transport_error: run.transport_error, parse_error: run.parse_error });
  for (const r of reqs) if (ok200(r)) versions.add(r.json.version), add(`${f}: ${r.op}: the driver is this runner's`, r.json.driver === driver, r.json.driver);
  add(`${f}: every request's wall time is finite`, reqs.length > 0 && reqs.every((r) => fin(r.wall_ms)));
  const res = ok200(run) && obj(run.json.result) ? run.json.result : null;
  add(`${f}: the run answered a result object`, !!res, run?.json?.result);
  add(`${f}: the run wasn't refused (busy or used)`, !!res && !("busy" in res) && !("used" in res), res && (res.busy ?? res.used));
  add(`${f}: the fixture ran without an error`, !!res && res.error === null && obj(res.record), res?.error);
  for (const x of res ? evaluate(SPECS[f], res.record) : [{ what: "the fixture's record", ok: false }]) add(`${f}: ${x.what}`, x.ok, x.ok ? undefined : x.detail);
  const cleanup = res && arr(res.cleanup) ? res.cleanup : null;
  add(`${f}: every clean-up attempt succeeded`, !!cleanup && cleanup.length === 3 && cleanup.every((a) => obj(a) && a.ok === true), res?.cleanup);
  const base = res && obj(res.baseline) && arr(res.baseline.tables) && fin(res.baseline.databaseSize) ? res.baseline : null;
  add(`${f}: the baseline was read before any write`, !!base && base.tables.length === 0, res?.baseline);
  add(`${f}: no fixture table after the clean-up`, !!res && obj(res.after) && arr(res.after.tables) && res.after.tables.length === 0, res?.after);
  const check = checks.at(-1);
  const c = ok200(check) && obj(check.json.result) ? check.json.result : null;
  add(`${f}: the final check answered`, checks.length >= 1 && !!c && !("busy" in c), check && { status: check.status, transport_error: check.transport_error, parse_error: check.parse_error });
  add(`${f}: the final check: no fixture tables, no alarm`, !!c && arr(c.tables) && c.tables.length === 0 && c.alarm === null, c);
  // (only the object's own baseline counts: another's could document the clean-up, never pass a fixture)
  add(`${f}: the final check: databaseSize at most its own pre-init baseline`, !!c && !!base && fin(c.databaseSize) && c.databaseSize <= base.databaseSize, c && { databaseSize: c.databaseSize, baseline: res?.baseline?.databaseSize });
}
try {
  for (const f of fixtures) {
    try {
      evaluateFixture(f);
    } catch (e) {
      add(`${f}: evaluating the fixture failed`, false, String(e?.stack ?? e).slice(0, 500));
    }
  }
  add("every response carries the expected deployment version", versions.size === 1 && versions.has(expectVersion), [...versions]);
} catch (e) {
  add("evaluating the record failed", false, String(e?.stack ?? e).slice(0, 500));
} finally {
  const failed = findings.filter((x) => !x.ok);
  record.evaluation = { pass: findings.length > 0 && failed.length === 0, failures: failed.length, first_failure: failed[0] ?? null, findings };
  record.finished = new Date().toISOString();
  save();
  chmodSync(file, 0o444);
}
const sha = createHash("sha256").update(readFileSync(file)).digest("hex");
for (const f of fixtures) {
  const steps = record.requests.find((r) => r.op === "run" && r.fixture === f)?.json?.result?.record?.steps;
  for (const s of arr(steps) ? steps : []) if (obj(s)) console.log(`${f} ${s.schema} ${s.step}: ${s.databaseSize} / ${s.do_bytes} = ${s.ratio}`);
}
const failed = findings.filter((x) => !x.ok);
console.log(`${record.evaluation.pass ? "PASS" : "FAIL"} (${failed.length} of ${findings.length} findings failed${failed[0] ? `; first: ${failed[0].what}` : ""})`);
console.log(`record: ${file}`);
console.log(`sha256: ${sha}`);
process.exit(record.evaluation.pass ? 0 : 1);
