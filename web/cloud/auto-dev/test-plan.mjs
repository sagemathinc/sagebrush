// The cycle's glue on a fake GitHub API and fake git: pagination (a review's N3), the plan's choices (bump, merge,
// supersede, wait, deploy), the PR actions and their re-check, and the App's JWT.
//   node --test web/cloud/auto-dev/test-plan.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createVerify, generateKeyPairSync } from "node:crypto";
import { spawnSync } from "node:child_process";
import { makeGitHub } from "./github.mjs";
import { planCycle } from "./plan.mjs";
import { planBumpCycle } from "./bump-plan.mjs";
import { applyDecision, slug, LABEL_MAX } from "./bump.mjs";
import { jwt } from "./app-token.mjs";
import { appendRelease, RELEASES } from "./releases.mjs";
import { FLAG } from "./flag.mjs";

const REPO = "sagemathinc/sagebrush-cloud-private", CORE = "sagemathinc/sagebrush", APP = "sagebrush-bump[bot]";
const S = (c) => c.repeat(40);
const LOCK = S("1"), H = S("2"), M = S("3"), SEED = S("4"), CORE0 = S("5"), PRHEAD = S("6"), OLDH = S("7");

// the scope a request on this repository needs (GitHub's fine-grained permissions, as the App token is minted);
// public sagebrush is readable with any token
export function scopeOf(pathname) {
  if (!pathname.startsWith(`/repos/${REPO}/`)) return null;
  if (/\/deployments/.test(pathname)) return "deployments";
  if (/\/actions\//.test(pathname)) return "actions";
  if (/\/(pulls|issues)(\/|$)/.test(pathname)) return "pull_requests";
  return "contents";
}
export const APP_SCOPES = ["contents", "pull_requests", "actions"];

// a fake API: GET routes (a list route answers per page), every other request recorded and answered from `sends`;
// with `scopes`, a request outside them answers 403, as GitHub does for an installation token
function fakeApi({ routes = {}, lists = {}, sends = {}, scopes } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url), method = init.method ?? "GET";
    const path = u.pathname + u.search;
    calls.push([method, path, init.body ? JSON.parse(init.body) : undefined]);
    const reply = (status, data) => ({ status, text: async () => JSON.stringify(data) });
    const need = scopeOf(u.pathname);
    if (scopes && need && !scopes.includes(need)) return reply(403, { message: "Resource not accessible by integration" });
    if (method === "GET") {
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
    }
    const k = `${method} ${u.pathname}`;
    return reply(sends[k]?.status ?? 201, sends[k]?.data ?? { sha: S("9"), number: 42, id: 7, tree: { sha: S("8") } });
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
  assert.deepEqual(await gh.list("/x?a=1", "runs", { stop: (x) => x.i === 120 }).then((r) => [r.items.length, r.complete]), [121, true]);
});

// fake git: everything descends from everything older in this order: SEED/CORE0 < LOCK < OLDH < H
const ORDER = [CORE0, SEED, LOCK, OLDH, H, M, PRHEAD];
// (main's registry ends at core.lock; the switch, at main, is on unless a test turns it off)
const REGM = '[\n  {"n": 1, "core": "' + CORE0 + '"},\n  {"n": 2, "core": "' + LOCK + '"}\n]\n';
const PIN_RULE = 'export const SOURCE_PATHS = [\n  "engine",\n];\nh.update("wasm-source v1\\n");\n';
const OWN_PINS = JSON.stringify({ v: 1, source: createHash("sha256").update("wasm-source v1\n").update(`engine ${"e".repeat(40)}\n`).digest("hex"), modules: {} });
const git = (over = {}) => ({
  has: (r) => ORDER.includes(r),
  isAncestor: (a, b) => ORDER.indexOf(a) <= ORDER.indexOf(b),
  lastChange: () => null,
  // (core here pins its wasm as its own source's build: pins.json's source is the hash of core's rule over these
  // object ids; a test gives other pins)
  show: (rev, path) => (path === "wasm/pins.json" ? OWN_PINS : path === "scripts/wasm-modules.mjs" ? PIN_RULE : path === "core.lock" ? LOCK + "\n" : path === RELEASES ? REGM : path === FLAG ? '{"enabled": true}\n' : 'on:\n  push:\n    branches: [master]\n    paths: ["app/**"]\n'),
  revParse: (spec) => (spec.endsWith("^{commit}") ? (ORDER.includes(spec.slice(0, -9)) ? spec.slice(0, -9) : "-") : "e".repeat(40)),
  diffNames: () => [],
  facts: (a, b) => ({ old: a, new: b, count: 1, commits: [{ sha: b, subject: "x" }], protected: [], syncPaths: [], migrations: [] }),
  migrations: () => [{ name: "0001_init.sql", sha256: "1".repeat(64) }],
  ...over,
});
const run = (o) => ({ id: 1, name: "ci", event: "push", head_branch: "master", head_sha: H, run_attempt: 1, status: "completed", conclusion: "success", created_at: "2026-10-29T10:00:00Z", ...o });
const JOBS = [{ name: "cloud", conclusion: "success" }, { name: "cloud-lti", conclusion: "success" }];
function world({ pulls = [], prRoutes = {}, masterRuns = [run({})], mainRuns = [run({ id: 50, head_branch: "main", head_sha: M })], records = [{ id: 1, payload: { cloud: SEED, core: CORE0, seed: true, migrations_applied: [{ name: "0001_init.sql", sha256: "1".repeat(64) }] }, state: "success" }] } = {}) {
  const routes = {
    [`/repos/${REPO}/branches/main`]: { commit: { sha: M } },
    [`/repos/${CORE}/branches/master`]: { commit: { sha: H } },
    ...prRoutes,
  };
  const lists = {
    [`/repos/${CORE}/actions/runs?head_sha=${H}`]: { items: masterRuns, key: "workflow_runs" },
    [`/repos/${REPO}/pulls?state=open`]: { items: pulls },
    [`/repos/${REPO}/actions/runs?head_sha=${M}&event=push&branch=main`]: { items: mainRuns, key: "workflow_runs" },
    [`/repos/${REPO}/actions/runs/50/attempts/1/jobs`]: { items: JOBS, key: "jobs" },
    [`/repos/${REPO}/deployments?environment=dev-site`]: { items: records.map((r) => ({ id: r.id, payload: r.payload })) },
  };
  for (const r of records) routes[`/repos/${REPO}/deployments/${r.id}/statuses?per_page=1`] = [{ state: r.state }];
  return { routes, lists };
}
const plan = (w, over) => planCycle({ ...fakeApi(w), core: git(over), cloud: git(over), repo: REPO, app: APP });

test("plan: no PR, master green: a bump on main named auto/core-<H8>-<M8>; DEV deploys main over the seed", async () => {
  const d = await plan(world());
  assert.deepEqual(d.selection, { target: H });
  assert.equal(d.pr, null);
  assert.equal(d.bump.branch, `auto/core-${H.slice(0, 8)}-${M.slice(0, 8)}`);
  assert.equal(d.bump.base, M);
  assert.equal(d.deploy.action, "deploy");
  assert.equal(d.deploy.baseline.seed, true);
});
test("plan: master's runs not all read (N3): no bump", async () => {
  const w = world({ masterRuns: Array.from({ length: 1001 }, (_, i) => run({ id: 100 + i, name: "other" })) });
  const d = await plan(w);
  assert.ok(d.selection.wait && /weren't all read/.test(d.selection.wait));
  assert.equal(d.bump, null);
});
test("plan: app's push runs read back to the last app-path change, or wait (N3)", async () => {
  const L = OLDH;
  const appRuns = Array.from({ length: 1001 }, (_, i) => run({ id: 5000 + i, name: "app", head_sha: H }));
  const w = world({ masterRuns: [run({})] });
  w.lists[`/repos/${CORE}/actions/workflows/app.yml/runs?branch=master&event=push`] = { items: appRuns, key: "workflow_runs" };
  const d = await plan(w, { lastChange: () => L });
  assert.ok(d.selection.wait && /app's push runs/.test(d.selection.wait));
  w.lists[`/repos/${CORE}/actions/workflows/app.yml/runs?branch=master&event=push`] = { items: [run({ id: 9, name: "app", head_sha: H }), run({ id: 8, name: "app", head_sha: LOCK })], key: "workflow_runs" };
  assert.deepEqual((await plan(w, { lastChange: () => L })).selection, { target: H });
});

test("plan: master's head whose wasm pins are another source's build is no selection, so no bump", async () => {
  const w = world({ masterRuns: [run({})] });
  // (core's rule as data, and pins recording a source that isn't this commit's)
  const rule = 'export const SOURCE_PATHS = [\n  "engine",\n  "Cargo.lock",\n];\nh.update("wasm-source v1\\n");\n';
  const pins = JSON.stringify({ v: 1, source: "0".repeat(64), modules: {} });
  const show = (rev, path) => (path === "wasm/pins.json" ? pins : path === "scripts/wasm-modules.mjs" ? rule : git().show(rev, path));
  const d = await plan(w, { show, revParse: (spec) => (spec.endsWith("^{commit}") ? spec.slice(0, -9) : "1".repeat(40)) });
  assert.ok(d.selection.none && /wasm pins aren't its own build/.test(d.selection.none), JSON.stringify(d.selection));
  assert.equal(d.bump, null);
});

function openPr({ lock = OLDH, parents = [M], runs = [run({ id: 77, event: "pull_request", head_branch: "auto", head_sha: PRHEAD })], jobs = JOBS, labels = [] } = {}) {
  const pr = { number: 9, state: "open", merged: false, draft: false, user: { login: APP }, head: { ref: `auto/core-${lock.slice(0, 8)}-${M.slice(0, 8)}`, sha: PRHEAD, repo: { full_name: REPO } }, base: { ref: "main", sha: M, repo: { full_name: REPO } }, labels };
  const w = world({ pulls: [pr], prRoutes: {
    [`/repos/${REPO}/pulls/9`]: pr,
    [`/repos/${REPO}/contents/core.lock?ref=${PRHEAD}`]: { content: Buffer.from(lock + "\n").toString("base64"), encoding: "base64" },
    [`/repos/${REPO}/git/commits/${PRHEAD}`]: { parents: parents.map((sha) => ({ sha })) },
    [`/repos/${REPO}/contents/${RELEASES}?ref=${PRHEAD}`]: { content: Buffer.from(appendRelease(REGM, lock).text).toString("base64"), encoding: "base64" },
  } });
  w.lists[`/repos/${REPO}/pulls/9/files`] = { items: [{ filename: "core.lock", status: "modified" }, { filename: RELEASES, status: "modified" }] };
  w.lists[`/repos/${REPO}/actions/runs?head_sha=${PRHEAD}`] = { items: runs, key: "workflow_runs" };
  w.lists[`/repos/${REPO}/actions/runs/77/attempts/1/jobs`] = { items: jobs, key: "jobs" };
  return w;
}
test("plan: the open PR for the target, green: merge, and no new bump", async () => {
  const d = await plan(openPr({ lock: H }));
  assert.equal(d.pr.action, "merge");
  assert.equal(d.bump, null);
  assert.equal(d.enabled, true);
});
test("plan (H4): a green PR merges only against a valid selection naming its core; a settled none or a red master blocks it", async () => {
  for (const masterRuns of [[run({ conclusion: "failure" })], [run({ run_attempt: 2 })]]) {
    const w = openPr({ lock: H });
    w.lists[`/repos/${CORE}/actions/runs?head_sha=${H}`].items = masterRuns;
    const d = await plan(w);
    assert.ok(!d.selection.target && d.selection.none, JSON.stringify(d.selection));
    assert.equal(d.pr.action, "block", JSON.stringify(masterRuns));
    assert.match(d.pr.reasons[0], /no valid selection to merge against/);
  }
});
// (the coordinator's ruling, SEC agreeing, Nov 23 2026: #212 was blocked, and labelled, only because master's CI was running)
test("plan (H4): a selection still pending (master's CI running, or no push run yet) waits: no block, no bump, no label call", async () => {
  for (const masterRuns of [[run({ status: "in_progress", conclusion: null })], [run({ status: "queued", conclusion: null })], []]) {
    const w = openPr({ lock: H });
    w.lists[`/repos/${CORE}/actions/runs?head_sha=${H}`].items = masterRuns;
    const d = await plan(w);
    assert.ok(!d.selection.target && d.selection.wait, JSON.stringify(d.selection));
    assert.equal(d.pr.action, "wait", JSON.stringify(masterRuns));
    assert.match(d.pr.reasons[0], /no valid selection yet/);
    assert.equal(d.bump, null, "an open PR that waits: no new bump");
    // (the bump job acts on merge, close, supersede and block only; a wait does nothing, so nothing is labelled)
    const { gh, calls } = fakeApi({});
    await applyDecision({ gh, planned: { pr: d.pr, bump: null }, fresh: { pr: d.pr, bump: null }, repo: REPO, log: () => {} });
    assert.deepEqual(calls.filter(([m]) => m !== "GET"), [], "no write for a wait");
  }
});
test("plan: the switch off at main (or unreadable): the same PR waits for a person", async () => {
  for (const flag of ['{"enabled": false}\n', null]) {
    const show = (rev, path) => { if (path === FLAG) { if (flag === null) throw new Error("no such path"); return flag; } return git().show(rev, path); };
    const d = await plan(openPr({ lock: H }), { show });
    assert.equal(d.enabled, false);
    assert.equal(d.pr.action, "wait");
    assert.match(d.pr.reasons[0], /automatic merge is off/);
  }
});
test("plan: a protected path changed in core (git's answer) blocks the PR as auto-blocked:overlay", async () => {
  const d = await plan(openPr({ lock: H }), { diffNames: (a, b, paths) => (paths.includes("web/share") ? ["web/share/server.ts"] : []) });
  assert.equal(d.pr.action, "block");
  assert.equal(d.pr.label, "auto-blocked:overlay");
});
test("plan: an open PR whose registry isn't main's plus its one entry blocks", async () => {
  const w = openPr({ lock: H });
  w.routes[`/repos/${REPO}/contents/${RELEASES}?ref=${PRHEAD}`] = { content: Buffer.from(REGM).toString("base64"), encoding: "base64" };
  assert.equal((await plan(w)).pr.action, "block");
});
test("plan: a new bump carries core.lock and the registry with n3 appended; a registry it can't append to refuses the bump", async () => {
  const d = await plan(world());
  assert.equal(d.bump.n, 3);
  assert.equal(d.bump.releases, appendRelease(REGM, H).text);
  const bad = await plan(world(), { show: (rev, path) => (path === RELEASES ? JSON.stringify(JSON.parse(REGM)) : git().show(rev, path)) });
  assert.equal(bad.bump, null);
  assert.match(bad.bumpRefused, /layout/);
});
test("plan: an open PR still in CI with a newer green target: supersede it and bump afresh", async () => {
  const d = await plan(openPr({ lock: OLDH, runs: [run({ id: 77, event: "pull_request", head_sha: PRHEAD, status: "in_progress", conclusion: null })] }));
  assert.equal(d.pr.action, "supersede");
  assert.equal(d.bump.target, H);
});
test("plan: a held PR is never superseded; main moved closes it; two open PRs wait", async () => {
  const held = await plan(openPr({ lock: OLDH, labels: [{ name: "hold" }] }));
  assert.equal(held.pr.action, "block");
  assert.equal(held.bump, null);
  const moved = await plan(openPr({ lock: H, parents: [OLDH] }));
  assert.equal(moved.pr.action, "close");
  assert.equal(moved.bump.target, H);
  const w = openPr({ lock: H });
  w.lists[`/repos/${REPO}/pulls?state=open`].items.push({ ...w.lists[`/repos/${REPO}/pulls?state=open`].items[0], number: 10 });
  const two = await plan(w);
  assert.equal(two.pr.action, "wait");
  assert.equal(two.bump, null);
});
test("plan: a PR's jobs not all read (N3) waits instead of merging", async () => {
  const many = [...JOBS, ...Array.from({ length: 150 }, (_, i) => ({ name: `x${i}`, conclusion: "success" }))];
  const w = openPr({ lock: H, jobs: many });
  w.lists[`/repos/${REPO}/actions/runs/77/attempts/1/jobs`].total = 999;
  const d = await plan(w);
  assert.equal(d.pr.action, "wait");
  assert.match(d.pr.reasons[0], /weren't all read/);
});
test("plan: deploy skips when main's CI isn't green, and on records not all read", async () => {
  const d = await plan(world({ mainRuns: [run({ id: 50, head_branch: "main", head_sha: M, status: "in_progress", conclusion: null })] }));
  assert.equal(d.deploy.action, "skip");
  const w = world();
  w.lists[`/repos/${REPO}/deployments?environment=dev-site`].items = Array.from({ length: 250 }, (_, i) => ({ id: 1000 + i, payload: {} }));
  for (let i = 0; i < 250; i++) w.routes[`/repos/${REPO}/deployments/${1000 + i}/statuses?per_page=1`] = [{ state: "failure" }];
  assert.match((await plan(w)).deploy.reason, /records weren't all read/);
});

test("bump: a decision that changed since the plan job does nothing", async () => {
  const { gh, calls } = fakeApi();
  const r = await applyDecision({ gh, planned: { pr: null, bump: { target: H, base: M, branch: "b" } }, fresh: { pr: null, bump: { target: OLDH, base: M, branch: "b" } }, repo: REPO, log: () => {} });
  assert.equal(r, "changed");
  assert.equal(calls.length, 0);
});
test("bump: merge comments its checks, then merges with the head as a CAS", async () => {
  const { gh, calls } = fakeApi({ sends: { [`PUT /repos/${REPO}/pulls/9/merge`]: { status: 200, data: {} } } });
  const pr = { number: 9, head: PRHEAD, action: "merge", lockAtHead: H, reasons: [] };
  await applyDecision({ gh, planned: { pr, bump: null }, fresh: { pr, bump: null }, repo: REPO, log: () => {} });
  const merge = calls.find(([m, p]) => m === "PUT" && p.endsWith("/merge"));
  assert.equal(merge[2].sha, PRHEAD);
  assert.equal(merge[2].merge_method, "merge");
  assert.ok(calls.findIndex(([m, p]) => m === "POST" && p.endsWith("/comments")) < calls.indexOf(merge));
});
test("bump: a new bump is one commit on main's head changing core.lock, its branch, then the PR", async () => {
  const { gh, calls } = fakeApi({ routes: { [`/repos/${REPO}/git/commits/${M}`]: { tree: { sha: S("a") } } } });
  const bump = { target: H, base: M, branch: `auto/core-${H.slice(0, 8)}-${M.slice(0, 8)}`, body: "b", n: 3, releases: appendRelease(REGM, H).text };
  await applyDecision({ gh, planned: { pr: null, bump }, fresh: { pr: null, bump }, repo: REPO, log: () => {} });
  const post = (suffix) => calls.find(([m, p]) => m === "POST" && p === `/repos/${REPO}/${suffix}`)?.[2];
  const blobs = calls.filter(([m, p]) => m === "POST" && p === `/repos/${REPO}/git/blobs`).map((c) => c[2].content);
  assert.deepEqual(blobs, [`${H}\n`, bump.releases]);
  assert.deepEqual(post("git/trees").tree, [{ path: "core.lock", mode: "100644", type: "blob", sha: S("9") }, { path: RELEASES, mode: "100644", type: "blob", sha: S("9") }]);
  assert.match(post("git/commits").message, /release n3/);
  // (a bump without its release entry is refused before any write)
  const { gh: g2, calls: c2 } = fakeApi();
  await assert.rejects(applyDecision({ gh: g2, planned: { pr: null, bump: { ...bump, n: undefined } }, fresh: { pr: null, bump: { ...bump, n: undefined } }, repo: REPO, log: () => {} }), /no release entry/);
  assert.equal(c2.length, 0);
  assert.deepEqual(post("git/commits").parents, [M]);
  assert.equal(post("git/refs").ref, `refs/heads/${bump.branch}`);
  assert.equal(post("pulls").base, "main");
});
test("bump: a decision's own label wins (auto-blocked:overlay)", async () => {
  const { gh, calls } = fakeApi({ sends: { [`POST /repos/${REPO}/issues/9/labels`]: { status: 200 } } });
  const blocked = { number: 9, head: PRHEAD, action: "block", label: "auto-blocked:overlay", reasons: ["core changed 1 protected path(s)"] };
  await applyDecision({ gh, planned: { pr: blocked, bump: null }, fresh: { pr: blocked, bump: null }, repo: REPO, log: () => {} });
  assert.deepEqual(calls.find(([m, p]) => p.endsWith("/labels"))[2], { labels: ["auto-blocked:overlay"] });
});
test("bump: block labels auto-blocked:<reason>; close deletes the branch", async () => {
  const { gh, calls } = fakeApi({ sends: { [`POST /repos/${REPO}/issues/9/labels`]: { status: 200 }, [`PATCH /repos/${REPO}/pulls/9`]: { status: 200 }, [`DELETE /repos/${REPO}/git/refs/heads/auto/core-x-y`]: { status: 204 } } });
  const blocked = { number: 9, head: PRHEAD, action: "block", reasons: ["job cloud concluded failure"] };
  await applyDecision({ gh, planned: { pr: blocked, bump: null }, fresh: { pr: blocked, bump: null }, repo: REPO, log: () => {} });
  assert.deepEqual(calls.find(([m, p]) => p.endsWith("/labels"))[2], { labels: ["auto-blocked:job-cloud-concluded-failure"] });
  const closed = { number: 9, head: PRHEAD, action: "close", branch: "auto/core-x-y", reasons: ["main moved"] };
  await applyDecision({ gh, planned: { pr: closed, bump: null }, fresh: { pr: closed, bump: null }, repo: REPO, log: () => {} });
  assert.ok(calls.some(([m, p]) => m === "DELETE" && p.endsWith("/git/refs/heads/auto/core-x-y")));
});

// (a label's name is at most 50 characters: #212's reason made "auto-blocked:no-valid-selection-to-merge-against-ci-a",
// 53, and GitHub answered 422 every cycle, Nov 23 2026)
test("bump: a block label is at most 50 characters, whatever the reason; #212's reason labels", async () => {
  const reason = "no valid selection to merge against (ci at dfcec5aa is pending)";
  const { gh, calls } = fakeApi({ sends: { [`POST /repos/${REPO}/issues/212/labels`]: { status: 200 } } });
  const blocked = { number: 212, head: PRHEAD, action: "block", reasons: [reason] };
  await applyDecision({ gh, planned: { pr: blocked, bump: null }, fresh: { pr: blocked, bump: null }, repo: REPO, log: () => {} });
  const [label] = calls.find(([m, p]) => p.endsWith("/labels"))[2].labels;
  assert.equal(label, "auto-blocked:no-valid-selection-to-merge-against-c");
  assert.equal(label.length, 50);
  assert.equal(LABEL_MAX, 50);
  for (const r of [reason, "x".repeat(500), "a b ".repeat(100), "-".repeat(60), "", "!!!", "core changed 1 protected path(s)", `${"y".repeat(36)} z`]) {
    const l = "auto-blocked:" + slug(r);
    assert.ok(l.length <= LABEL_MAX, `${JSON.stringify(r)}: ${l} is ${l.length}`);
    assert.match(l, /^auto-blocked:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, `${JSON.stringify(r)}: ${l}`);
  }
});

test("app token: the JWT is RS256 over iat/exp/iss, verifiable with the App's public key", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const t = jwt({ appId: 123, key: privateKey.export({ type: "pkcs1", format: "pem" }), now: () => 1_800_000_000_000 });
  const [h, b, s] = t.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "RS256", typ: "JWT" });
  assert.deepEqual(JSON.parse(Buffer.from(b, "base64url")), { iat: 1_799_999_940, exp: 1_800_000_540, iss: "123" });
  const v = createVerify("RSA-SHA256"); v.update(`${h}.${b}`);
  assert.ok(v.verify(publicKey, Buffer.from(s, "base64url")));
  assert.throws(() => jwt({ appId: "x1", key: privateKey }), /number/);
});

test("plan: decides only for the commit its scripts came from (G-R3-3)", async () => {
  const w = world();
  await assert.rejects(planCycle({ ...fakeApi(w), core: git(), cloud: git(), repo: REPO, app: APP, checkoutHead: OLDH }), /main moved during this cycle/);
  assert.equal((await planCycle({ ...fakeApi(w), core: git(), cloud: git(), repo: REPO, app: APP, checkoutHead: M })).main, M);
});

test("plan CLI: CHECKOUT_HEAD is required (N-R4-1)", () => {
  const plan = new URL("./plan.mjs", import.meta.url).pathname;
  const env = { PATH: process.env.PATH, REPO: REPO, BUMP_APP_LOGIN: APP };
  for (const extra of [{}, { CHECKOUT_HEAD: "" }, { CHECKOUT_HEAD: "abc" }]) {
    const r = spawnSync("node", [plan, "/nonexistent-core", "/nonexistent-cloud"], { env: { ...env, ...extra }, encoding: "utf8" });
    assert.equal(r.status, 1, JSON.stringify(extra));
    assert.match(r.stderr, /CHECKOUT_HEAD must be the checkout's commit/);
  }
});

test("token scopes: the full plan with only the App's scopes fails on /deployments (run 40968140767's 403)", async () => {
  const w = world();
  await assert.rejects(planCycle({ ...fakeApi({ ...w, scopes: APP_SCOPES }), core: git(), cloud: git(), repo: REPO, app: APP }), /deployments.*403/);
});
test("token scopes: bump's re-plan (planBumpCycle) under the App's scopes reads no deployments, and its pr/bump equal the full plan's", async () => {
  for (const w of [world(), openPr({ lock: H }), openPr({ lock: OLDH, runs: [run({ id: 77, event: "pull_request", head_sha: PRHEAD, status: "in_progress", conclusion: null })] })]) {
    const full = await planCycle({ ...fakeApi(w), core: git(), cloud: git(), repo: REPO, app: APP });
    const api = fakeApi({ ...w, scopes: APP_SCOPES });
    const lean = await planBumpCycle({ ...api, core: git(), cloud: git(), repo: REPO, app: APP });
    assert.ok(!("deploy" in lean));
    assert.ok(full.deploy);
    assert.deepEqual([lean.pr, lean.bump, lean.selection], [full.pr, full.bump, full.selection]);
    assert.ok(!api.calls.some(([, p]) => p.includes("/deployments")), "no deployments read");
  }
});
test("token scopes: bump's writes (comment, merge, labels, blob/tree/commit/ref, PR) all fit the App's scopes", async () => {
  const { gh, calls } = fakeApi({ scopes: APP_SCOPES, routes: { [`/repos/${REPO}/git/commits/${M}`]: { tree: { sha: S("a") } } }, sends: { [`PUT /repos/${REPO}/pulls/9/merge`]: { status: 200, data: {} } } });
  const bump = { target: H, base: M, branch: `auto/core-${H.slice(0, 8)}-${M.slice(0, 8)}`, body: "b", n: 3, releases: appendRelease(REGM, H).text };
  await applyDecision({ gh, planned: { pr: null, bump }, fresh: { pr: null, bump }, repo: REPO, log: () => {} });
  const pr = { number: 9, head: PRHEAD, action: "merge", lockAtHead: H, reasons: [] };
  await applyDecision({ gh, planned: { pr, bump: null }, fresh: { pr, bump: null }, repo: REPO, log: () => {} });
  assert.ok(calls.length > 5 && calls.every(([, p]) => !APP_SCOPES.length || ["contents", "pull_requests", "actions", null].includes(scopeOf(p.split("?")[0]))));
});

test("ack_sync reaches the plan, and the outputs say probe only for a deploy that acknowledges core's sync change", async () => {
  const { inputsFrom } = await import("./plan.mjs");
  const S = ["web/sync-protocol/protocol.ts"];
  assert.deepEqual(inputsFrom({ EVENT: "workflow_dispatch", ACK_SYNC: JSON.stringify(S) }).ackSync, S);
  for (const v of [undefined, "", "  "]) assert.equal(inputsFrom({ ACK_SYNC: v }).ackSync, null, JSON.stringify(v));
  assert.equal(inputsFrom({ ACK_SYNC: "[" }).ackSync, "unparseable");
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "outputs-"));
  const outputs = (deploy) => {
    const f = join(dir, "d.json");
    writeFileSync(f, JSON.stringify({ main: "a".repeat(40), lock: "b".repeat(40), pr: null, bump: null, deploy }));
    const r = spawnSync(process.execPath, [new URL("./outputs.mjs", import.meta.url).pathname, f], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("=")));
  };
  assert.equal(outputs({ action: "deploy", probe: true, sync: S }).probe, "yes");
  assert.equal(outputs({ action: "deploy" }).probe, "no");
  // (only a deploy runs it: a stop that lists sync files, or a probe flag on anything but a deploy, never does)
  assert.equal(outputs({ action: "stop", sync: S }).probe, "no");
  assert.equal(outputs({ action: "skip", probe: true }).probe, "no");
  assert.equal(outputs({ action: "deploy", probe: "true" }).probe, "no");
});
