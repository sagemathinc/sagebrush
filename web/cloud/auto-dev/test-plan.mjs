// ci: web-sync.11 order=41
// The cycle's decision on a fake GitHub API and fake git: pagination (a review's N3), which ci run makes master green,
// the pins, the release n and master's history, the switch, the checkout guard, and the plan job's outputs.
//   node --test web/cloud/auto-dev/test-plan.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "./github.mjs";
import { planCycle, inputsFrom, REQUIRED_JOBS, CANDIDATE_DEPTH, TOOLING_PATHS } from "./plan.mjs";
import { SOURCE_BASE, EXCLUDE_V2, sourceAt } from "./pins.mjs";
import { gitOps } from "./git.mjs";
import { FLAG } from "./flag.mjs";

const REPO = "sagemathinc/sagebrush";
const S = (c) => c.repeat(40);
const M = S("3"), SEED = S("4"), CORE0 = S("5"), OLD = S("7"), DEP = S("8");

// a fake API: GET routes (a list route answers per page); every other request recorded
function fakeApi({ routes = {}, lists = {} } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url), method = init.method ?? "GET";
    calls.push([method, u.pathname + u.search]);
    const reply = (status, data) => ({ status, text: async () => JSON.stringify(data) });
    if (method !== "GET") return reply(201, {});
    const path = u.pathname + u.search;
    const page = Number(u.searchParams.get("page") ?? 0);
    u.searchParams.delete("page"); u.searchParams.delete("per_page");
    const base = u.pathname + (u.searchParams.toString() ? "?" + u.searchParams.toString() : "");
    if (page && base in lists) {
      const { items, key, total } = lists[base];
      const got = items.slice((page - 1) * 100, page * 100);
      return reply(200, key ? { total_count: total ?? items.length, [key]: got } : got);
    }
    if (path in routes) return reply(200, routes[path]);
    return reply(404, { message: "Not Found" });
  };
  return { gh: makeGitHub({ token: "t".repeat(40), fetch }), calls };
}

test("github: a list is read page by page to its total; a cut-off list says so; stop ends it", async () => {
  const items = Array.from({ length: 250 }, (_, i) => ({ i }));
  const { gh } = fakeApi({ lists: { "/x?a=1": { items, key: "runs" } } });
  assert.deepEqual(await gh.list("/x?a=1", "runs").then((r) => [r.items.length, r.complete]), [250, true]);
  assert.deepEqual(await gh.list("/x?a=1", "runs", { maxPages: 2 }).then((r) => [r.items.length, r.complete]), [200, false]);
  const { gh: g2 } = fakeApi({ lists: { "/x?a=1": { items, key: "runs", total: 999 } } });
  assert.equal((await g2.list("/x?a=1", "runs")).complete, false, "total_count beyond what exists");
});

// fake git: everything descends from everything older in this order, all on master's first-parent line
const ORDER = [CORE0, SEED, OLD, DEP, M];
const PIN_RULE = 'export const SOURCE_PATHS = [\n  "engine",\n];\nh.update("wasm-source v1\\n");\n';
const OWN_PINS = JSON.stringify({ v: 1, source: createHash("sha256").update("wasm-source v1\n").update(`engine ${"e".repeat(40)}\n`).digest("hex"), modules: {} });
const MIG = [{ name: "web/share/migrations/0001_init.sql", sha256: "1".repeat(64) }];
const git = (over = {}) => ({
  has: (r) => ORDER.includes(r),
  isAncestor: (a, b) => ORDER.indexOf(a) <= ORDER.indexOf(b),
  isFirstParentAncestor: (a, b) => ORDER.includes(a) && ORDER.indexOf(a) <= ORDER.indexOf(b),
  firstParents: (rev, max) => ORDER.slice(0, ORDER.indexOf(rev) + 1).reverse().slice(0, max),
  show: (rev, path) => (path === "wasm/pins.json" ? OWN_PINS : path === "scripts/wasm-modules.mjs" ? PIN_RULE : path === FLAG ? '{"enabled": true}\n' : path === "web/cloud/site/src/index.ts" ? "handleVersion(request, BUILD_ID)" : ""),
  revParse: (spec) => (spec.endsWith("^{commit}") ? (ORDER.includes(spec.slice(0, -9)) ? spec.slice(0, -9) : "-") : "e".repeat(40)),
  diffNames: () => [],
  migrations: () => MIG,
  ...over,
});
// (the release n: one per commit on the fake line, the seed's frozen 63 below every derived one)
const N = { [OLD]: 70, [DEP]: 75, [M]: 80 };
const nOf = (m) => { if (!(m in N)) throw new Error(`${m.slice(0, 8)} isn't on master's first-parent line`); return N[m]; };
const run = (o) => ({ id: 50, name: "ci", event: "push", head_branch: "master", head_sha: M, run_attempt: 1, status: "completed", conclusion: "success", ...o });
const JOBS = REQUIRED_JOBS.map((name) => ({ name, conclusion: "success" }));
const SEEDREC = { id: 1, creator: "wstein-agents", payload: { cloud: SEED, core: CORE0, n: 63, seed: true, migrations_applied: MIG }, state: "success" };
// (runs: M's push runs; older: the push runs of commits before M, by commit (none by default, as for a commit whose run
// a newer push replaced); jobsOf: a run's jobs by its id, JOBS by default)
function world({ runs = [run({})], jobs = JOBS, records = [SEEDREC], older = {}, jobsOf = {} } = {}) {
  const routes = { [`/repos/${REPO}/branches/master`]: { commit: { sha: M } } };
  const lists = {
    [`/repos/${REPO}/deployments?environment=dev-site`]: { items: records.map((r) => ({ id: r.id, creator: { login: r.creator }, payload: r.payload })) },
  };
  const at = { ...Object.fromEntries(ORDER.map((c) => [c, []])), ...older, [M]: runs };
  for (const [c, rs] of Object.entries(at)) {
    lists[`/repos/${REPO}/actions/runs?head_sha=${c}&event=push&branch=master`] = { items: rs, key: "workflow_runs" };
    for (const r of rs) lists[`/repos/${REPO}/actions/runs/${r.id}/attempts/1/jobs`] = { items: jobsOf[r.id] ?? jobs, key: "jobs" };
  }
  for (const r of records) routes[`/repos/${REPO}/deployments/${r.id}/statuses?per_page=1`] = [{ state: r.state }];
  return { routes, lists };
}
// (sourceFetch: master's source manifests, none published unless a test serves one)
const NO_MANIFEST = async () => new Response("", { status: 404 });
const plan = (w = world(), o = {}) => planCycle({ ...fakeApi(w), git: git(o.git), repo: REPO, nOf: o.nOf ?? nOf, sourceFetch: o.sourceFetch ?? NO_MANIFEST, inputs: o.inputs });

test("plan: master green over the seed deploys master's head, with its n; the decision's core is M itself", async () => {
  const d = await plan();
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.main, d.lock, d.deploy.main, d.deploy.core, d.deploy.n], [M, M, M, M, 80]);
  assert.deepEqual(d.deploy.baseline, { cloud: SEED, core: CORE0, seed: true, n: 63, worker_version: null, stamp: false });
  assert.equal(d.enabled, true);
});

test("plan: only master's own push run of ci counts, read from the API: a pull request's, another branch's, another workflow's or another commit's isn't one", async () => {
  for (const o of [{ event: "pull_request" }, { head_branch: "feature" }, { name: "app" }, { head_sha: OLD }]) {
    const d = await plan(world({ runs: [run(o)] }));
    assert.equal(d.deploy.action, "skip", JSON.stringify(o));
    assert.match(d.deploy.reason, /no push run of ci/);
  }
});
test("plan: a re-run, a run still going, a red run, or a required job missing or red: no deploy", async () => {
  assert.match((await plan(world({ runs: [run({ run_attempt: 2 })] }))).deploy.reason, /re-run/);
  assert.match((await plan(world({ runs: [run({ status: "in_progress", conclusion: null })] }))).deploy.reason, /in_progress/);
  assert.match((await plan(world({ runs: [run({ conclusion: "failure" })] }))).deploy.reason, /concluded failure/);
  assert.match((await plan(world({ jobs: JOBS.slice(1) }))).deploy.reason, new RegExp(`job ${REQUIRED_JOBS[0].replace(/[()]/g, "\\$&")} x0`));
  assert.match((await plan(world({ jobs: JOBS.map((j, i) => (i === 2 ? { ...j, conclusion: "failure" } : j)) }))).deploy.reason, /failure/);
});
test("plan: master's runs not all read (N3) waits", async () => {
  const w = world({ runs: Array.from({ length: 1001 }, (_, i) => run({ id: 100 + i, name: "other" })) });
  assert.match((await plan(w)).deploy.reason, /weren't all read/);
});

test("plan, the candidate: M's run still going, the commit before it green: that commit is deployed, built and recorded, with its own n", async () => {
  const d = await plan(world({ runs: [run({ status: "in_progress", conclusion: null })], older: { [DEP]: [run({ id: 61, head_sha: DEP })] } }));
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.head, d.main, d.lock, d.deploy.main, d.deploy.core, d.deploy.n], [M, DEP, DEP, DEP, DEP, 75]);
  assert.equal(d.candidate.behind, 1);
  assert.equal(d.candidate.skipped[0].commit, M);
  assert.match(d.candidate.skipped[0].reason, /in_progress/);
  // (M green: M itself, nothing skipped)
  const m = await plan(world({ older: { [DEP]: [run({ id: 61, head_sha: DEP })] } }));
  assert.deepEqual([m.main, m.candidate.behind, m.candidate.skipped.length, m.deploy.n], [M, 0, 0, 80]);
});

test("plan, the candidate: past a red run and a commit with no run (its pending run replaced); each older commit judged by the same rules", async () => {
  const d = await plan(world({ runs: [], older: { [DEP]: [run({ id: 61, head_sha: DEP, conclusion: "failure" })], [OLD]: [run({ id: 62, head_sha: OLD })] } }));
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.main, d.deploy.n, d.candidate.behind], [OLD, 70, 2]);
  assert.deepEqual(d.candidate.skipped.map((s) => s.commit), [M, DEP]);
  // (an older commit's re-run, or a required job missing from it, doesn't make it a candidate either)
  for (const older of [{ [DEP]: [run({ id: 61, head_sha: DEP, run_attempt: 2 })] }, { [DEP]: [run({ id: 61, head_sha: DEP })] }]) {
    const e = await plan(world({ runs: [], older, jobsOf: { 61: JOBS.slice(1) } }));
    assert.equal(e.main, M, JSON.stringify(older));
    assert.equal(e.deploy.action, "skip");
    assert.match(e.deploy.reason, /no push run of ci at 33333333/);
  }
});

test("plan, the candidate: never the baseline's commit or anything older; none ready: M itself, with M's own reason", async () => {
  // (DEV runs DEP: OLD is green but older, so nothing is new to deploy)
  const rec = { id: 2, creator: "github-actions[bot]", payload: { cloud: DEP, core: DEP, n: 75, migrations_applied: MIG }, state: "success" };
  const d = await plan(world({ runs: [run({ status: "queued", conclusion: null })], records: [rec, SEEDREC], older: { [OLD]: [run({ id: 62, head_sha: OLD })] } }));
  assert.equal(d.deploy.action, "skip");
  assert.equal(d.main, M);
  assert.match(d.deploy.reason, /queued/);
  assert.deepEqual(d.candidate.skipped.map((s) => s.commit), [M]);
  assert.equal(d.candidate.behind, 0);
});

test("plan, the candidate: looked for at most CANDIDATE_DEPTH commits back; a green commit whose wasm pins aren't its own build is passed over", async () => {
  let asked = null;
  await plan(world(), { git: { firstParents: (rev, max) => ((asked = max), git().firstParents(rev, max)) } });
  assert.equal(asked, CANDIDATE_DEPTH);
  const stale = JSON.stringify({ v: 1, source: "0".repeat(64), modules: {} });
  const d = await plan(world({ older: { [DEP]: [run({ id: 61, head_sha: DEP })], [OLD]: [run({ id: 62, head_sha: OLD })] } }), {
    git: { show: (rev, path) => (path === "wasm/pins.json" && rev !== OLD ? stale : git().show(rev, path)) },
  });
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.main, d.candidate.behind], [OLD, 2]);
  assert.match(d.candidate.skipped[1].reason, /wasm pins/);
});

test("plan, the candidate: an older commit whose deploy tooling isn't M's is passed over, green or not (N1)", async () => {
  const seen = [];
  const diffNames = (a, b, paths) => {
    if (paths === TOOLING_PATHS) seen.push(a);
    return paths === TOOLING_PATHS && a === DEP && b === M ? ["web/cloud/deploy/gates.mjs"] : [];
  };
  const w = world({ runs: [run({ status: "in_progress", conclusion: null })], older: { [DEP]: [run({ id: 61, head_sha: DEP })], [OLD]: [run({ id: 62, head_sha: OLD })] } });
  const d = await plan(w, { git: { diffNames } });
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.deepEqual([d.main, d.deploy.n, d.candidate.behind], [OLD, 70, 2]);
  assert.deepEqual(d.candidate.skipped.map((s) => s.commit), [M, DEP]);
  assert.match(d.candidate.skipped[1].reason, /deploy tooling differs from master's \(web\/cloud\/deploy\/gates\.mjs\)/);
  // (M's own tooling is never diffed against itself; each older commit is, against M)
  assert.deepEqual(seen, [DEP, OLD]);
  assert.deepEqual(TOOLING_PATHS.slice(0, 3), ["web/cloud/deploy", "web/cloud/auto-dev", ".github/workflows"]);
  // (the same tooling: DEP is the candidate)
  assert.equal((await plan(w)).main, DEP);
});

test("plan, the candidate: TOOLING_PATHS holds every script cloud-dev.yml runs from a checkout, and what each imports", () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const yml = readFileSync(join(root, ".github/workflows/cloud-dev.yml"), "utf8");
  const covered = (f) => TOOLING_PATHS.some((p) => f === p || f.startsWith(p + "/"));
  const seen = new Set();
  const visit = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    assert.ok(existsSync(join(root, f)), `${f} is in the repository`);
    // (a module's relative imports; a shell script's node -e runs from the checkout's root, the build's own business)
    if (!/\.(m?[jt]s)$/.test(f)) return;
    for (const [, rel] of readFileSync(join(root, f), "utf8").matchAll(/(?:from|import\()\s*"(\.{1,2}\/[^"]+)"/g)) visit(normalize(join(dirname(f), rel)));
  };
  for (const [, f] of yml.matchAll(/\b(?:node|bash)\s+((?:web|scripts)\/[^\s"']+)/g)) visit(f);
  // (a directory the workflow installs npm packages in: its manifest and lockfile pick what then runs, npx cf deploy)
  for (const [, d] of yml.matchAll(/\bcd\s+((?:web|scripts)\/[^\s&;"']+)\s*&&\s*npm\s+ci\b/g)) for (const f of ["package.json", "package-lock.json"]) visit(`${d}/${f}`);
  assert.ok(seen.has("web/cloud/site/package-lock.json"), [...seen].join(" "));
  for (const p of TOOLING_PATHS) assert.ok(existsSync(join(root, p)), `${p} is in the repository`);
  assert.ok(seen.has("web/cloud/sync/dev-purge-canary.mjs") && seen.has("web/cloud/auto-dev/plan.mjs"), [...seen].join(" "));
  assert.deepEqual([...seen].filter((f) => !covered(f)), []);
});

test("plan: wasm pins that aren't M's own source's build: no deploy (the release build would refuse them)", async () => {
  const pins = JSON.stringify({ v: 1, source: "0".repeat(64), modules: {} });
  const d = await plan(world(), { git: { show: (rev, path) => (path === "wasm/pins.json" ? pins : git().show(rev, path)) } });
  assert.equal(d.deploy.action, "skip");
  assert.match(d.deploy.reason, /wasm pins at 33333333 are pending/);
});

// ---- master's source manifest (core's design/wasm-artifacts.md section 14): pins pending, but master has built and
// published this very source.  The fixture's own source is OWN (engine at "e"*40, PIN_RULE); its pins record another.
test("plan: wasm pins pending, and master's source manifest of M's own source published: M is ready, the decision names the manifest", async () => {
  const OWN = JSON.parse(OWN_PINS).source, MODS = { "sagebrush-engine.wasm": { sha256: "a".repeat(64), bytes: 10 }, "sagebrush-mp.wasm": { sha256: "b".repeat(64), bytes: 20 } };
  const pending = JSON.stringify({ v: 1, source: "0".repeat(64), modules: MODS });
  const g = { show: (rev, path) => (path === "wasm/pins.json" ? pending : git().show(rev, path)) };
  const asked = [];
  const serve = (body, status = 200) => async (url, init) => (asked.push([url, init?.redirect]), new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
  const good = { v: 1, source: OWN, modules: MODS };
  const d = await plan(world(), { git: g, sourceFetch: serve(good) });
  assert.equal(d.deploy.action, "deploy", d.deploy.reason);
  assert.equal(d.main, M);
  assert.equal(d.candidate.wasm, `${SOURCE_BASE}${OWN}.json`);
  assert.deepEqual(asked.at(-1), [`${SOURCE_BASE}${OWN}.json`, "error"], "fetched by the source's own name, no redirect followed");
  // (the same base core's publish writes to)
  assert.match(readFileSync(fileURLToPath(new URL("../../../scripts/wasm-modules.mjs", import.meta.url)), "utf8"), new RegExp(`export const SOURCE_BASE = "${SOURCE_BASE.replace(/[./]/g, "\\$&")}";`));
  // pins that are M's own: no manifest is asked for, and the decision says the pins
  asked.length = 0;
  const own = await plan(world(), { sourceFetch: serve(good) });
  assert.equal(own.candidate.wasm, "pins");
  assert.equal(asked.length, 0);
  // anything but exactly that source's manifest, pinning exactly the commit's modules: not ready, saying why
  const cases = [
    [NO_MANIFEST, /hasn't published the source manifest of [0-9a-f]{12} \(404\)/],
    [serve(good, 500), /HTTP 500/],
    [async () => { throw new Error("connect refused"); }, /connect refused/],
    [serve("not json"), /isn't JSON/],
    [serve(JSON.stringify(good) + " ".repeat(16 << 10)), /more than \d+ bytes/],
    [serve({ ...good, source: "f".repeat(64) }), /it records ffffffffffff/],
    [serve({ ...good, extra: 1 }), /not \{"v": 1, "source", "modules"\}/],
    [serve({ ...good, v: 2 }), /not \{"v": 1/],
    [serve({ ...good, modules: { "sagebrush-engine.wasm": MODS["sagebrush-engine.wasm"] } }), /doesn't pin exactly sagebrush-engine\.wasm, sagebrush-mp\.wasm/],
    [serve({ ...good, modules: { ...MODS, "sagebrush-nd.wasm": MODS["sagebrush-mp.wasm"] } }), /doesn't pin exactly/],
    [serve({ ...good, modules: { ...MODS, "sagebrush-mp.wasm": { sha256: "B".repeat(64), bytes: 20 } } }), /sagebrush-mp\.wasm isn't/],
    [serve({ ...good, modules: { ...MODS, "sagebrush-mp.wasm": { sha256: "b".repeat(64), bytes: 0 } } }), /sagebrush-mp\.wasm isn't/],
    [serve({ ...good, modules: { ...MODS, "sagebrush-mp.wasm": { ...MODS["sagebrush-mp.wasm"], url: "x" } } }), /sagebrush-mp\.wasm isn't/],
  ];
  for (const [f, why] of cases) {
    const r = await plan(world(), { git: g, sourceFetch: f });
    assert.equal(r.deploy.action, "skip", String(why));
    assert.match(r.deploy.reason, /wasm pins at 33333333 are pending .*, and /, String(why));
    assert.match(r.deploy.reason, why);
  }
  // a body with no length that never ends: cut off at the bound and cancelled, never buffered whole
  let pulls = 0, cancelled = false;
  const endless = async () => new Response(new ReadableStream({ pull: (c) => { pulls++; c.enqueue(new Uint8Array(1024).fill(32)); }, cancel: () => { cancelled = true; } }), { status: 200 });
  const cut = await plan(world(), { git: g, sourceFetch: endless });
  assert.equal(cut.deploy.action, "skip");
  assert.match(cut.deploy.reason, /more than 16384 bytes/);
  assert.ok(cancelled && pulls <= 20, `cancelled ${cancelled} after ${pulls} chunks`);
  // and one whose Content-Length is over the bound: refused before any of it is read
  pulls = 0; cancelled = false;
  const declared = async () => new Response(new ReadableStream({ pull: (c) => { pulls++; c.enqueue(new Uint8Array(1024)); }, cancel: () => { cancelled = true; } }), { status: 200, headers: { "content-length": String(1 << 20) } });
  const big = await plan(world(), { git: g, sourceFetch: declared });
  assert.match(big.deploy.reason, /more than 16384 bytes \(Content-Length 1048576\)/);
  assert.ok(pulls <= 1, `read ${pulls} chunks`);
  // a commit whose source can't be told, or whose pins name no module: nothing is fetched
  asked.length = 0;
  const noRule = await plan(world(), { git: { show: (rev, path) => (path === "wasm/pins.json" ? pending : path === "scripts/wasm-modules.mjs" ? "" : git().show(rev, path)) }, sourceFetch: serve(good) });
  assert.equal(noRule.deploy.action, "skip");
  assert.match(noRule.deploy.reason, /pin rule|source rule/);
  const noMods = await plan(world(), { git: { show: (rev, path) => (path === "wasm/pins.json" ? JSON.stringify({ v: 1, source: "0".repeat(64), modules: {} }) : git().show(rev, path)) }, sourceFetch: serve(good) });
  assert.match(noMods.deploy.reason, /names no module/);
  assert.equal(asked.length, 0);
});

test("plan: the release order: an n at or below the last deploy's stops; a commit with no n stops", async () => {
  const dep = { id: 2, creator: "github-actions[bot]", payload: { cloud: DEP, core: DEP, n: 75, migrations_applied: MIG }, state: "success" };
  assert.equal((await plan(world({ records: [dep, SEEDREC] }))).deploy.action, "deploy");
  const low = await plan(world({ records: [dep, SEEDREC] }), { nOf: (m) => (m === M ? 74 : nOf(m)) });
  assert.equal(low.deploy.action, "stop");
  assert.match(low.deploy.reason, /isn't above DEV's n 75/);
  const none = await plan(world(), { nOf: () => { throw new Error("the clone is shallow"); } });
  assert.equal(none.deploy.action, "stop");
  assert.match(none.nRefused, /shallow/);
});
test("plan: master's history must hold the baseline: on M's first-parent line, and its recorded n still its own", async () => {
  const dep = { id: 2, creator: "github-actions[bot]", payload: { cloud: DEP, core: DEP, n: 75, migrations_applied: MIG }, state: "success" };
  const off = await plan(world({ records: [dep, SEEDREC] }), { git: { isFirstParentAncestor: (a) => a !== DEP } });
  assert.equal(off.deploy.action, "stop");
  assert.match(off.deploy.reason, /isn't on 33333333's first-parent line/);
  const moved = await plan(world({ records: [dep, SEEDREC] }), { nOf: (m) => (m === DEP ? 76 : nOf(m)) });
  assert.equal(moved.deploy.action, "stop");
  assert.match(moved.deploy.reason, /recorded n 75, and derives 76 now/);
  // (the seed's n is the frozen registry's, never derived)
  assert.equal((await plan(world(), { nOf: (m) => (m === SEED ? 1 : nOf(m)) })).deploy.action, "deploy");
});

test("plan: the switch at M: off, the schedule skips; a person's dispatch deploys", async () => {
  const off = { show: (rev, path) => (path === FLAG ? '{"enabled": false}\n' : git().show(rev, path)) };
  const d = await plan(world(), { git: off });
  assert.equal(d.enabled, false);
  assert.match(d.deploy.reason, /automatic deploy is off/);
  assert.equal((await plan(world(), { git: off, inputs: { event: "workflow_dispatch", ack: null, ackDrift: null, ackSync: null, resume: false } })).deploy.action, "deploy");
});
test("plan: the sync gate diffs from the baseline's core (the core DEV really ran), drift from its cloud", async () => {
  const seen = [];
  const d = await plan(world(), { git: { diffNames: (a, b, paths) => { seen.push([a, b, paths.length]); return paths.length ? ["web/sync-protocol/p.ts"] : []; } } });
  assert.deepEqual(seen, [[SEED, M, 0], [CORE0, M, 2]]);
  assert.equal(d.deploy.action, "stop");
  assert.match(d.deploy.reason, /the sync protocol changed web\/sync-protocol\/p\.ts/);
});

test("plan: decides only for the commit its scripts came from", async () => {
  await assert.rejects(planCycle({ ...fakeApi(world()), git: git(), repo: REPO, nOf, checkoutHead: OLD }), /master moved during this cycle/);
  assert.equal((await planCycle({ ...fakeApi(world()), git: git(), repo: REPO, nOf, checkoutHead: M })).main, M);
});
test("plan CLI: CHECKOUT_HEAD is required", () => {
  const p = new URL("./plan.mjs", import.meta.url).pathname;
  for (const extra of [{}, { CHECKOUT_HEAD: "" }, { CHECKOUT_HEAD: "abc" }]) {
    const r = spawnSync(process.execPath, [p, "/nonexistent"], { env: { PATH: process.env.PATH, REPO, ...extra }, encoding: "utf8" });
    assert.equal(r.status, 1, JSON.stringify(extra));
    assert.match(r.stderr, /CHECKOUT_HEAD must be the checkout's commit/);
  }
});

test("outputs: probe only for a deploy that acknowledges a sync change; main and core one commit; an unknown action refused", () => {
  const SY = ["web/sync-protocol/protocol.ts"];
  assert.deepEqual(inputsFrom({ EVENT: "workflow_dispatch", ACK_SYNC: JSON.stringify(SY) }).ackSync, SY);
  for (const v of [undefined, "", "  "]) assert.equal(inputsFrom({ ACK_SYNC: v }).ackSync, null, JSON.stringify(v));
  assert.equal(inputsFrom({ ACK_SYNC: "[" }).ackSync, "unparseable");
  const dir = mkdtempSync(join(tmpdir(), "outputs-"));
  const outputs = (deploy, d = {}) => {
    const f = join(dir, "d.json");
    writeFileSync(f, JSON.stringify({ main: M, lock: M, deploy, ...d }));
    return spawnSync(process.execPath, [new URL("./outputs.mjs", import.meta.url).pathname, f], { encoding: "utf8" });
  };
  const ok = (deploy) => { const r = outputs(deploy); assert.equal(r.status, 0, r.stderr); return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("="))); };
  assert.equal(ok({ action: "deploy", probe: true, sync: SY }).probe, "yes");
  assert.equal(ok({ action: "deploy" }).probe, "no");
  assert.equal(ok({ action: "stop", sync: SY }).probe, "no");
  assert.equal(ok({ action: "skip", probe: true }).probe, "no");
  assert.equal(ok({ action: "deploy", probe: "true" }).probe, "no");
  assert.deepEqual(Object.keys(ok({ action: "deploy" })).sort(), ["core", "deploy_action", "main", "probe"]);
  assert.match(outputs({ action: "deploy" }, { lock: OLD }).stderr, /main and core differ/);
  assert.match(outputs({ action: "merge" }).stderr, /unknown action/);
});

// ---- core's v2 source rule (design/wasm-artifacts.md section 15), read as data: on a real repository with core's own
// scripts/wasm-modules.mjs, this mirror and core's sourceOf agree at every commit; a crate's integration tests never
// change either, anything else does
test("pins: the cloud's reading of core's v2 source equals core's own sourceOf, commit by commit", async () => {
  const coreRule = fileURLToPath(new URL("../../../scripts/wasm-modules.mjs", import.meta.url));
  const repo = mkdtempSync(join(tmpdir(), "sb-src-v2-")), g = (...a) => spawnSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  const put = (f, t) => { const p = join(repo, f); spawnSync("mkdir", ["-p", dirname(p)]); writeFileSync(p, t); };
  g("init", "-q");
  put("scripts/wasm-modules.mjs", readFileSync(coreRule, "utf8"));
  put("engine/foo/src/lib.rs", "pub fn f() {}\n");
  put("engine/foo/tests/t.rs", "#[test] fn t() {}\n");
  put("scripts/build-engine.mjs", "// builder\n");
  const core = await import(join(repo, "scripts", "wasm-modules.mjs"));
  const git = gitOps(repo), seen = [];
  const step = (m) => { g("add", "-A"); g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", m); const c = g("rev-parse", "HEAD").stdout.trim(), mine = sourceAt(git, c).source, theirs = core.sourceOf(repo, c); assert.equal(mine, theirs, m); seen.push(mine); return mine; };
  const s0 = step("base");
  put("engine/foo/tests/t.rs", "#[test] fn t() { }\n");
  assert.equal(step("a test edited"), s0);
  put("engine/bar/tests/x/y.rs", "// new\n");
  assert.equal(step("tests added under another crate"), s0);
  put("engine/foo/src/lib.rs", "pub fn f() { }\n");
  assert.notEqual(step("source edited"), s0);
  put("engine/foo/src/tests/z.rs", "mod z {}\n");
  assert.notEqual(step("a tests dir inside src"), seen.at(-2));
  put("scripts/build-engine.mjs", "// builder 2\n");
  assert.notEqual(step("a builder edited"), seen.at(-2));
  // (crossing zero excluded entries, both ways: the last tests/ removed, then a first one added, change neither)
  const s5 = seen.at(-1);
  g("rm", "-rq", "engine/foo/tests", "engine/bar/tests");
  assert.equal(step("every tests/ removed"), s5);
  put("engine/bar/tests/first.rs", "// first again\n");
  assert.equal(step("a first tests/ added"), s5);
  // (the mirror's exclusion is core's, character for character)
  assert.equal(EXCLUDE_V2.source, core.SOURCE_EXCLUDE.source);
  assert.equal(core.SOURCE_TAG, "wasm-source v2");
  // a rule with no tag this cloud knows, or with both: not read
  const ruleOf = (text) => ({ ...git, show: (rev, path) => (path === "scripts/wasm-modules.mjs" ? text : git.show(rev, path)) });
  const rule = readFileSync(coreRule, "utf8");
  assert.match(sourceAt(ruleOf(rule.replace('export const SOURCE_TAG = "wasm-source v2";', 'export const SOURCE_TAG = "wasm-source v3";')), "HEAD").reason, /isn't one this cloud reads/);
  assert.match(sourceAt(ruleOf(rule + '\nh.update("wasm-source v1\\n");\n'), "HEAD").reason, /isn't one this cloud reads/);
});
