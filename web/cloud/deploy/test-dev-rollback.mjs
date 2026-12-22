// ci: web-sync.11 order=47
// A person's rollback of one DEV Worker (dev-rollback.mjs, cloud-dev-rollback.yml; Dec 9 2026), on a fake Cloudflare
// API, a fake clock and a fake site: no network, no credential.
//   node web/cloud/deploy/test-dev-rollback.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validate, rollback, publicCheck, recordLines, WORKERS, NEXT, REASON_MAX } from "./dev-rollback.mjs";
import { cfApi, VERIFY_WAIT_MS, VERIFY_POLL_MS, SITE } from "./dev-state.mjs";

const V0 = "00000000-0000-4000-8000-000000000000", V1 = "11111111-1111-4111-8111-111111111111";
const ACCT = "c".repeat(32);
const SCRIPT = fileURLToPath(new URL("./dev-rollback.mjs", import.meta.url));

// ---- a fake clock: sleep moves it on; each read of the live version takes `took` ms
function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { t += ms; }, tick: (ms) => { t += ms; }, at: () => t };
}

// ---- a fake Worker: the live version; a rollback lands after `lag` further reads; calls recorded
function fakeWorker({ live = V1, lag = 0, never = false, rollbackError = null, readErrors = 0, c = null, took = 0 } = {}) {
  const s = { live, target: null, reads: 0, posts: [], pending: 0, readErrors };
  const cf = {
    async activeVersion() {
      s.reads++;
      if (c) c.tick(took);
      if (s.readErrors > 0) { s.readErrors--; throw new Error("GET sagebrush-site-dev/deployments: 503"); }
      if (s.target && !never) { if (s.pending > 0) s.pending--; else s.live = s.target; }
      return s.live;
    },
    async rollbackTo(v) {
      s.posts.push(v);
      if (rollbackError) throw new Error(rollbackError);
      s.target = v;
      s.pending = lag;
    },
  };
  return { cf, s };
}

test("validate: only the two DEV Workers, a full lowercase version id, a reason; refusals never echo the value", () => {
  assert.deepEqual(WORKERS, ["sagebrush-site-dev", "sagebrush-keys-dev"]);
  assert.deepEqual(validate({ worker: "sagebrush-site-dev", version: V0, reason: "  baseline after run 48350159035  " }), { worker: "sagebrush-site-dev", version: V0, reason: "baseline after run 48350159035" });
  assert.equal(validate({ worker: "sagebrush-keys-dev", version: V1, reason: "x" }).worker, "sagebrush-keys-dev");
  for (const worker of ["sagebrush-site", "sagebrush-site-prod", "sagebrush-files-dev", "", undefined, "sagebrush-site-dev "]) assert.throws(() => validate({ worker, version: V0, reason: "r" }), /the worker isn't one of/, String(worker));
  const bad = ["ABCDEF01-0000-4000-8000-000000000000", V0 + "\n", " " + V0, V0.slice(0, -1), V0 + "0", V0.replace(/-/g, ""), "00000000-0000-4000-8000-00000000000g", `${V0}; rm -rf /`, "$(id)", "", undefined, 7];
  for (const version of bad) assert.throws(() => validate({ worker: "sagebrush-site-dev", version, reason: "r" }), (e) => /isn't a full Cloudflare version id/.test(e.message) && !(typeof version === "string" && version.length > 3 && e.message.includes(version)), JSON.stringify(version));
  for (const reason of ["", "   ", undefined, null]) assert.throws(() => validate({ worker: "sagebrush-site-dev", version: V0, reason }), /no reason given/);
  assert.throws(() => validate({ worker: "sagebrush-site-dev", version: V0, reason: "x".repeat(REASON_MAX + 1) }), /longer than/);
  // (every refusal at once)
  assert.throws(() => validate({ worker: "x", version: "y", reason: "" }), /worker.*version.*reason/);
});

test("rollback: the version already live is nothing to do: no rollback, success", async () => {
  const { cf, s } = fakeWorker({ live: V0 });
  const r = await rollback({ worker: "sagebrush-site-dev", version: V0, cf, sleep: async () => assert.fail("no wait") });
  assert.deepEqual(s.posts, []);
  assert.equal(r.outcome, "already live");
  assert.equal(r.ok, true);
  assert.equal(r.before, V0);
  assert.equal(r.after, V0);
  assert.match(r.reason, /already live: nothing to do/);
});

test("rollback: the live version unreadable at first: nothing done, not ok", async () => {
  const { cf, s } = fakeWorker({ readErrors: 1 });
  const r = await rollback({ worker: "sagebrush-site-dev", version: V0, cf });
  assert.deepEqual(s.posts, []);
  assert.equal(r.outcome, "unknown");
  assert.equal(r.ok, false);
  assert.match(r.reason, /can't be read.*503.*nothing done/);
});

test("rollback: read back on the poll, until the version named is live after a lag", async () => {
  const c = clock();
  const { cf, s } = fakeWorker({ live: V1, lag: 3 });
  const r = await rollback({ worker: "sagebrush-site-dev", version: V0, cf, now: c.now, sleep: c.sleep });
  assert.deepEqual(s.posts, [V0]);
  assert.equal(r.outcome, "rolled back, read back");
  assert.equal(r.ok, true);
  assert.equal(r.before, V1);
  assert.equal(r.after, V0);
  assert.equal(r.reads, 4);
  assert.equal(c.at(), 3 * VERIFY_POLL_MS);
  // (no lag: one read, no wait)
  const d = fakeWorker({ live: V1 });
  const r2 = await rollback({ worker: "sagebrush-site-dev", version: V0, cf: d.cf, sleep: async () => assert.fail("no wait") });
  assert.equal(r2.reads, 1);
  assert.equal(r2.ok, true);
  // (a failed read during the read-back is one more read, not a failure)
  const e = fakeWorker({ live: V1, lag: 1 });
  const ce = clock();
  const orig = e.cf.activeVersion;
  let n = 0;
  e.cf.activeVersion = async () => { n++; if (n === 2) throw new Error("GET: 502"); return orig(); };
  const r3 = await rollback({ worker: "sagebrush-site-dev", version: V0, cf: e.cf, now: ce.now, sleep: ce.sleep });
  assert.equal(r3.ok, true, JSON.stringify(r3));
});

test("rollback: the version never live: a failure after 90 s on the fake clock, every 5 s, no read past the limit", async () => {
  assert.equal(VERIFY_WAIT_MS, 90000);
  assert.equal(VERIFY_POLL_MS, 5000);
  const c = clock();
  const { cf, s } = fakeWorker({ live: V1, never: true });
  const r = await rollback({ worker: "sagebrush-site-dev", version: V0, cf, now: c.now, sleep: c.sleep });
  assert.equal(r.outcome, "read-back failed");
  assert.equal(r.ok, false);
  assert.equal(r.after, V1);
  assert.equal(c.at(), VERIFY_WAIT_MS);
  assert.equal(r.reads, VERIFY_WAIT_MS / VERIFY_POLL_MS + 1);
  assert.equal(s.reads, r.reads + 1, "the before read, then the read-back's");
  assert.match(r.reason, new RegExp(`the live version is ${V1}, not ${V0}, after 90 s and 19 reads`));
  // (slow reads: none starts once a poll would pass the limit)
  const c2 = clock();
  const w2 = fakeWorker({ live: V1, never: true, c: c2, took: 2000 });
  const r2 = await rollback({ worker: "sagebrush-site-dev", version: V0, cf: w2.cf, now: c2.now, sleep: c2.sleep });
  assert.equal(r2.ok, false);
  assert.ok(c2.at() <= VERIFY_WAIT_MS + 2000 + 2000, `${c2.at()}`);
  // (unreadable to the end: said so)
  const c3 = clock();
  const w3 = fakeWorker({ live: V1 });
  const r3 = await rollback({ worker: "sagebrush-site-dev", version: V0, cf: { activeVersion: async () => { if (w3.s.posts.length) throw new Error("GET: 500"); return V1; }, rollbackTo: w3.cf.rollbackTo }, now: c3.now, sleep: c3.sleep });
  assert.equal(r3.outcome, "read-back failed");
  assert.match(r3.reason, /unreadable \(GET: 500\)/);
});

test("rollback: rollbackTo's error is surfaced, with what is live read once; no read-back loop", async () => {
  const { cf, s } = fakeWorker({ live: V1, rollbackError: "POST sagebrush-site-dev/deployments: 403" });
  const r = await rollback({ worker: "sagebrush-site-dev", version: V0, cf, sleep: async () => assert.fail("no wait") });
  assert.equal(r.outcome, "rollback failed");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "POST sagebrush-site-dev/deployments: 403");
  assert.equal(r.after, V1);
  assert.equal(s.reads, 2);
  // (the request landed but its response failed, e.g. a timeout: the version named live is a success, the error kept)
  const t = fakeWorker({ live: V1 });
  t.cf.rollbackTo = async (v) => { t.s.posts.push(v); t.s.target = v; throw new Error("POST sagebrush-site-dev/deployments: timeout"); };
  const r2 = await rollback({ worker: "sagebrush-site-dev", version: V0, cf: t.cf, sleep: async () => assert.fail("no wait") });
  assert.equal(r2.outcome, "rolled back, read back");
  assert.equal(r2.ok, true);
  assert.equal(r2.after, V0);
  assert.match(r2.reason, /reported an error \(POST .*timeout\), but .* is live/);
});

test("rollback: a timer that wakes past the limit starts no read; a version seen only after it is a failure", async () => {
  // (a read ends at 85 s; the next wake is at 90.001 s; the version would be live on that read)
  let t = 0, reads = 0;
  const cf = {
    async activeVersion() { reads++; if (reads === 1) return V1; t = reads === 2 ? 85000 : t; return t > VERIFY_WAIT_MS ? V0 : V1; },
    async rollbackTo() {},
  };
  const r = await rollback({ worker: "sagebrush-site-dev", version: V0, cf, now: () => t, sleep: async () => { t += 5001; } });
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.equal(r.outcome, "read-back failed");
  assert.equal(r.after, V1);
  assert.equal(reads, 2, "the before read and one read-back, none after the wake past 90 s");
});

test("rollback through cfApi: the keys Worker's own path, one POST of the version at 100%, the token in no message", async () => {
  const calls = [];
  let live = V1, postStatus = 200;
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url), m = init.method ?? "GET";
    calls.push(`${m} ${u.pathname}`);
    assert.equal(u.pathname.startsWith(`/client/v4/accounts/${ACCT}/workers/scripts/sagebrush-keys-dev/`), true, u.pathname);
    const json = (status, result) => ({ status, json: async () => ({ success: status === 200, result }) });
    if (m === "GET") return json(200, { deployments: [{ created_on: "2026-12-09T10:00:00Z", versions: [{ version_id: live, percentage: 100 }] }] });
    assert.deepEqual(JSON.parse(init.body), { strategy: "percentage", versions: [{ version_id: V0, percentage: 100 }] });
    if (postStatus !== 200) return json(postStatus, null);
    live = V0;
    return json(200, {});
  };
  const cf = cfApi({ token: "secret-token-value", account: ACCT, fetchImpl, worker: "sagebrush-keys-dev" });
  const r = await rollback({ worker: "sagebrush-keys-dev", version: V0, cf });
  assert.equal(r.ok, true);
  assert.deepEqual(calls.filter((x) => x.startsWith("POST")).length, 1);
  live = V1; postStatus = 403;
  const f = await rollback({ worker: "sagebrush-keys-dev", version: V0, cf });
  assert.equal(f.outcome, "rollback failed");
  assert.match(f.reason, /POST sagebrush-keys-dev\/deployments: 403/);
  assert.doesNotMatch(JSON.stringify(f), /secret-token-value/);
  assert.throws(() => cfApi({ token: "t", account: ACCT, worker: "sagebrush-site" }), /not a Worker/);
});

test("publicCheck: the site's /api/version n and core, the keys Worker's /healthz; reported, never thrown", async () => {
  const stamp = { core: "a".repeat(40), n: 37, built: "2026-12-09T10:00:00.000Z" };
  const site = async (url) => { assert.equal(String(url), `${SITE}/api/version`); return new Response(JSON.stringify(stamp), { status: 200 }); };
  assert.equal(await publicCheck("sagebrush-site-dev", { fetchImpl: site }), `${SITE}/api/version: n37, core ${"a".repeat(12)}, built ${stamp.built}`);
  assert.match(await publicCheck("sagebrush-site-dev", { fetchImpl: async () => new Response("no", { status: 502 }) }), /answered 502/);
  assert.match(await publicCheck("sagebrush-site-dev", { fetchImpl: async () => new Response("{}", { status: 200 }) }), /isn't \{core, n, built\}/);
  assert.match(await publicCheck("sagebrush-site-dev", { fetchImpl: async () => { throw new Error("boom"); } }), /failed: boom/);
  assert.equal(await publicCheck("sagebrush-keys-dev", { healthImpl: async () => ({ state: "ok", reason: "keys ok" }) }), "keys ok");
  assert.match(await publicCheck("sagebrush-keys-dev", { healthImpl: async () => { throw new Error("x"); } }), /health check failed: x/);
});

test("recordLines: the facts, the halt and baseline untouched, and the next step (resume) only after a success", () => {
  const base = { worker: "sagebrush-site-dev", version: V0, reason: "baseline", actor: "someone", runUrl: "https://example/run/1", job: "success", check: "n37" };
  const ok = recordLines({ ...base, result: { worker: "sagebrush-site-dev", version: V0, before: V1, after: V0, reads: 2, outcome: "rolled back, read back", ok: true } });
  assert.equal(ok.ok, true);
  assert.match(ok.head, /rolled back, read back$/);
  for (const want of [`live before: ${V1}`, `live after: ${V0} (2 reads)`, "reason given: baseline", "dispatched by: someone", "run: https://example/run/1", "DEV's answer (reported only): n37", "halt and baseline: untouched (this workflow records no deployment and clears no halt)", `next: ${NEXT}`]) assert.ok(ok.lines.includes(want), want);
  assert.match(NEXT, /cloud-dev mode=deploy resume=true/);
  const bad = recordLines({ ...base, result: { worker: "sagebrush-site-dev", version: V0, before: V1, after: V1, reads: 19, outcome: "read-back failed", ok: false, reason: "r" } });
  assert.equal(bad.ok, false);
  assert.match(bad.head, /FAILED/);
  assert.ok(!bad.lines.some((l) => l.includes("resume=true")));
  const none = recordLines({ ...base, job: "failure", result: null });
  assert.equal(none.ok, false);
  assert.match(none.head, /no result \(the rollback job failure/);
});

test("the CLI: inputs only from the environment; a refused input exits 1 before any credential is needed; report without a result exits 1", () => {
  const run = (args, env) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  const ok = run(["validate"], { ROLLBACK_WORKER: "sagebrush-site-dev", ROLLBACK_VERSION: V0, ROLLBACK_REASON: "r" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /inputs: sagebrush-site-dev to 0{8}/);
  const bad = run(["validate"], { ROLLBACK_WORKER: "sagebrush-site-dev", ROLLBACK_VERSION: "$(touch /tmp/x)", ROLLBACK_REASON: "r" });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /isn't a full Cloudflare version id/);
  const roll = run(["roll"], { ROLLBACK_WORKER: "sagebrush-site-prod", ROLLBACK_VERSION: V0, ROLLBACK_REASON: "r" });
  assert.equal(roll.status, 1);
  assert.match(roll.stderr, /the worker isn't one of/);
  // (valid inputs, no token: cfApi refuses before any request)
  const noTok = run(["roll"], { ROLLBACK_WORKER: "sagebrush-site-dev", ROLLBACK_VERSION: V0, ROLLBACK_REASON: "r" });
  assert.equal(noTok.status, 1);
  assert.match(noTok.stderr, /CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID/);
  // (no result, or one for another version: the summary says so, no comment is attempted (no REPO), exit 1)
  const rep = run(["report"], { ROLLBACK_WORKER: "sagebrush-site-dev", ROLLBACK_VERSION: V0, ROLLBACK_REASON: "r @someone `x`", ROLLBACK_JOB: "failure", ROLLBACK_RESULT: JSON.stringify({ worker: "sagebrush-site-dev", version: V1, ok: true }) });
  assert.equal(rep.status, 1);
  assert.match(rep.stdout, /no result \(the rollback job failure/);
  assert.match(rep.stdout, /reason given: r @​someone 'x'/);
  assert.equal(run([], {}).status, 64);
  assert.equal(run(["roll", "extra"], {}).status, 64);
});
