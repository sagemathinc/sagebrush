// ci: web-sync.11 order=44
// DEV's state around a deploy and the recovery (dev-state.mjs), the engine's presence before it (engine-check.mjs),
// and the one auto-dev issue (issue.mjs), on a fake Cloudflare API and a fake site: no network, no credential.
//   node --test web/cloud/deploy/test-dev-state.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync as wfs } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cfApi, siteState, prior, after, verify, VERIFY_WAIT_MS, VERIFY_POLL_MS, recover, settle, within, runSmoke, parseStamp, sameStamp, artifactStamp, reportedVersion, DEV_SECRETS, SITE, WORKER } from "./dev-state.mjs";
import { engineProblems } from "./engine-check.mjs";
import { note, noteText, LABEL } from "./issue.mjs";
import { attemptPayload, start as startAttempt, finish as finishAttempt } from "./attempt.mjs";
import { haltOf, baselineOf, readFloors } from "./gates.mjs";
import { failurePayload } from "./payload.mjs";
import { makeManifest } from "./artifact.mjs";

const V0 = "00000000-0000-4000-8000-000000000000", V1 = "11111111-1111-4111-8111-111111111111", V2 = "22222222-2222-4222-8222-222222222222";
const CORE0 = "a".repeat(40), CORE1 = "b".repeat(40), ACCT = "c".repeat(32);
const MSG = "auto-dev run 77 attempt 1";
const T0 = "2026-11-21T20:00:00.000Z", T1 = "2026-11-21T21:40:12.345Z";

// ---- a fake Cloudflare: the Worker's deployments (newest by created_on, in any order, each with its annotations),
// rollbacks, secret names
function fakeCf({ active = V0, names = DEV_SECRETS, fail = {}, split = false } = {}) {
  const state = { active, deployments: [{ id: "d0", created_on: "2026-11-21T10:00:00Z", versions: [{ version_id: active, percentage: 100 }], annotations: {} }], posts: [] };
  const at = () => new Date(Date.parse("2026-11-21T10:00:00Z") + state.deployments.length * 60000).toISOString();
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url), m = init.method ?? "GET";
    assert.equal(init.headers.authorization, "Bearer tok");
    assert.ok(u.pathname.startsWith(`/client/v4/accounts/${ACCT}/workers/scripts/${WORKER}/`), u.pathname);
    const part = u.pathname.split("/").at(-1);
    const json = (status, result) => ({ status, json: async () => ({ success: status === 200, result }) });
    if (fail[`${m} ${part}`]) return json(fail[`${m} ${part}`], null);
    if (m === "GET" && part === "deployments") {
      const ds = [...state.deployments].reverse();
      if (split) ds[0] = { ...ds[0], created_on: "2099-01-01T00:00:00Z", versions: [{ version_id: V1, percentage: 50 }, { version_id: V0, percentage: 50 }] };
      return json(200, { deployments: ds });
    }
    if (m === "POST" && part === "deployments") {
      const b = JSON.parse(init.body);
      state.posts.push(b);
      state.active = b.versions[0].version_id;
      state.deployments.push({ id: `d${state.deployments.length}`, created_on: at(), versions: b.versions, annotations: {} });
      return json(200, {});
    }
    if (m === "GET" && part === "secrets") return json(200, names.map((name) => ({ name, type: "secret_text" })));
    return json(404, null);
  };
  // (a deploy: by this run, with its message; or by anyone else, without it)
  const deploy = (v, message) => { state.active = v; state.deployments.push({ id: `d${state.deployments.length}`, created_on: at(), versions: [{ version_id: v, percentage: 100 }], annotations: message ? { "workers/message": message } : {} }); };
  return { cf: cfApi({ token: "tok", account: ACCT, fetchImpl }), state, deploy };
}

// ---- a fake site: the floors (served n) and the stamp, by the active version
function fakeSite(byVersion, cfState) {
  return async (url) => {
    const u = new URL(String(url));
    assert.equal(u.origin, SITE);
    const s = byVersion[cfState.active];
    if (u.pathname === "/api/client-floor") return new Response(JSON.stringify({ compat: 0, reload: 0, reload_effective: 0, served: s.n }), { status: 200 });
    if (u.pathname === "/api/version") return s.stamp === false ? new Response("no", { status: 404 }) : new Response(JSON.stringify(s.body ?? { core: s.core, n: s.n, built: s.built }), { status: 200 });
    return new Response("?", { status: 404 });
  };
}
const SITES = { [V0]: { n: 37, core: CORE0, built: T0 }, [V1]: { n: 38, core: CORE1, built: T1 }, [V2]: { n: 99, core: "e".repeat(40), built: T1 } };
const STAMP0 = { core: CORE0, n: 37, built: T0 }, STAMP1 = { core: CORE1, n: 38, built: T1 };
const decision = (b = {}, d = {}) => ({ deploy: { versionRoute: true, baseline: { cloud: "f".repeat(40), core: CORE0, n: 37, worker_version: V0, stamp: true, ...b }, ...d } });

test("cfApi: the newest deployment's one version at 100%; a split or a failed call refuses; the token is never in a message", async () => {
  const { cf } = fakeCf();
  assert.equal(await cf.activeVersion(), V0);
  await assert.rejects(fakeCf({ split: true }).cf.activeVersion(), /isn't one version at 100%/);
  await assert.rejects(fakeCf({ fail: { "GET deployments": 403 } }).cf.activeVersion(), (e) => /403/.test(e.message) && !/tok/.test(e.message));
  assert.throws(() => cfApi({ token: "", account: ACCT }), /needed/);
  assert.throws(() => cfApi({ token: "t", account: "x" }), /32 hex/);
  await assert.rejects(fakeCf().cf.rollbackTo("not-a-uuid"), /not a version id/);
});

test("stamp (T1): exactly {core, n, built}; built missing, null or malformed refused; equality is all three", () => {
  assert.deepEqual(parseStamp(STAMP1), STAMP1);
  for (const bad of [{ core: CORE1, n: 38 }, { ...STAMP1, built: null }, { ...STAMP1, built: "2026-11-21" }, { ...STAMP1, built: "2026-13-45T99:99:99.999Z" }, { ...STAMP1, n: 0 }, { ...STAMP1, n: "38" }, { ...STAMP1, x: 1 }, null, [STAMP1]]) assert.equal(parseStamp(bad), null, JSON.stringify(bad));
  assert.ok(sameStamp(STAMP1, { ...STAMP1 }));
  for (const other of [{ ...STAMP1, built: T0 }, { ...STAMP1, n: 39 }, { ...STAMP1, core: CORE0 }]) assert.equal(sameStamp(STAMP1, other), false);
});

test("prior: the baseline's version, served n and stamp (core and n) pass; anything else is DEV not being the baseline", async () => {
  const w = fakeCf();
  const fetchImpl = fakeSite(SITES, w.state);
  assert.deepEqual(await prior({ decision: decision(), cf: w.cf, fetchImpl }), { version: V0, served: 37, stamp: STAMP0 });
  await assert.rejects(prior({ decision: decision({ worker_version: V2 }), cf: w.cf, fetchImpl }), /DEV isn't the baseline \(version/);
  await assert.rejects(prior({ decision: decision({ n: 36 }), cf: w.cf, fetchImpl }), /served n37, the baseline's n36/);
  await assert.rejects(prior({ decision: decision({ core: CORE1 }), cf: w.cf, fetchImpl }), /stamp core/);
  await assert.rejects(prior({ decision: decision(), cf: w.cf, fetchImpl: fakeSite({ [V0]: { ...SITES[V0], body: { core: CORE0, n: 99, built: T0 } } }, w.state) }), /stamp n99/);
  await assert.rejects(prior({ decision: decision(), cf: w.cf, fetchImpl: fakeSite({ [V0]: { ...SITES[V0], body: { core: CORE0, n: 37, built: null } } }, w.state) }), /isn't \{core, n, built\}/, "a malformed stamp is never 'no stamp'");
  assert.equal((await prior({ decision: decision({ worker_version: null, stamp: false }), cf: w.cf, fetchImpl })).version, V0);
  await assert.rejects(prior({ decision: { deploy: {} }, cf: w.cf, fetchImpl }), /no baseline/);
});

test("prior, ack_version (this run's decision.deploy.ack_version): the exact live id stands in for the baseline's only while DEV serves the baseline's n and stamp", async () => {
  const w = fakeCf();
  const fetchImpl = fakeSite(SITES, w.state);
  // (the baseline recorded V2; a person set a secret by hand, so V0, the same code, is live)
  const stale = { worker_version: V2 };
  await assert.rejects(prior({ decision: decision(stale), cf: w.cf, fetchImpl }), /version .*, the baseline's/, "without the ack: refused as before");
  // (3) recorded: the run log and the step summary name the acked id, the baseline's id, and that only the id differs
  const summary = join(mkdtempSync(join(tmpdir(), "ack-")), "summary.md");
  wfs(summary, "");
  const logged = [];
  const { log } = console;
  const saved = process.env.GITHUB_STEP_SUMMARY;
  process.env.GITHUB_STEP_SUMMARY = summary;
  console.log = (...a) => logged.push(a.join(" "));
  let ok;
  try {
    ok = await prior({ decision: decision(stale, { ack_version: V0 }), cf: w.cf, fetchImpl });
  } finally {
    console.log = log;
    if (saved === undefined) delete process.env.GITHUB_STEP_SUMMARY;
    else process.env.GITHUB_STEP_SUMMARY = saved;
  }
  assert.deepEqual(ok, { version: V0, served: 37, stamp: STAMP0, acked_version: V0 });
  const recorded = new RegExp(`the live version ${V0} is acked by this run's ack_version in place of the baseline's ${V2}; only the version id differs`);
  assert.equal(logged.filter((l) => recorded.test(l)).length, 1, "the run log");
  const lines = readFileSync(summary, "utf8").split("\n").filter(Boolean);
  assert.equal(lines.length, 1, "the step summary: one line");
  assert.match(lines[0], recorded, "the step summary");
  // (1) exact only, compared with the live id
  for (const bad of [V0.slice(0, 8), V0.replace(/0$/, "A"), `${V0} `, "*"]) await assert.rejects(prior({ decision: decision(stale, { ack_version: bad }), cf: w.cf, fetchImpl }), /ack_version isn't a full version id/, bad);
  await assert.rejects(prior({ decision: decision(stale, { ack_version: V1 }), cf: w.cf, fetchImpl }), new RegExp(`ack_version ${V1} isn't the live version ${V0}`));
  // (2) served n, stamp core and stamp n must all be the baseline's
  await assert.rejects(prior({ decision: decision({ ...stale, n: 36 }, { ack_version: V0 }), cf: w.cf, fetchImpl }), /served n37, the baseline's n36/);
  await assert.rejects(prior({ decision: decision({ ...stale, core: CORE1 }, { ack_version: V0 }), cf: w.cf, fetchImpl }), /stamp core/);
  await assert.rejects(prior({ decision: decision(stale, { ack_version: V0 }), cf: w.cf, fetchImpl: fakeSite({ [V0]: { ...SITES[V0], body: { core: CORE0, n: 99, built: T0 } } }, w.state) }), /stamp n99/);
  await assert.rejects(prior({ decision: decision({ ...stale, stamp: false }, { ack_version: V0 }), cf: w.cf, fetchImpl: fakeSite({ [V0]: { ...SITES[V0], stamp: false } }, w.state) }), /ack_version needs DEV's stamp/);
  await assert.rejects(prior({ decision: decision({ ...stale, n: null }, { ack_version: V0 }), cf: w.cf, fetchImpl }), /ack_version needs the baseline's n/);
  // (an ack of the baseline's own live id: nothing to stand in for, the same checks pass, and the record says nothing differs)
  wfs(summary, "");
  process.env.GITHUB_STEP_SUMMARY = summary;
  console.log = () => {};
  let own;
  try {
    own = await prior({ decision: decision({ worker_version: V0 }, { ack_version: V0 }), cf: w.cf, fetchImpl });
  } finally {
    console.log = log;
    if (saved === undefined) delete process.env.GITHUB_STEP_SUMMARY;
    else process.env.GITHUB_STEP_SUMMARY = saved;
  }
  assert.equal(own.acked_version, V0);
  const ownLine = readFileSync(summary, "utf8");
  assert.match(ownLine, new RegExp(`the live version ${V0} is acked by this run's ack_version and is the baseline's own: nothing differs`));
  assert.doesNotMatch(ownLine, /only the version id differs/);
});

test("prior, adopt_run (this run's decision.deploy.adoption): the live version is the adopted run's own, serving its n and a stamp with its core; else refused", async () => {
  // (plan.mjs adoptionFor's facts; the baseline stays the real one, here V0's, which the adoption check never consults)
  const AD = { run_id: "77", run_attempt: "1", message: MSG, cloud: "1".repeat(40), core: CORE1, outcome: "rollback failed", n: 38, version: V1, version_from: "log" };
  const adopted = (a = {}) => decision({}, { adoption: { ...AD, ...a } });
  const live = (...ds) => { const w = fakeCf(); for (const [v, m] of ds) w.deploy(v, m); return { cf: w.cf, fetchImpl: fakeSite(SITES, w.state) }; };
  // (a classic upload: no deployment carries the message, the version is the one the run itself recorded)
  for (const w of [live([V1]), live([V1, MSG])]) assert.deepEqual(await prior({ decision: adopted(), cf: w.cf, fetchImpl: w.fetchImpl }), { version: V1, served: 38, stamp: STAMP1 });
  const refused = async (w, d, re) => assert.rejects(prior({ decision: d, cf: w.cf, fetchImpl: w.fetchImpl }), (e) => re.test(e.message) && /DEV isn't run 77's adopted deploy .*this workflow never overwrites what it didn't make/.test(e.message), String(re));
  // (another version live: the prior one, a person's, or one deployed with another run's message)
  await refused(live(), adopted(), /version 0000.*, not run 77's 1111/);
  await refused(live([V1], [V2]), adopted(), /version 2222.*, not run 77's 1111/);
  await refused(live([V2, "auto-dev run 78 attempt 1"]), adopted(), /not run 77's/);
  // (the run's message on another version than the live one: refused, as `after` refuses)
  await refused(live([V2, MSG], [V1]), adopted(), /the deployment carrying "auto-dev run 77 attempt 1" is 2222.*, not the live 1111/);
  await refused(live([V2, MSG], [V1, MSG]), adopted(), /cross-check against run 77's message failed: 2 deployments carry/);
  // (served n, the stamp's core or n, or no stamp)
  const ok = live([V1]);
  await refused(ok, adopted({ n: 39 }), /served n38, run 77's n39/);
  await refused(ok, adopted({ core: CORE0 }), /stamp core bbbbbbbb n38, run 77's aaaaaaaa n38/);
  const w = fakeCf(); w.deploy(V1);
  await refused({ cf: w.cf, fetchImpl: fakeSite({ ...SITES, [V1]: { ...SITES[V1], stamp: false } }, w.state) }, adopted(), /no stamp: an adopted version is identified by its stamp too/);
  await refused({ cf: w.cf, fetchImpl: fakeSite({ ...SITES, [V1]: { ...SITES[V1], body: { core: CORE1, n: 99, built: T1 } } }, w.state) }, adopted(), /stamp core bbbbbbbb n99/);
  for (const bad of [{ version: null }, { version: "x" }, { n: null }, { core: "x" }, { message: "x" }]) await refused(ok, adopted(bad), /the adoption isn't \{version, n, core, message\}/);
  // (without the adoption, the baseline check exactly as before: V1 live isn't V0's baseline)
  await assert.rejects(prior({ decision: decision(), cf: ok.cf, fetchImpl: ok.fetchImpl }), /DEV isn't the baseline \(version 1111/);
});

test("prior (finding 1): the adopting deploy's success record, audit note and all, is the next baseline as any other: an ordinary deploy over it passes prior", async () => {
  const BOT = "github-actions[bot]", C = "1".repeat(40);
  // (the record the adopting run wrote (payload.mjs successPayload's shape), over the adopted run's records and the seed)
  const rec = { cloud: C, core: CORE1, n: 38, engine: "0123456789abcdef0123", worker_version: V1, stamp: true, migrations_applied: [], run_id: "78", manifest_sha256: "0".repeat(64), adopted_run: "77", state: "success", creator: BOT };
  const seed = { cloud: "3".repeat(40), core: CORE0, n: 37, state: "success", seed: true, creator: "wstein-agents", migrations_applied: [] };
  const base = baselineOf([rec, { attempt: true, run_id: "77", state: "failure", creator: BOT }, seed]);
  assert.equal(base, rec);
  // (the next cycle's decision, its baseline as plan.mjs builds it, with no adopt_run: no adoption in it)
  const d = { deploy: { versionRoute: true, baseline: { cloud: base.cloud, core: base.core, seed: !!base.seed, n: base.n, worker_version: base.worker_version, stamp: base.stamp === true } } };
  const w = fakeCf(); w.deploy(V1, "auto-dev run 78 attempt 1");
  assert.deepEqual(await prior({ decision: d, cf: w.cf, fetchImpl: fakeSite(SITES, w.state) }), { version: V1, served: 38, stamp: STAMP1 });
  // (a record's audit note never turns the adoption check on, even copied into the baseline)
  assert.deepEqual(await prior({ decision: { deploy: { ...d.deploy, baseline: { ...d.deploy.baseline, adopted_run: "77", adopted: { run_id: "77" } } } }, cf: w.cf, fetchImpl: fakeSite(SITES, w.state) }), { version: V1, served: 38, stamp: STAMP1 });
});

const LOG = (v) => `Uploaded sagebrush-site-dev (3.2 sec)\nDeployed sagebrush-site-dev triggers (0.4 sec)\nCurrent Version ID: ${v}\n`;
test("after (H1): ours is only the version id this run's own cf deploy reported; the message annotation is a cross-check, never the proof", async () => {
  const P = { version: V0 };
  // (reported and live, no annotation: the DEV site's classic upload path may carry none)
  const w = fakeCf();
  w.deploy(V1);
  assert.deepEqual(await after({ priorState: P, cf: w.cf, message: MSG, deployLog: LOG(V1) }), { deployed: "true", ours: V1, live: V1, message: MSG, annotated: null });
  // (reported and annotated alike: the same)
  const a = fakeCf();
  a.deploy(V1, MSG);
  assert.equal((await after({ priorState: P, cf: a.cf, message: MSG, deployLog: LOG(V1) })).ours, V1);
  // (an external version live first, and this run's log reports nothing: never ours)
  const x = fakeCf();
  x.deploy(V2);
  for (const log of ["", "Uploaded sagebrush-site-dev\nerror: timed out\n", "Current Version ID: undefined\n", LOG(V1) + LOG(V2), "Current Version ID: ABCDEF01-2345-4678-89AB-CDEF01234567\n"]) {
    const r = await after({ priorState: P, cf: x.cf, message: MSG, deployLog: log });
    assert.deepEqual([r.ours, r.live, r.deployed], [null, V2, "unknown"], JSON.stringify(log));
  }
  // (reported V1, but V2 stays live through every re-read: ours is known, deployed unknown, after waitMs of re-reads)
  { let t = 0; const ck = { now: () => t, sleep: async (ms) => { t += ms; } };
    const ru = await after({ priorState: P, cf: x.cf, message: MSG, deployLog: LOG(V1), ...ck });
    assert.deepEqual([ru.ours, ru.deployed, t], [V1, "unknown", 90000]);
    assert.match(ru.reason, /still .*, not this run's .*, after 90 s of re-reads/); }
  // (a deployment carrying this run's message names another version than the one reported: refused)
  const c = fakeCf();
  c.deploy(V2, MSG);
  const r = await after({ priorState: P, cf: c.cf, message: MSG, deployLog: LOG(V1) });
  assert.equal(r.ours, null);
  assert.match(r.reason, /carrying this run's message is .*, not the .* its cf deploy reported/);
  // (the reported version is the prior one: never ours)
  assert.equal((await after({ priorState: P, cf: fakeCf().cf, message: MSG, deployLog: LOG(V0) })).ours, null);
  // (two deployments with this message, or one unreadable: the cross-check can't hold, so not ours unless it reads)
  const z = fakeCf();
  z.deploy(V2, MSG); z.deploy(V1, MSG);
  const zr = await after({ priorState: P, cf: z.cf, message: MSG, deployLog: LOG(V1) });
  assert.match(zr.reason, /2 deployments carry/);
  assert.deepEqual([zr.ours, zr.deployed], [null, "unknown"], "a cross-check that finds the message twice leaves nothing ours, even with V1 live");
  // (the annotation lookup fails but the live read succeeds, V1 live: still nothing ours)
  let calls = 0;
  const flaky = { ownedBy: async () => { throw new Error("GET deployments: 503"); }, activeVersion: async () => { calls++; return V1; } };
  const fr = await after({ priorState: P, cf: flaky, message: MSG, deployLog: LOG(V1) });
  assert.deepEqual([fr.ours, fr.deployed, fr.live, calls], [null, "unknown", V1, 1]);
  assert.match(fr.reason, /cross-check against this run's message failed/);
  // (a lookup that completes and finds no deployment with the message: the classic path, the reported id stands)
  const ok2 = { ownedBy: async () => null, activeVersion: async () => V1 };
  assert.deepEqual([(await after({ priorState: P, cf: ok2, message: MSG, deployLog: LOG(V1) })).ours, (await after({ priorState: P, cf: ok2, message: MSG, deployLog: LOG(V1) })).deployed], [V1, "true"]);
  await assert.rejects(z.cf.ownedBy("x"), /not an auto-dev message/);
  const u = await after({ priorState: P, cf: fakeCf({ fail: { "GET deployments": 500 } }).cf, message: MSG, deployLog: LOG(V1) });
  assert.equal(u.deployed, "unknown");
  assert.equal(reportedVersion(LOG(V1)), V1);
  assert.equal(reportedVersion(LOG(V1) + LOG(V1)), null, "two lines, even the same id: not one");
});

test("reportedVersion: cf's real boxed output (run 45000733922: \"│  Current Version ID: …\"); that prefix or none, once", async () => {
  const { readFileSync } = await import("node:fs");
  const boxed = readFileSync(new URL("./fixtures/cf-deploy-boxed.log", import.meta.url), "utf8");
  const REAL = "4b51ff35-c058-47b2-8029-aa7941a9280c";
  assert.ok(boxed.includes(`\u2502  Current Version ID: ${REAL}\n`), "the fixture is cf's boxed line, as the run printed it");
  assert.equal(reportedVersion(boxed), REAL);
  assert.equal(reportedVersion(boxed.replace(/\r?\n/g, "\r\n").replace(/\r$/gm, "")), REAL, "(and with the line endings as written)");
  // (the run's own outcome, had it parsed: ours, and live, so deployed)
  const w = fakeCf({ active: V0 });
  w.deploy(REAL, MSG);
  const a = await after({ priorState: P, cf: w.cf, message: MSG, deployLog: boxed });
  assert.equal(a.ours, REAL);
  assert.equal(a.deployed, "true");
  // (still exactly one, and only that prefix: anything else is no proof)
  assert.equal(reportedVersion(boxed + boxed), null, "the boxed line twice: not one");
  assert.equal(reportedVersion(boxed + LOG(V1)), null, "boxed and plain, two ids: not one");
  for (const line of [`|  Current Version ID: ${V1}`, `x  Current Version ID: ${V1}`, `\u2502Current Version ID: ${V1}`, `\u2502  \u2502  Current Version ID: ${V1}`,
    `\u2502  Current Version ID: ${V1} (and more)`, `\u2502  Previous Version ID: ${V1}`, `  Current Version ID: ${V1}`, `\u2502  Current Version ID: ${REAL.toUpperCase()}`])
    assert.equal(reportedVersion(`\u2502  Uploaded x\n${line}\n`), null, JSON.stringify(line));
});

test("verify (T1): the live version is ours; the artifact's n; exactly its stamp, core, n and built; the declared secret names", async () => {
  const w = fakeCf();
  w.deploy(V1, MSG);
  const fetchImpl = fakeSite(SITES, w.state);
  const release = { n: 38, core: CORE1 };
  const A = { ours: V1 };
  assert.equal((await verify({ decision: decision(), release, stamp: STAMP1, waitMs: 0, afterState: A, cf: w.cf, fetchImpl })).served, 38);
  await assert.rejects(verify({ decision: decision(), release: { n: 39, core: CORE1 }, stamp: STAMP1, waitMs: 0, afterState: A, cf: w.cf, fetchImpl }), /not the artifact's n39/);
  for (const [served, why] of [[{ ...SITES, [V1]: { ...SITES[V1], built: T0 } }, "wrong built"], [{ ...SITES, [V1]: { ...SITES[V1], body: { core: CORE1, n: 99, built: T1 } } }, "wrong stamp n"], [{ ...SITES, [V1]: { ...SITES[V1], body: { core: CORE1, n: 38 } } }, "built missing"], [{ ...SITES, [V1]: { ...SITES[V1], body: { core: CORE1, n: 38, built: null } } }, "built null"]]) {
    await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, waitMs: 0, afterState: A, cf: w.cf, fetchImpl: fakeSite(served, w.state) }), /stamp|\{core, n, built\}/, why);
  }
  await assert.rejects(verify({ decision: decision(), release, stamp: null, waitMs: 0, afterState: A, cf: w.cf, fetchImpl }), /the stamp is/, "no expected stamp with the route on");
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, waitMs: 0, afterState: { ours: V2 }, cf: w.cf, fetchImpl }), /isn't this run's own/);
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, waitMs: 0, afterState: { ours: null }, cf: w.cf, fetchImpl }), /isn't this run's own/);
  const noStamp = fakeSite({ ...SITES, [V1]: { ...SITES[V1], stamp: false } }, w.state);
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, waitMs: 0, afterState: A, cf: w.cf, fetchImpl: noStamp }), /doesn't answer a stamp/);
  assert.equal((await verify({ decision: decision({}, { versionRoute: false }), release, stamp: null, waitMs: 0, afterState: A, cf: w.cf, fetchImpl: noStamp })).stamp, null);
  for (const names of [DEV_SECRETS.slice(1), [...DEV_SECRETS, "UNREVIEWED_SECRET"]]) {
    const v = fakeCf({ names });
    v.deploy(V1, MSG);
    await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, waitMs: 0, afterState: A, cf: v.cf, fetchImpl: fakeSite(SITES, v.state) }), /secret names aren't exactly the \d+ declared/);
  }
});

test("verify: the site is read again until it serves the artifact (a new version takes a while to answer everywhere, run 48107371145), up to waitMs; Cloudflare's own answers are never waited on", async () => {
  const w = fakeCf();
  w.deploy(V1, MSG);
  const release = { n: 38, core: CORE1 };
  const A = { ours: V1 };
  // (the edge answers with the old version's site for its first k reads, then the new one's)
  const lagging = (k) => {
    // (one site read is a /api/client-floor request, then /api/version: the first k reads see the old version's site)
    let reads = 0;
    const old = fakeSite({ [V1]: SITES[V0] }, w.state), now = fakeSite(SITES, w.state);
    return async (url) => {
      if (new URL(String(url)).pathname === "/api/client-floor") reads++;
      return (reads <= k ? old : now)(url);
    };
  };
  const clock = () => {
    let t = 0;
    return { now: () => t, sleep: async (ms) => { t += ms; }, slept: () => t };
  };
  // (old for two reads, then right: passes after two sleeps of pollMs)
  const c1 = clock();
  const ok = await verify({ decision: decision(), release, stamp: STAMP1, afterState: A, cf: w.cf, fetchImpl: lagging(2), waitMs: 90000, pollMs: 5000, now: c1.now, sleep: c1.sleep });
  assert.deepEqual([ok.served, ok.stamp, c1.slept()], [38, STAMP1, 10000]);
  // (old for longer than waitMs: refused, saying how long it waited)
  const c2 = clock();
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, afterState: A, cf: w.cf, fetchImpl: lagging(1000), waitMs: 90000, pollMs: 5000, now: c2.now, sleep: c2.sleep }), /the stamp is .*not the artifact's.*still so after 90 s/);
  assert.equal(c2.slept(), 90000);
  // (the live version isn't ours: refused at once, no waiting on the site)
  const c3 = clock();
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, afterState: { ours: V2 }, cf: w.cf, fetchImpl: lagging(1000), waitMs: 90000, pollMs: 5000, now: c3.now, sleep: c3.sleep }), /isn't this run's own/);
  assert.equal(c3.slept(), 0);
  // (... and makes no site or secret request at all)
  let calls = 0;
  const counting = { activeVersion: () => w.cf.activeVersion(), secretNames: () => { calls++; return w.cf.secretNames(); } };
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, afterState: { ours: V2 }, cf: counting, fetchImpl: async () => { calls++; throw new Error("read"); }, now: clock().now, sleep: clock().sleep }), /isn't this run's own/);
  assert.equal(calls, 0);
  // (another version goes live while the site is read, serving the same artifact: refused, the live version is read again)
  const w2 = fakeCf();
  w2.deploy(V1, MSG);
  let n2 = 0;
  const site2 = fakeSite({ [V1]: SITES[V0], [V2]: SITES[V1] }, w2.state);
  const swap = async (url) => { if (new URL(String(url)).pathname === "/api/client-floor" && ++n2 === 2) w2.deploy(V2); return site2(url); };
  const c4 = clock();
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, afterState: A, cf: w2.cf, fetchImpl: swap, now: c4.now, sleep: c4.sleep }), /live version 2{8}-.*isn't this run's own.*changed while the site and secrets were read/);
  // (another version goes live while the secret names are read, after the site matched: refused, ownership is read last)
  const w3 = fakeCf();
  w3.deploy(V1, MSG);
  const late = { activeVersion: () => w3.cf.activeVersion(), secretNames: async () => { const n = await w3.cf.secretNames(); w3.deploy(V2); return n; } };
  const c6 = clock();
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, afterState: A, cf: late, fetchImpl: fakeSite({ [V1]: SITES[V1], [V2]: SITES[V1] }, w3.state), now: c6.now, sleep: c6.sleep }), /changed while the site and secrets were read/);
  // (the ownership recheck failing once, then answering: verified, not refused; failing 3 times: refused, saying so)
  const flaky = (fails) => { let calls = 0; return { activeVersion: async () => { if (++calls > 1 && calls <= 1 + fails) throw new Error("HTTP 503"); return w.cf.activeVersion(); }, secretNames: () => w.cf.secretNames() }; };
  const c7 = clock();
  assert.equal((await verify({ decision: decision(), release, stamp: STAMP1, afterState: A, cf: flaky(1), fetchImpl: fakeSite(SITES, w.state), now: c7.now, sleep: c7.sleep })).served, 38);
  const c8 = clock();
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, afterState: A, cf: flaky(3), fetchImpl: fakeSite(SITES, w.state), now: c8.now, sleep: c8.sleep }), /can't be read again \(3 tries\): HTTP 503/);
  // (each site read takes 1 s: no read starts past waitMs, so the refusal comes by 90 s)
  const slow = (() => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; }, tick: () => t }; })();
  const lag = lagging(1000);
  const slowSite = async (url) => { if (new URL(String(url)).pathname === "/api/client-floor") slow.sleep(1000); return lag(url); };
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, afterState: A, cf: w.cf, fetchImpl: slowSite, now: slow.now, sleep: slow.sleep }), /still so after \d+ s/);
  assert.ok(slow.tick() <= 90000, `refused at ${slow.tick()} ms`);
  // (a clock stepping backward never extends the wait: at most waitMs/pollMs further reads)
  let back = 0, rd = 0;
  const lag2 = lagging(1000);
  const counted = async (url) => { if (new URL(String(url)).pathname === "/api/client-floor") rd++; return lag2(url); };
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, afterState: A, cf: w.cf, fetchImpl: counted, now: () => back, sleep: async (ms) => { back += ms; if (back === 30000) back = -30000; } }), /still so after/);
  assert.equal(rd, 19);
  // (the site failing and the secret-name lookup failing: both reported)
  const failing = { activeVersion: () => w.cf.activeVersion(), secretNames: async () => { throw new Error("secrets timed out"); } };
  const down = async () => new Response("busy", { status: 503 });
  const c5 = clock();
  await assert.rejects(verify({ decision: decision(), release, stamp: STAMP1, afterState: A, cf: failing, fetchImpl: down, now: c5.now, sleep: c5.sleep }), (e) => /503/.test(e.message) && /still so after 90 s/.test(e.message) && /secret names can't be read: secrets timed out/.test(e.message));
  // (the default wait and poll, as the job runs it)
  assert.deepEqual([VERIFY_WAIT_MS, VERIFY_POLL_MS], [90000, 5000]);
});

test("artifactStamp: STAMP.json listed in the MANIFEST, exactly a stamp, equal to RELEASE.json", () => {
  const root = mkdtempSync(join(tmpdir(), "stamp-"));
  const put = (rel, text) => { mkdirSync(join(root, rel, ".."), { recursive: true }); wfs(join(root, rel), text); };
  const man = () => wfs(join(root, "MANIFEST.json"), JSON.stringify(makeManifest(root, { cloud: "1".repeat(40), core: CORE1, engine: "0123456789abcdef0123", runId: 77 })));
  put("RELEASE.json", JSON.stringify({ n: 38, core: CORE1 }));
  put("STAMP.json", JSON.stringify(STAMP1));
  put("engine/0123456789abcdef0123/manifest.json", "{}");
  man();
  assert.deepEqual(artifactStamp(root), { ok: true, stamp: STAMP1 });
  put("STAMP.json", JSON.stringify({ ...STAMP1, n: 39 })); man();
  assert.match(artifactStamp(root).reason, /isn't the artifact's release/);
  put("STAMP.json", JSON.stringify({ core: CORE1, n: 38, built: null })); man();
  assert.match(artifactStamp(root).reason, /isn't \{core, n, built\}/);
  put("STAMP.json", JSON.stringify(STAMP1));
  assert.match(artifactStamp(root).reason, /isn't the one the artifact's MANIFEST lists/, "changed after the MANIFEST");
});

const P = { version: V0, served: 37, stamp: STAMP0 };
const ok = async () => true;
// (a clock that only sleeping moves, for what polls; `slept` lists the sleeps)
const fakeClock = () => {
  let t = 0;
  const slept = [];
  return { slept, timing: { sleep: async (ms) => { slept.push(ms); t += ms; }, now: () => t } };
};

test("settle: two right reads in a row, every 5 s up to 90 s; a wrong or failed read starts the count again; the limit fails", async () => {
  const run = async (reads, opts = {}) => {
    const c = fakeClock();
    let i = 0;
    const r = await settle(async () => { const x = reads[Math.min(i++, reads.length - 1)]; if (x === "throws") throw new Error("no answer"); return x === "new" ? [] : ["it is the old one"]; }, { ...c.timing, ...opts });
    return { r, reads: i, slept: c.slept };
  };
  assert.deepEqual(await run(["new"]), { r: [], reads: 2, slept: [5000] });
  assert.deepEqual(await run(["old", "old", "new"]), { r: [], reads: 4, slept: [5000, 5000, 5000] });
  assert.equal((await run(["new", "old", "new", "new", "old"])).reads, 4, "only at the end");
  assert.equal((await run(["new", "throws", "new", "new", "old"])).reads, 4);
  const never = await run(["old"]);
  assert.deepEqual([never.reads, never.r], [18, ["still wrong after 85 s, 18 reads", "it is the old one"]]);
  assert.match((await run(["throws"])).r[1], /no answer/);
  // (servers that never agree: one right read, the last one too, isn't enough)
  const flip = await run(["new", "old", "new"], { waitMs: 11000 });
  assert.deepEqual([flip.reads, flip.r], [3, ["still wrong after 10 s, 3 reads", "it is the old one", "only one read was right at the end, and two in a row are needed"]]);
});
test("settle: 90 s is the limit for all of it: a read that ends later never counts, right or wrong, and one that never ends is cut off", async () => {
  // (each read: what it says and the seconds it takes)
  const run = async (reads) => {
    let t = 0, i = 0;
    const r = await settle(async () => { const [x, s] = reads[Math.min(i++, reads.length - 1)]; t += s * 1000; return x === "new" ? [] : [x]; }, { sleep: async (ms) => { t += ms; }, now: () => t });
    return { r, reads: i, t: t / 1000 };
  };
  // (the review's case: 16 old reads, a right one, then a right one from 85 s on that takes 57 s)
  const long = await run([...Array(16).fill(["old", 0]), ["new", 0], ["new", 57]]);
  assert.deepEqual(long, { r: ["still wrong after 142 s, 18 reads", "old", "the last read didn't end in time", "only one read was right at the end, and two in a row are needed"], reads: 18, t: 142 });
  assert.deepEqual((await run([...Array(16).fill(["old", 0]), ["new", 0], ["new", 5]])).r, [], "one that ends at 90 s counts");
  assert.equal((await run([...Array(16).fill(["old", 0]), ["new", 0], ["new", 5.1]])).r.length, 4);
  // (reads of different lengths: a slow one doesn't keep a quick one after it from starting, while there is time)
  assert.deepEqual(await run([["old", 40], ["new", 1], ["new", 1]]), { r: [], reads: 3, t: 52 });
  assert.deepEqual((await run([["old", 30]])).r, ["still wrong after 100 s, 3 reads", "old", "the last read didn't end in time"]);
  assert.deepEqual(await run([["old", 86]]), { r: ["still wrong after 86 s, 1 reads", "old"], reads: 1, t: 86 });
  // (in real time: a read that never ends; its signal is told, and what an earlier read found is kept)
  let n = 0, told = false;
  const stuck = await settle((signal) => (n++ ? new Promise(() => signal.addEventListener("abort", () => { told = true; })) : Promise.resolve(["it is the old one"])), { waitMs: 200, pollMs: 10 });
  assert.deepEqual([n, told, stuck.slice(1)], [2, true, ["it is the old one", "the last read didn't end in time"]]);
  assert.match((await settle(() => new Promise(() => {}), { waitMs: 50, pollMs: 10 })).join("; "), /^still wrong after 0 s, 1 reads; no answer in time/);
  // (the signal reaches the requests, next to their own timeout, and a read's timer doesn't outlive it)
  const own = new AbortController(), all = new AbortController();
  let got;
  await within(async (url, init) => { got = init; }, all.signal)("https://x", { signal: own.signal, method: "GET" });
  assert.deepEqual([got.method, got.signal.aborted], ["GET", false]);
  all.abort();
  assert.equal(got.signal.aborted, true);
});
test("recover (H2): the prior version still live after an attempt is unknown and halts, never 'nothing deployed'", async () => {
  const w = fakeCf();
  for (const a of [{ deployed: "unknown", ours: null }, null]) {
    const r = await recover({ priorState: P, afterState: a, cf: w.cf, fetchImpl: fakeSite(SITES, w.state), smoke: ok });
    assert.deepEqual([r.outcome, r.halt], ["unknown", true]);
  }
  assert.equal(w.state.posts.length, 0);
});
test("recover (adopt_run of an unknown): the prior version still live but this run's version exists: unknown, deployed true, and the record names that version", async () => {
  // (run 48350159035, Dec 9: after said ours e7afbf5d, live the prior one, deployed unknown; the request landed later,
  // and with no version in its record, adopt_run had no way to take the run once e7afbf5d was live)
  const w = fakeCf();
  const r = await recover({ priorState: P, afterState: { deployed: "unknown", ours: V1 }, cf: w.cf, fetchImpl: fakeSite(SITES, w.state), smoke: ok });
  assert.deepEqual([r.outcome, r.deployed, r.halt, r.version], ["unknown", "true", true, V1]);
  assert.match(r.reason, new RegExp(`the prior version is live, but this run's ${V1} exists`));
  assert.equal(w.state.posts.length, 0, "nothing is rolled back: the prior version is live");
  // (no version of its own: no version in the record, so it is never adoptable)
  for (const a of [{ deployed: "unknown", ours: null }, null, { ours: V0 }, { ours: "not-a-uuid" }]) {
    const u = await recover({ priorState: P, afterState: a, cf: w.cf, fetchImpl: fakeSite(SITES, w.state), smoke: ok });
    assert.deepEqual([u.outcome, u.deployed, "version" in u], ["unknown", "unknown", false], JSON.stringify(a));
  }
});
test("recover: this run's own version live: rolled back to the prior one, the restore verified (version, complete old stamp, smoke); halts", async () => {
  const w = fakeCf();
  w.deploy(V1, MSG);
  const r = await recover({ priorState: P, afterState: { deployed: "true", ours: V1 }, cf: w.cf, fetchImpl: fakeSite(SITES, w.state), smoke: ok, ...fakeClock().timing });
  assert.deepEqual(r, { outcome: "rolled back, restore verified", deployed: "true", halt: true, version: V1 });
  assert.deepEqual(w.state.posts, [{ strategy: "percentage", versions: [{ version_id: V0, percentage: 100 }] }]);
});
test("recover (H1): an external version live with no proof it is ours: never rolled back; another version over ours: never touched", async () => {
  const w = fakeCf();
  w.deploy(V2);
  for (const a of [{ deployed: "unknown", ours: null }, null, { ours: V0 }, { ours: "not-a-uuid" }]) {
    const r = await recover({ priorState: P, afterState: a, cf: w.cf, fetchImpl: fakeSite(SITES, w.state), smoke: ok });
    assert.deepEqual([r.outcome, r.halt], ["unknown", true], JSON.stringify(a));
  }
  const y = fakeCf();
  y.deploy(V1, MSG);
  y.deploy(V2);
  const r = await recover({ priorState: P, afterState: { deployed: "unknown", ours: V1 }, cf: y.cf, fetchImpl: fakeSite(SITES, y.state), smoke: ok });
  assert.deepEqual([r.outcome, r.halt], ["not ours", true]);
  assert.equal(w.state.posts.length + y.state.posts.length, 0);
  const u = await recover({ priorState: P, afterState: { ours: V1 }, cf: fakeCf({ fail: { "GET deployments": 503 } }).cf, fetchImpl: fakeSite(SITES, w.state), smoke: ok });
  assert.deepEqual([u.outcome, u.deployed, u.halt], ["unknown", "unknown", true]);
});
test("recover (T1): the rollback refused, or the restore not verified (smoke, served n, wrong or missing built, wrong stamp n): each halted", async () => {
  const w = fakeCf({ fail: { "POST deployments": 403 } });
  w.deploy(V1, MSG);
  const r = await recover({ priorState: P, afterState: { ours: V1 }, cf: w.cf, fetchImpl: fakeSite(SITES, w.state), smoke: ok });
  assert.deepEqual([r.outcome, r.halt, r.version], ["rollback failed", true, V1], "the version this run deployed, for its failure record (deployed_version)");
  for (const [why, site, smoke] of [
    ["the smoke checks failed", SITES, async () => false],
    ["served n", { ...SITES, [V0]: { ...SITES[V0], n: 36, body: STAMP0 } }, ok],
    ["the stamp isn't the old one", { ...SITES, [V0]: { ...SITES[V0], built: T1 } }, ok],
    ["the stamp isn't the old one", { ...SITES, [V0]: { ...SITES[V0], body: { core: CORE0, n: 99, built: T0 } } }, ok],
    ["isn't \\{core, n, built\\}", { ...SITES, [V0]: { ...SITES[V0], body: { core: CORE0, n: 37 } } }, ok],
    ["the stamp isn't the old one", { ...SITES, [V0]: { ...SITES[V0], stamp: false } }, ok],
  ]) {
    const x = fakeCf();
    x.deploy(V1, MSG);
    const r2 = await recover({ priorState: P, afterState: { ours: V1 }, cf: x.cf, fetchImpl: fakeSite(site, x.state), smoke, ...fakeClock().timing });
    assert.equal(r2.outcome, "restore check failed", why);
    assert.match(r2.reason, new RegExp(why));
    assert.equal(r2.halt, true);
  }
});

test("recover (Dec 23): the site still answers with the rolled-back version for a while: read again until two reads in a row are the prior ones; one rollback; the smoke checks after that", async () => {
  // (run 51234159031 read it within a second of its rollback, and halted DEV with nothing wrong)
  const run = async (answers) => {
    const x = fakeCf(), c = fakeClock(), order = [];
    x.deploy(V1, MSG);
    let i = 0;
    const real = { old: fakeSite(SITES, { active: V0 }), new: fakeSite(SITES, { active: V1 }) };
    const fetchImpl = async (url) => {
      const who = answers[Math.min(i, answers.length - 1)];
      if (new URL(String(url)).pathname === "/api/version") { i++; order.push(who); }
      return real[who](url);
    };
    const r = await recover({ priorState: P, afterState: { ours: V1 }, cf: x.cf, fetchImpl, smoke: async () => { order.push("smoke"); return true; }, ...c.timing });
    return { r, order, posts: x.state.posts.length, slept: c.slept };
  };
  const late = await run(["new", "new", "old"]);
  assert.deepEqual([late.r.outcome, late.order, late.posts, late.slept], ["rolled back, restore verified", ["new", "new", "old", "old", "smoke"], 1, [5000, 5000, 5000]]);
  const flip = await run(["old", "new", "old", "old"]);
  assert.deepEqual([flip.r.outcome, flip.order], ["rolled back, restore verified", ["old", "new", "old", "old", "smoke"]]);
  // (Cloudflare's own answer to which version is live can be late too)
  const x = fakeCf(), c = fakeClock(), said = [V1, V1, V0];
  x.deploy(V1, MSG);
  const slow = { ...x.cf, activeVersion: async () => (x.state.posts.length ? said.length > 1 ? said.shift() : said[0] : x.cf.activeVersion()) };
  const lag = await recover({ priorState: P, afterState: { ours: V1 }, cf: slow, fetchImpl: fakeSite(SITES, x.state), smoke: ok, ...c.timing });
  assert.deepEqual([lag.outcome, x.state.posts.length, c.slept], ["rolled back, restore verified", 1, [5000, 5000, 5000]]);
  const never = await run(["new"]);
  assert.deepEqual([never.r.outcome, never.r.halt, never.posts, never.r.version], ["restore check failed", true, 1, V1]);
  assert.match(never.r.reason, /^still wrong after 85 s, 18 reads; served n38, not the prior n37; the stamp isn't the old one /);
  // (the failure record keeps the first 200 characters: how long, how many reads and what is wrong first)
  const kept = failurePayload({ decision: { deploy: { main: "a".repeat(40), core: "b".repeat(40) } }, runId: 1, reason: "failed", step: "x", outcome: never.r }).reason;
  assert.match(kept, /still wrong after 85 s, 18 reads; served n38, not the prior n37/);
});

test("recover: a failed read hides nothing that the same round found: the live version wrong and the site down, or the other way round", async () => {
  const x = fakeCf();
  x.deploy(V1, MSG);
  const stays = { ...x.cf, rollbackTo: async () => {} };
  const down = async () => new Response("", { status: 503 });
  const r = await recover({ priorState: P, afterState: { ours: V1 }, cf: stays, fetchImpl: down, smoke: ok, ...fakeClock().timing });
  assert.equal(r.outcome, "restore check failed");
  assert.match(r.reason, new RegExp(`the live version is ${V1}, not the prior ${V0}; .*client-floor answered 503`));
  let first = true;
  const unread = { ...x.cf, rollbackTo: async () => {}, activeVersion: async () => { if (first) { first = false; return V1; } throw new Error("GET /deployments: 500"); } };
  const r2 = await recover({ priorState: P, afterState: { ours: V1 }, cf: unread, fetchImpl: fakeSite(SITES, x.state), smoke: ok, ...fakeClock().timing });
  assert.match(r2.reason, /the live version can't be read: GET \/deployments: 500; served n38/);
});

test("runSmoke: a run that doesn't end is killed and has failed; every request of smoke-dev.sh has its own limit", () => {
  const dir = mkdtempSync(join(tmpdir(), "smoke-"));
  const script = (name, text) => { wfs(join(dir, name), text); return join(dir, name); };
  const t0 = performance.now();
  assert.equal(runSmoke({ script: script("stuck.sh", "exec sleep 60\n"), timeoutMs: 300 }), false);
  assert.ok(performance.now() - t0 < 20000);
  assert.equal(runSmoke({ script: script("good.sh", "exit 0\n") }), true);
  assert.equal(runSmoke({ script: script("bad.sh", "exit 1\n") }), false);
  // (a curl that only notes how it was called; SECONDS: a run at its limit, which reads nothing again)
  mkdirSync(join(dir, "bin"));
  wfs(join(dir, "bin/curl"), `#!/bin/sh\necho "$@" >> "${dir}/calls"\nprintf 000\n`, { mode: 0o755 });
  const s = spawnSync("bash", [new URL("./smoke-dev.sh", import.meta.url).pathname, "--removed"], { env: { ...process.env, SECONDS: "90", PATH: `${dir}/bin:${process.env.PATH}` }, encoding: "utf8" });
  assert.equal(s.status, 1);
  const calls = readFileSync(join(dir, "calls"), "utf8").trim().split("\n");
  assert.ok(calls.length === 11 && calls.every((c) => /--max-time 15 /.test(c)), calls.join("\n"));
});

test("smoke-dev.sh: an answer that stalls or breaks off after its status and first bytes fails, for every request", async () => {
  const answers = { "/s/aaaaaaaaaaaa": [200, "<!doctype html>"], [`/pkgset/${"0".repeat(64)}.json`]: [404, "no such package file"], "/katex/katex.min.css": [200, "katex"],
    "/icons/icon-192.png": [200, "PNG"], "/api/share/me": [401, "sign in first"], "/api/sync/v1/account": [403, "cross-site request"] };
  let how, asked = 0;
  const server = createServer((req, res) => {
    asked++;
    const [status, text] = answers[req.url] ?? [404, ""];
    res.writeHead(status, how === "whole" ? {} : { "content-length": 1000 });
    if (how === "whole") return res.end(text);
    res.write(text, () => { if (how === "broken") setTimeout(() => res.destroy(), 50); });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  // (the real curl, asking this server instead of the site, with a shorter limit)
  const dir = mkdtempSync(join(tmpdir(), "smoke-"));
  const curl = spawnSync("bash", ["-c", "command -v curl"], { encoding: "utf8" }).stdout.trim();
  const run = (what, limit) => {
    how = what; asked = 0;
    wfs(join(dir, "curl"), `#!/bin/bash\na=("\${@/#https:\\/\\/dev.sagebrush.space/http://127.0.0.1:${server.address().port}}")\nexec "${curl}" "\${a[@]}" --noproxy '*' --max-time ${limit}\n`, { mode: 0o755 });
    return new Promise((done) => execFile("bash", [new URL("./smoke-dev.sh", import.meta.url).pathname], { env: { ...process.env, SECONDS: "90", PATH: `${dir}:${process.env.PATH}` } }, (e, out) => done({ code: e ? e.code : 0, asked, ok: out.match(/^smoke ok/gm)?.length ?? 0, out })));
  };
  try {
    const good = await run("whole", 15);
    assert.deepEqual([good.code, good.asked, good.ok], [0, 6, 6], good.out);
    for (const [what, limit, rc] of [["stalled", 0.5, 28], ["broken", 15, 18]]) {
      const r = await run(what, limit);
      assert.deepEqual([r.code, r.ok, r.out.match(new RegExp(`^SMOKE FAILED: .*curl exited ${rc}\\)`, "gm"))?.length], [1, 0, 6], r.out);
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("siteState: the floors must read; the stamp is optional unless needed; a malformed 200 is never 'no stamp'", async () => {
  const w = fakeCf();
  assert.deepEqual(await siteState({ fetchImpl: fakeSite({ [V0]: { n: 37, stamp: false } }, w.state) }), { served: 37, stamp: null });
  await assert.rejects(siteState({ fetchImpl: fakeSite({ [V0]: { n: 37, stamp: false } }, w.state), needStamp: true }), /doesn't answer a stamp/);
  await assert.rejects(siteState({ fetchImpl: fakeSite({ [V0]: { n: 37, body: { core: CORE0, n: 37, built: null } } }, w.state) }), /isn't \{core, n, built\}/);
  await assert.rejects(siteState({ fetchImpl: async () => new Response("x", { status: 503 }) }), /503/);
});

// ---- the write-ahead attempt (attempt.mjs) and the halt it makes (gates.mjs)
test("attempt (H2): in_progress before cf deploy; an attempt with no terminal status halts every cycle; attempts are never a baseline", async () => {
  const d = { deploy: { main: "1".repeat(40), core: "2".repeat(40) } };
  const p = attemptPayload({ decision: d, priorState: { version: V0 }, runId: "77", runAttempt: "1", message: MSG });
  assert.deepEqual(p, { attempt: true, cloud: d.deploy.main, core: d.deploy.core, run_id: "77", run_attempt: "1", message: MSG, prior_version: V0 });
  assert.throws(() => attemptPayload({ decision: d, priorState: { version: V0 }, runId: "77", runAttempt: "1", message: "auto-dev run 76 attempt 1" }), /isn't this run's/);
  assert.throws(() => attemptPayload({ decision: d, priorState: {}, runId: "77", runAttempt: "1", message: MSG }), /no prior version/);
  const calls = [];
  const gh = { send: async (m, path, body) => { calls.push([m, path, body]); return { status: 201, data: { id: 9 } }; } };
  assert.equal(await startAttempt({ gh, repo: "o/r", payload: p, logUrl: "u" }), 9);
  assert.equal(calls[1][2].state, "in_progress");
  await finishAttempt({ gh, repo: "o/r", id: 9, state: "failure", description: "x", logUrl: "u" });
  await assert.rejects(finishAttempt({ gh, repo: "o/r", id: 9, state: "in_progress", description: "x" }), /success or failure/);
  await assert.rejects(startAttempt({ gh: { send: async () => ({ status: 403 }) }, repo: "o/r", payload: p }), /no attempt record/);
  // (the halt)
  const seed = { cloud: "3".repeat(40), core: "4".repeat(40), state: "success", seed: true, creator: "wstein-agents", migrations_applied: [] };
  const open = { ...p, state: "in_progress" };
  assert.match(haltOf([open, seed]).outcome, /an attempt with no outcome \(in_progress\)/);
  assert.match(haltOf([{ ...p, state: "pending" }, seed]).outcome, /no outcome/);
  assert.equal(haltOf([{ ...p, state: "success" }, seed]), null);
  assert.equal(haltOf([{ ...seed, cloud: "5".repeat(40) }, { ...p, state: "success" }, seed]), null);
  assert.deepEqual(baselineOf([{ ...p, state: "success", creator: "github-actions[bot]", migrations_applied: [] }, seed]), seed);
});

// ---- the engine's presence before the deploy (engine-check.mjs --present): no credential, the site's own routes
test("engine present: the manifest deep-equal and every object exact, with or without latest.json; anything else is a problem", async () => {
  const body = Buffer.from("wasm bytes");
  const man = { id: "0123456789abcdef0123", files: { "a.wasm": { size: body.length, sha256: createHash("sha256").update(body).digest("hex") } } };
  const site = (over = {}) => async (url) => {
    const p = new URL(url).pathname;
    if (p in over) return over[p];
    if (p === "/engine/latest.json") return new Response(JSON.stringify({ id: "ffffffffffffffffffff" }), { status: 200 });
    if (p === `/engine/${man.id}/manifest.json`) return new Response(JSON.stringify(man), { status: 200 });
    if (p === `/engine/${man.id}/a.wasm`) return new Response(body, { status: 200 });
    return new Response("", { status: 404 });
  };
  assert.deepEqual(await engineProblems(SITE, man, { latest: false, fetchImpl: site() }), []);
  assert.match((await engineProblems(SITE, man, { latest: true, fetchImpl: site(), ...fakeClock().timing }))[0], /latest\.json names/, "deployed mode needs latest.json");
  // (after a deploy, latest.json is read until two reads in a row name this engine: run 51234159031, Dec 23, read it once,
  //  5 s after cf deploy, and got the old one)
  const polled = async (answers, latest = true) => {
    const c = fakeClock();
    let i = 0;
    const p = await engineProblems(SITE, man, { latest, ...c.timing, fetchImpl: async (url) => {
      if (new URL(url).pathname !== "/engine/latest.json") return site()(url);
      const a = answers[Math.min(i++, answers.length - 1)];
      if (a === "down") throw new Error("no answer");
      // (an answer that isn't 2xx is a failed read, whatever its body says)
      if (a === "503 new") return new Response(JSON.stringify({ id: man.id }), { status: 503 });
      return new Response(JSON.stringify({ id: a === "new" ? man.id : "ffffffffffffffffffff" }), { status: 200 });
    } });
    return { p, reads: i };
  };
  assert.deepEqual(await polled(["old", "old", "new"]), { p: [], reads: 4 });
  assert.deepEqual(await polled(["new", "old", "new", "new", "old"]), { p: [], reads: 4 });
  assert.deepEqual(await polled(["down", "new"]), { p: [], reads: 3 });
  assert.deepEqual(await polled(["new", "503 new", "new", "new", "old"]), { p: [], reads: 4 });
  assert.match((await polled(["new", "503 new", "old"])).p[0], /latest\.json names/);
  assert.match((await polled(["503 new"])).p[0], /^still wrong after 85 s, 18 reads; .*latest\.json answered 503/);
  const stale = await polled(["old"]);
  assert.equal(stale.reads, 18);
  assert.match(stale.p[0], /^still wrong after 85 s, 18 reads; .*latest\.json names ffffffffffffffffffff, not 0123456789abcdef0123$/);
  assert.equal(stale.p.length, 1);
  assert.equal((await polled(["old"], false)).reads, 0, "--present never reads latest.json");
  assert.match((await engineProblems(SITE, man, { latest: false, fetchImpl: site({ [`/engine/${man.id}/manifest.json`]: new Response("", { status: 404 }) }) }))[0], /manifest: 404/);
  assert.match((await engineProblems(SITE, man, { latest: false, fetchImpl: site({ [`/engine/${man.id}/manifest.json`]: new Response(JSON.stringify({ ...man, x: 1 }), { status: 200 }) }) }))[0], /isn't this build's/);
  assert.match((await engineProblems(SITE, man, { latest: false, fetchImpl: site({ [`/engine/${man.id}/a.wasm`]: new Response("other", { status: 200 }) }) }))[0], /1 of 1 engine objects/);
  assert.match((await engineProblems(SITE, { ...man, id: "x" }, { latest: false, fetchImpl: site() }))[0], /no engine id/);
});

test("smoke-dev.sh: a static file still the version before's is read again, up to one limit for all, by when the last read has ended; the Worker's own answers once", () => {
  // (curl and sleep stand-ins first on PATH: `stale` lines "<path> <n>": wrong for its first n reads; `cut`: a path whose
  //  first read ends half way, as curl's --max-time ends it; `start`: the seconds bash counts from)
  const run = (stale, args = ["--removed"], { cut = "", start = 0 } = {}) => {
    const d = mkdtempSync(join(tmpdir(), "smoke-"));
    wfs(join(d, "stale"), Object.entries(stale).map(([p, n]) => `${p} ${n}\n`).join(""));
    wfs(join(d, "curl"), `#!/bin/bash
while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift 2;; -w) shift 2;; --max-time) max=$2; shift 2;; -s) shift;; *) url=$1; shift;; esac; done
p=/\${url#https://*/}; echo "$p" >> "$D/reads"; echo "$p \${max:-none}" >> "$D/max"; k=$(grep -cxF -- "$p" "$D/reads")
n=$(awk -v p="$p" '$1 == p { print $2 }' "$D/stale")
if [ "$k" -le "\${n:-0}" ]; then printf old > "$out"; printf 299; exit; fi
case "$p" in /s/*) b='<!doctype html>' c=200;; /pkgset/*) b='no such package file' c=404;; /katex/*) b=katex c=200;; /icons/*) b=PNG c=200;; /api/share/me) b='sign in first' c=401;; /api/*) b='cross-site request' c=403;; *) b=none c=404;; esac
printf '%s' "$b" > "$out"; printf '%s' "$c"
if [ "$p" = "$CUT" ] && [ "$k" = 1 ]; then exit 28; fi
`, { mode: 0o755 });
    wfs(join(d, "sleep"), `#!/bin/bash\necho "$1" >> "$D/slept"\n`, { mode: 0o755 });
    wfs(join(d, "slept"), "");
    const r = spawnSync("bash", [fileURLToPath(new URL("./smoke-dev.sh", import.meta.url)), ...args], { encoding: "utf8", env: { ...process.env, PATH: `${d}:${process.env.PATH}`, D: d, CUT: cut, SECONDS: String(start) } });
    const lines = (f) => readFileSync(join(d, f), "utf8").split("\n").filter(Boolean);
    return { status: r.status, out: r.stdout, reads: (p) => lines("reads").filter((l) => l === p).length, slept: lines("slept"), max: (p) => lines("max").filter((l) => l.startsWith(p + " ")).map((l) => l.split(" ")[1]) };
  };
  let r = run({});
  assert.deepEqual([r.status, r.slept, r.out.match(/^smoke ok/gm).length], [0, [], 11], r.out);
  r = run({ "/katex/katex.min.css": 2, "/atlas/": 1 });
  assert.deepEqual([r.status, r.slept, r.reads("/katex/katex.min.css"), r.reads("/atlas/")], [0, ["5", "5"], 3, 2], r.out);
  assert.match(r.out, /smoke ok: \/katex\/katex\.min\.css 200 \(round 2, /);
  assert.deepEqual([r.max("/katex/katex.min.css"), r.max("/api/share/me")], [["15", "15", "15"], ["15"]]);
  // (never right: failed with the same line as ever, the limit one for all)
  r = run({ "/atlas/": 999, "/icons/icon-192.png": 999 });
  assert.deepEqual([r.status, r.slept.length, r.reads("/atlas/"), r.reads("/icons/icon-192.png")], [1, 18, 19, 19], r.out);
  assert.match(r.out, /^SMOKE FAILED: \/atlas\/ answered 299, wanted 404 with "-": old \(still so \d+ s after the start\)$/m);
  assert.match(r.out, /FAILED: 2 smoke checks/);
  // (near the limit: a read again gets only the seconds left; past it, none is made, and a first read still is)
  r = run({ "/katex/katex.min.css": 1 }, [], { start: 79 });
  assert.equal(r.status, 0, r.out);
  assert.ok(r.max("/katex/katex.min.css")[0] === "15" && Number(r.max("/katex/katex.min.css")[1]) <= 10, r.max("/katex/katex.min.css").join());
  r = run({ "/katex/katex.min.css": 1 }, [], { start: 85 });
  assert.deepEqual([r.status, r.reads("/katex/katex.min.css"), r.reads("/icons/icon-192.png")], [1, 1, 1], r.out);
  // (cut off half way: not an answer, though its status and text look right)
  r = run({}, [], { cut: "/katex/katex.min.css" });
  assert.deepEqual([r.status, r.reads("/katex/katex.min.css")], [0, 2], r.out);
  assert.match(r.out, /not yet: \/katex\/katex\.min\.css answered 200 \(curl exited 28\)/);
  r = run({}, [], { cut: "/api/share/me" });
  assert.deepEqual([r.status, r.reads("/api/share/me")], [1, 1], r.out);
  // (the Worker's own answer: asked once)
  r = run({ "/api/share/me": 1 }, []);
  assert.deepEqual([r.status, r.slept, r.reads("/api/share/me"), r.reads("/atlas/")], [1, [], 1, 0], r.out);
});

// ---- the one auto-dev issue
test("issue: comments on the oldest open auto-dev issue, else opens one; never a PR; the text defuses @ and backticks", async () => {
  const calls = [];
  const gh = (open) => ({
    list: async (path) => { calls.push(["GET", path]); return { items: open, complete: true }; },
    send: async (m, path, body) => { calls.push([m, path, body]); return { status: 201, data: { number: 12 } }; },
  });
  assert.equal(await note({ gh: gh([{ number: 9 }, { number: 4 }, { number: 3, pull_request: {} }]), repo: "o/r", title: "t", body: "b" }), "commented #4");
  assert.ok(calls.some(([m, p]) => m === "POST" && p === "/repos/o/r/issues/4/comments"));
  assert.equal(await note({ gh: gh([]), repo: "o/r", title: "t", body: "b" }), "opened #12");
  assert.deepEqual(calls.at(-1)[2].labels, [LABEL]);
  await assert.rejects(note({ gh: { list: async () => ({ items: [], complete: false }) }, repo: "o/r", title: "t", body: "b" }), /weren't all read/);
  const text = noteText({ cloud: CORE0, core: CORE1, n: 38, step: "cf-deploy", deployed: "true", outcome: "rolled back, restore verified", halt: true, reason: "a `x` @someone" }, "The DEV deploy failed", "https://run");
  assert.match(text, /\*\*halted\*\*/);
  assert.doesNotMatch(text, /@someone|`x`/);
  assert.match(text, /never what a failed version wrote/);
});

// ---- the PROD promotion's DEV evidence (dev-evidence.mjs): authoritative status and the artifact, never the payload's word
import { evidence, discover, deployed, since, WORKFLOW, BOT } from "./dev-evidence.mjs";
import { gitOps } from "../auto-dev/git.mjs";
{
  // (master, on its first-parent line: OLD, C (the commit promoted), RAN (a merge of SIDE, where the run was), HEAD)
  const clone = mkdtempSync(join(tmpdir(), "ev-git-"));
  const g = (...a) => {
    const x = spawnSync("git", ["-C", clone, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
    assert.equal(x.status, 0, x.stderr);
    return x.stdout.trim();
  };
  const commit = (m) => { g("commit", "-q", "--allow-empty", "-m", m); return g("rev-parse", "HEAD"); };
  g("init", "-q", "-b", "master");
  const OLD = commit("old"), C = commit("c");
  g("checkout", "-q", "-b", "side"); const SIDE = commit("side");
  g("checkout", "-q", "master"); g("merge", "-q", "--no-ff", "-m", "ran", "side"); const RAN = g("rev-parse", "HEAD"), HEAD = commit("head");
  const REPO = "o/cloud", K = C, E = "0123456789abcdef0123";
  const ENGMAN = Buffer.from(JSON.stringify({ id: E, files: {} }));
  const art = (o = {}) => {
    const dir = mkdtempSync(join(tmpdir(), "ev-"));
    mkdirSync(join(dir, "engine", E), { recursive: true });
    const eng = o.engineBytes ?? ENGMAN;
    wfs(join(dir, "engine", E, "manifest.json"), eng);
    const m = { cloud: C, core: K, runId: "77", engine: E, files: { [`engine/${E}/manifest.json`]: { size: eng.length, sha256: createHash("sha256").update(eng).digest("hex") } }, ...(o.manifest ?? {}) };
    const bytes = Buffer.from(JSON.stringify(m));
    wfs(join(dir, "MANIFEST.json"), bytes);
    const prodMan = join(dir, "prod-engine.json");
    wfs(prodMan, o.prodBytes ?? ENGMAN);
    const decision = join(dir, "..", `${dir.split("/").at(-1)}.decision.json`);
    wfs(decision, o.decisionText ?? JSON.stringify({ repo: REPO, head: RAN, main: C, lock: K, ...(o.decision ?? {}), deploy: { action: "deploy", main: C, core: K, ...(o.deploy ?? {}) } }));
    return { dir, prodMan, decision, msha: createHash("sha256").update(bytes).digest("hex") };
  };
  const world = (o = {}) => {
    const deps = o.deps ?? [{ id: 5, sha: C, environment: "dev-site", creator: { login: BOT }, payload: { run_id: 77, manifest_sha256: o.msha ?? "0".repeat(64), state: "success" } }];
    // (a record's states, newest first; what the API gives has growing ids)
    const statuses = { 5: "success", ...(o.statuses ?? {}) };
    const states = (id) => (statuses[id] ?? "").split(" ").filter(Boolean).map((state, i, a) => ({ id: 100 + a.length - i, state }));
    const run = { path: WORKFLOW, repository: { full_name: REPO }, head_repository: { full_name: REPO }, head_branch: "master", head_sha: C, event: "schedule", status: "completed", conclusion: "success", ...(o.run ?? {}) };
    return {
      get: async (path) => {
        if (path === `/repos/${REPO}/actions/runs/77`) return run;
        throw new Error(path);
      },
      list: async (path) => {
        const s = /\/deployments\/(\d+)\/statuses$/.exec(path);
        if (s) return { items: o.shuffled ? states(s[1]).reverse() : states(s[1]), complete: o.cut !== s[1] };
        if (path === `/repos/${REPO}/actions/runs/77/jobs`) return { items: o.jobs ?? [{ name: "plan", conclusion: "success" }, { name: "deploy", conclusion: "success" }], complete: !o.cutJobs };
        if (path.includes("/artifacts")) return { items: o.arts ?? [{ name: "decision", expired: false }, { name: "release-77", expired: false }], complete: true };
        if (path.includes("&sha=")) return { items: deps.filter((d) => path.endsWith(`&sha=${d.sha}`)), complete: o.cut !== "at" };
        return { items: [...deps, ...(o.others ?? [])], complete: o.cut !== "all" };
      },
    };
  };
  const ev = (o = {}, a = art(o)) => evidence({ gh: world({ msha: a.msha, ...o }), git: gitOps(clone), repo: REPO, cloud: C, core: K, artifact: a.dir, decision: a.decision, engine: E, engineManifest: a.prodMan, ...(o.extra ?? {}) });
  test("evidence: the workflow's own successful deployment, its run green on master at the commit (core and cloud one commit), the artifact and the PROD engine: ok", async () => {
    assert.deepEqual(await ev(), { ok: true, run: "77", deployment: 5, newest: C });
  });
  const attempt = { id: 6, sha: C, payload: { attempt: true, run_id: 77 } };
  test("evidence: DEV has moved on since (every record of the run inactive over its own success), and the run was at a later commit than the one it deployed: ok", async () => {
    const good = { ok: true, run: "77", deployment: 5, newest: C };
    assert.deepEqual(await ev({ statuses: { 5: "inactive success" } }), good);
    assert.deepEqual(await ev({ run: { head_sha: RAN } }), good);
    assert.deepEqual(await ev({ run: { head_sha: HEAD }, statuses: { 5: "inactive success", 6: "inactive success in_progress" }, others: [attempt] }), good);
    assert.deepEqual(await ev({ statuses: { 5: "inactive inactive success" }, shuffled: true }), good);
    // (superseded, and an older failed run of the same commit: that one's records aren't this run's)
    const failed = { id: 4, sha: C, environment: "dev-site", creator: { login: BOT }, payload: { run_id: 76, outcome: "rolled back, restore verified" } };
    const a = art(), mine = { id: 5, sha: C, environment: "dev-site", creator: { login: BOT }, payload: { run_id: 77, manifest_sha256: a.msha } };
    assert.deepEqual(await ev({ deps: [failed, mine], statuses: { 4: "inactive failure", 5: "inactive success" } }, a), good);
  });
  test("evidence: a run whose deploy job didn't run or succeed deployed nothing (a build-only run is green, with both artifacts)", async () => {
    const job = (conclusion) => ({ name: "deploy", conclusion });
    for (const [jobs, re] of [[[job("skipped")], /deploy job is skipped, not one success/], [[], /deploy job is missing/], [[job("failure")], /is failure/], [[job(null)], /not one success/], [[job("success"), job("success")], /is success, success/], [[{ name: "rehearse", conclusion: "success" }], /missing/]]) {
      assert.match((await ev({ jobs })).reasons.join(), re);
    }
    assert.match((await ev({ cutJobs: true })).reasons.join(), /in a list that wasn't all read/);
  });
  test("evidence: who approves is told what DEV deployed since, and master's reverts since", async () => {
    const later = (id, sha, x = {}) => ({ id, sha, environment: "dev-site", creator: { login: BOT }, payload: { run_id: id }, ...x });
    // (the newest that succeeded, not a failed one, an attempt or a record of someone else's)
    const r = await ev({ others: [later(7, RAN), later(8, OLD), later(9, HEAD), later(10, HEAD, { payload: { attempt: true, run_id: 10 } }), later(11, HEAD, { creator: { login: "someone" } })], statuses: { 5: "inactive success", 7: "success", 8: "inactive success", 9: "failure", 10: "success", 11: "success" } });
    assert.deepEqual(r, { ok: true, run: "77", deployment: 5, newest: OLD });
    const git = gitOps(clone), on = (head) => ({ ...git, revParse: () => head });
    assert.deepEqual(since({ git: on(C), cloud: C, newest: C }), [`master has 0 commits after ${C.slice(0, 8)}, 0 of them with "revert" in the subject`]);
    g("checkout", "-q", "--detach", HEAD); const back = commit('Revert "c" `x` <b>'); g("checkout", "-q", "master");
    const said = since({ git: on(back), cloud: C, newest: RAN });
    assert.deepEqual(said.slice(0, 2), [`DEV has deployed ${RAN.slice(0, 8)} since: check why before approving ${C.slice(0, 8)}`, `master has 3 commits after ${C.slice(0, 8)}, 1 of them with "revert" in the subject:`]);
    assert.match(said[2], /^- [0-9a-f]{7,} Revert "c" \?x\? \?b\?$/);
    assert.equal(said.length, 3);
  });
  test("evidence: a failed, a rolled-back and a halted deploy are refused, inactive since or not", async () => {
    for (const s of ["failure", "inactive failure", "inactive", "inactive inactive", "inactive error", "in_progress", "inactive in_progress", "", "success failure", "inactive success failure", "failure success", "inactive failure success", "inactive queued success"]) {
      const r = await ev({ statuses: { 5: s } });
      assert.equal(r.ok, false, s);
      assert.match(r.reasons.join(), /no successful dev-site deployment/, s);
      await assert.rejects(discover({ gh: world({ statuses: { 5: s } }), repo: REPO, cloud: C }), /no successful/, s);
      // (the run's attempt, or its failure record, beside a success)
      const r2 = await ev({ others: [attempt], statuses: { 5: "inactive success", 6: s } });
      assert.match(r2.reasons.join(), /^run 77 also has a (failure|error|in_progress|inactive|status-less|success|queued) record \(6\)$/, s);
    }
    for (const outcome of ["rolled back, restore verified", "rollback failed", "restore check failed", "unknown"]) {
      const r = await ev({ others: [{ id: 6, sha: C, payload: { run_id: 77, outcome, halt: true } }], statuses: { 5: "inactive success", 6: "inactive failure" } });
      assert.match(r.reasons.join(), /also has a failure record \(6\)/, outcome);
    }
    // (the newest state is the one with the highest id, whatever order the answer has)
    assert.equal((await ev({ statuses: { 5: "in_progress success" }, shuffled: true })).ok, false);
    // (a list of statuses that isn't read to its end decides nothing)
    assert.match((await ev({ cut: "5" })).reasons.join(), /the statuses of record 5 weren't all read/);
    assert.match((await ev({ cut: "at" })).reasons.join(), /deployments at that commit weren't all read/);
    assert.match((await ev({ cut: "all" })).reasons.join(), /the dev-site records weren't all read/);
    await assert.rejects(ev({ others: [attempt], statuses: { 6: "success" }, cut: "6" }), /the statuses of record 6 weren't all read/);
    assert.deepEqual([["success"], ["inactive", "success", "in_progress"], [], ["inactive"]].map(deployed), [true, true, false, false]);
  });
  test("evidence: the run's commit is on master's first-parent line and has the promoted one on its own; its decision deployed exactly that one", async () => {
    for (const [o, re] of [
      [{ run: { head_sha: OLD } }, /whose first-parent line doesn't have the cloud commit/],
      [{ run: { head_sha: SIDE } }, /isn't on master's first-parent line/],
      [{ run: { head_sha: undefined } }, /isn't on master's first-parent line/],
      [{ decision: { main: RAN } }, /decision isn't to deploy this cloud and core/],
      [{ decision: { lock: RAN } }, /decision isn't to deploy/],
      [{ decision: { repo: "o/other" } }, /decision isn't to deploy/],
      [{ deploy: { main: RAN } }, /decision isn't to deploy/],
      [{ deploy: { core: RAN } }, /decision isn't to deploy/],
      [{ deploy: { action: "skip" } }, /decision isn't to deploy/],
      [{ decisionText: "{" }, /the decision can't be read/],
      [{ extra: { decision: null } }, /decision is required/],
      [{ extra: { decision: join(clone, "none.json") } }, /the decision can't be read/],
      [{ manifest: { cloud: RAN } }, /MANIFEST isn't this cloud and core/],
      [{ arts: [{ name: "release-77", expired: false }] }, /decision artifact is missing/],
      [{ arts: [{ name: "release-77", expired: false }, { name: "decision", expired: true }] }, /decision artifact is expired/],
    ]) {
      const r = await ev(o);
      assert.equal(r.ok, false, String(re));
      assert.match(r.reasons.join(), re);
    }
    // (a commit that reached master only as a side branch's: the run's line, not its ancestry)
    const a = art({ manifest: { cloud: SIDE, core: SIDE }, decision: { main: SIDE, lock: SIDE }, deploy: { main: SIDE, core: SIDE } });
    const deps = [{ id: 5, sha: SIDE, environment: "dev-site", creator: { login: BOT }, payload: { run_id: 77, manifest_sha256: a.msha } }];
    const r = await ev({ deps, run: { head_sha: RAN }, extra: { cloud: SIDE, core: SIDE } }, a);
    assert.deepEqual(r.reasons, [`run 77 ran at ${RAN.slice(0, 8)}, whose first-parent line doesn't have the cloud commit ${SIDE.slice(0, 8)}`]);
    // (and one that master's head doesn't have at all)
    assert.match((await ev({ extra: { git: { ...gitOps(clone), revParse: () => OLD } } })).reasons.join(), /isn't on master's first-parent line/);
    assert.match((await ev({ extra: { git: { ...gitOps(clone), revParse: () => "-" } } })).reasons.join(), /isn't on master's first-parent line/);
  });
  test("evidence (H3): each authoritative fact refuses on its own; the payload's own state never counts", async () => {
    for (const [o, re] of [
      [{ statuses: { 5: "failure" } }, /no successful dev-site deployment/],
      [{ deps: [{ id: 5, sha: C, environment: "dev-site", creator: { login: "someone" }, payload: { run_id: 77, state: "success" } }] }, /no successful/],
      [{ deps: [{ id: 5, sha: C, environment: "dev-site", creator: { login: BOT }, payload: { attempt: true, run_id: 77 } }] }, /no successful/],
      [{ extra: { core: "3".repeat(40) } }, /isn't the cloud commit/],
      [{ run: { path: ".github/workflows/other.yml" } }, /not \.github\/workflows\/cloud-dev\.yml/],
      [{ run: { head_branch: "feature" } }, /not master/],
      [{ run: { head_sha: "9".repeat(40) } }, /isn't on master's first-parent line/],
      [{ run: { conclusion: "failure" } }, /not completed\/success/],
      [{ run: { status: "in_progress" } }, /not completed\/success/],
      [{ run: { event: "pull_request" } }, /pull_request event/],
      [{ run: { repository: { full_name: "x/fork" } } }, /this repository's own/],
      [{ run: { head_repository: { full_name: "x/fork" } } }, /this repository's own/],
      [{ arts: [] }, /artifact is missing/],
      [{ arts: [{ name: "release-77", expired: true }] }, /expired/],
      [{ others: [{ id: 6, sha: C, payload: { run_id: 77, outcome: "rolled back, restore verified" } }], statuses: { 6: "failure" } }, /also has a failure record/],
    ]) {
      const r = await ev(o);
      assert.equal(r.ok, false, String(re));
      assert.ok(r.reasons.some((x) => re.test(x)), `${re}: ${JSON.stringify(r.reasons)}`);
    }
  });
  test("evidence (H3): the artifact and the PROD engine are required; the MANIFEST's sha, cloud, core, run and engine, and the engine manifest byte for byte", async () => {
    const a = art();
    for (const [extra, re] of [[{ artifact: null }, /artifact is required/], [{ engine: null }, /engine id and its manifest are required/], [{ engineManifest: null }, /required/]]) {
      assert.match((await ev({ extra }, a)).reasons.join(), re);
    }
    assert.match((await ev({ msha: "0".repeat(64) }, a)).reasons.join(), /sha256 isn't the one recorded/);
    for (const [o, re] of [
      [{ manifest: { core: "3".repeat(40) } }, /isn't this cloud and core/],
      [{ manifest: { runId: "78" } }, /from run 78/],
      [{ manifest: { engine: "ffffffffffffffffffff" } }, /isn't the PROD build's/],
      [{ prodBytes: Buffer.from("{}") }, /byte for byte/],
    ]) {
      assert.match((await ev(o)).reasons.join(), re);
    }
    const tampered = art();
    wfs(join(tampered.dir, "engine", E, "manifest.json"), "{\"x\":1}");
    assert.match((await ev({}, tampered)).reasons.join(), /isn't the one its MANIFEST lists/);
  });
  test("discover: names the run to download, and nothing else", async () => {
    assert.equal(await discover({ gh: world(), repo: REPO, cloud: C }), "77");
    await assert.rejects(discover({ gh: world({ statuses: { 5: "failure" } }), repo: REPO, cloud: C }), /no successful/);
  });
}

import { ghCliFetch } from "./dev-evidence.mjs";
test("evidence's gh transport: GET only, GitHub's API only, the status from gh's own message", async () => {
  const seen = [];
  const f = ghCliFetch({ run: (args) => { seen.push(args); return args.at(-1).includes("missing") ? { status: 1, stdout: '{"message":"Not Found"}', stderr: "gh: Not Found (HTTP 404)" } : { status: 0, stdout: '{"a":1}', stderr: "" }; } });
  const ok = await f("https://api.github.com/repos/o/r/x?per_page=100");
  assert.deepEqual([ok.status, await ok.text()], [200, '{"a":1}']);
  assert.equal(seen[0].at(-1), "/repos/o/r/x?per_page=100");
  assert.equal((await f("https://api.github.com/repos/o/r/missing")).status, 404);
  await assert.rejects(f("https://api.github.com/x", { method: "POST" }), /reads only/);
  await assert.rejects(f("https://example.com/x"), /not the GitHub API/);
});
test("gh transport, records mode: only POST to a repository's /deployments and /deployments/<id>/statuses, the body on stdin; GET still reads", async () => {
  const seen = [];
  const f = ghCliFetch({ records: true, run: (args, input) => { seen.push([args, input]); return { status: 0, stdout: '{"id":9}', stderr: "" }; } });
  const r = await f("https://api.github.com/repos/o/cloud/deployments", { method: "POST", body: '{"ref":"x"}' });
  assert.equal(r.status, 201);
  assert.deepEqual(seen[0], [["api", "-X", "POST", "-H", "Accept: application/vnd.github+json", "/repos/o/cloud/deployments", "--input", "-"], '{"ref":"x"}']);
  assert.equal((await f("https://api.github.com/repos/o/cloud/deployments/12/statuses", { method: "POST", body: "{}" })).status, 201);
  assert.equal((await f("https://api.github.com/repos/o/cloud/deployments?environment=dev-site")).status, 200);
  for (const [url, method] of [["https://api.github.com/repos/o/cloud/pulls/9/merge", "PUT"], ["https://api.github.com/repos/o/cloud/git/refs", "POST"], ["https://api.github.com/repos/o/cloud/deployments/12", "DELETE"], ["https://api.github.com/repos/o/cloud/deployments?x=1", "POST"], ["https://api.github.com/repos/o/cloud/issues", "POST"]]) {
    await assert.rejects(f(url, { method, body: "{}" }), /writes only a dev-site record/, `${method} ${url}`);
  }
  await assert.rejects(ghCliFetch()("https://api.github.com/repos/o/cloud/deployments", { method: "POST", body: "{}" }), /reads only/, "the default stays read-only");
  const failed = ghCliFetch({ records: true, run: () => ({ status: 1, stdout: "{}", stderr: "gh: Resource not accessible by integration (HTTP 403)" }) });
  assert.equal((await failed("https://api.github.com/repos/o/cloud/deployments", { method: "POST", body: "{}" })).status, 403);
});

test("DEV_SECRETS is exactly the reviewed DEV control data's secret bindings (dev-output.expected.json), sorted", async () => {
  const { readFileSync } = await import("node:fs");
  const expected = JSON.parse(readFileSync(new URL("./dev-output.expected.json", import.meta.url), "utf8"));
  const declared = Object.entries(expected.worker.env).filter(([, b]) => b.type === "secret").map(([k]) => k).sort();
  assert.deepEqual(DEV_SECRETS, declared);
});

test("after (Dec 9): a live read that lags the deploy is read again, every 5 s up to 90 s, before deployed is unknown", async () => {
  const P = { version: V0 };
  let t = 0, reads = 0;
  const ck = { now: () => t, sleep: async (ms) => { t += ms; } };
  // (the prior version reads live twice, then this run's: deployed true after 10 s, no reason)
  const lag = { ownedBy: async () => null, activeVersion: async () => (++reads <= 2 ? V0 : V1) };
  const r = await after({ priorState: P, cf: lag, message: MSG, deployLog: LOG(V1), ...ck });
  assert.deepEqual([r.deployed, r.ours, r.live, t, reads], ["true", V1, V1, 10000, 3]);
  assert.equal(r.reason, undefined);
  // (a read that fails meanwhile is only another miss, and the next read decides)
  t = 0; reads = 0;
  const flaky = { ownedBy: async () => null, activeVersion: async () => { reads++; if (reads === 2) throw new Error("503"); return reads >= 3 ? V1 : V0; } };
  assert.equal((await after({ priorState: P, cf: flaky, message: MSG, deployLog: LOG(V1), ...ck })).deployed, "true");
  // (nothing identified as ours: no re-reads at all, deployed unknown at once)
  t = 0; reads = 0;
  const other = { ownedBy: async () => null, activeVersion: async () => { reads++; return V2; } };
  const o = await after({ priorState: P, cf: other, message: MSG, deployLog: "", ...ck });
  assert.deepEqual([o.deployed, o.ours, t, reads], ["unknown", null, 0, 1]);
  // (live already ours: one read, no sleep)
  t = 0; reads = 0;
  const now1 = { ownedBy: async () => null, activeVersion: async () => { reads++; return V1; } };
  const n1 = await after({ priorState: P, cf: now1, message: MSG, deployLog: LOG(V1), ...ck });
  assert.deepEqual([n1.deployed, t, reads], ["true", 0, 1]);
});

// ---- the site's own answers while its database is silent, by the programs that DEV serves
test("a silent database: DEV's deploy stops at the compat gate, before anything is deployed; the smoke checks alone wouldn't see it", async () => {
  const d = mkdtempSync(join(tmpdir(), "silent-"));
  try {
    const at = (f) => JSON.stringify(fileURLToPath(new URL(f, import.meta.url)));
    wfs(join(d, "in.ts"), `export { handleSync } from ${at("../sync/server.ts")};\nexport { handleShare } from ${at("../share/server.ts")};\n`);
    const b = spawnSync("bun", ["build", join(d, "in.ts"), "--format", "esm", "--target", "browser", "--outfile", join(d, "out.mjs")], { encoding: "utf8" });
    assert.equal(b.status, 0, b.stderr);
    const { handleSync, handleShare } = await import(join(d, "out.mjs"));
    let asked = 0;
    const fail = async () => { asked++; throw new Error("D1_ERROR: no answer"); }, one = { bind: () => one, first: fail, all: fail, run: fail, raw: fail }, limit = { limit: async () => ({ success: true }) };
    const SHARE_DB = { prepare: () => one, batch: fail };
    const env = { SHARE_DB, SHARE_BUCKET: {}, SHARE_DEV: "1", AUTH_PROVIDER: "workos", AUTH_ENV: "dev", AUTH_ORIGIN: "https://dev.sagebrush.space", SYNC_ACCOUNT: {}, SYNC_DOC: {}, SYNC_PREAUTH: limit, SYNC_INGRESS_IP: limit, SYNC_ACCOUNT_INGRESS: limit };
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
    const site = async (url, init) => { const q = new Request(url, { headers: init?.headers }); return (await handleSync(q, env, ctx)) ?? (await handleShare(q, env, ctx)) ?? new Response("not here", { status: 404 }); };
    const f = await readFloors("https://dev.sagebrush.space", site);
    assert.equal(f.ok, false); assert.match(f.reason, /client-floor answered 503, not 200/); assert.ok(asked > 0);
    // (what smoke-dev.sh asks of the two programs, read from it: signed out, they answer without the database)
    const smoke = [...readFileSync(new URL("./smoke-dev.sh", import.meta.url), "utf8").matchAll(/^smoke (\/api\/\S+) (\d+) '([^']+)'$/gm)].map((m) => m.slice(1));
    assert.deepEqual(smoke.map(([p]) => p), ["/api/share/me", "/api/sync/v1/account"]);
    for (const [p, status, text] of smoke) { const r = await site(`https://dev.sagebrush.space${p}`); assert.equal(r.status, Number(status), p); assert.ok((await r.text()).includes(text), p); }
    // (the gate comes before the first change)
    const yml = readFileSync(new URL("../../../.github/workflows/cloud-dev.yml", import.meta.url), "utf8"), gate = yml.indexOf("gates.mjs compat https://dev.sagebrush.space");
    assert.ok(gate > 0 && gate < yml.indexOf("d1-migrate.mjs plan --mode dev") && gate < yml.indexOf("npx cf deploy --prebuilt --mode dev --secrets-file"));
  } finally { rmSync(d, { recursive: true, force: true }); }
});
