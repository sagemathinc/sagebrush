// ci: checks.3 order=99
// scripts/queue-health.mjs on a fake GitHub: master is a line of commits, queue groups sit on them.  Signal (a) (two
// failed groups on one base, disjoint pull requests, the same job), signal (b) (the latest nightly failed the job, the
// group's base at most 50 commits after it), a group the hold stopped, clears by a later group or nightly, and what is
// never taken as evidence: overlapping groups, a far nightly, another job, an issue someone else wrote or edited.
import assert from "node:assert/strict";
import { BLOCK_START, HOLD_STEP, LABEL, health, parseBlock, renderBody, titleFor } from "./queue-health.mjs";

const REPO = "o/r", WF = ".github/workflows/ci.yml";
const M = Array.from({ length: 120 }, (_, i) => i.toString(16).padStart(40, "0"));
let n = 0;

function world() {
  const runs = new Map(), jobs = new Map(), groups = new Map(), issues = new Map(), writes = [], reads = [];
  let nextIssue = 100, labelMade = false;
  const faults = { closeFails: 0, runsListing: null, bodyFails: 0 };
  // (one clock for issues and runs: each creation a second later, as GitHub's created_at)
  let tick = 0;
  const stamp = () => new Date(Date.parse("2026-12-02T00:00:00Z") + 1000 * tick++).toISOString().replace(".000Z", "Z");
  const idx = (sha) => {
    if (M.includes(sha)) return { i: M.indexOf(sha), extra: false };
    const g = groups.get(sha);
    return g ? { i: M.indexOf(g.base), extra: true } : null;
  };
  const api = async (method, path, body) => {
    const p = path.replace(`/repos/${REPO}`, "");
    if (method === "GET") reads.push(p);
    let m;
    if (method === "GET" && (m = /^\/actions\/runs\/(\d+)$/.exec(p))) return runs.get(Number(m[1])) ?? Promise.reject(new Error("404"));
    if (method === "GET" && (m = /^\/actions\/runs\/(\d+)\/jobs\?/.exec(p))) return { jobs: jobs.get(Number(m[1])) ?? [] };
    if (method === "GET" && p.startsWith("/actions/workflows/ci.yml/runs?") && faults.runsListing && /event=merge_group/.test(p)) return faults.runsListing;
    if (method === "GET" && p.startsWith("/actions/workflows/ci.yml/runs?")) {
      const ev = /event=([a-z_]+)/.exec(p)[1];
      const list = [...runs.values()].filter((r) => r.event === ev && (ev !== "merge_group" || r.conclusion === "failure")).sort((a, b) => b.id - a.id);
      const page = Number(/[?&]page=(\d+)/.exec(p)?.[1] ?? 1);
      return { workflow_runs: ev === "schedule" ? list.slice(0, 1) : list.slice((page - 1) * 100, page * 100) };
    }
    if (method === "GET" && (m = /^\/compare\/([^.]+)\.\.\.([0-9a-f]{40})$/.exec(p))) {
      const [a, b] = [m[1], m[2]];
      if (a === "master") {
        const g = groups.get(b);
        if (!g) throw new Error("404");
        return { merge_base_commit: { sha: g.base }, commits: g.prs.map((x) => ({ commit: { message: `change (#${x})\n\nbody` } })) };
      }
      const A = idx(a), B = idx(b);
      if (!A || !B) throw new Error("404");
      // (an unmerged group head is no ancestor of a master commit: they've diverged)
      if (A.extra && !B.extra) return { status: "diverged", ahead_by: Math.max(0, B.i - A.i), behind_by: 1 };
      const ahead = B.i - A.i + (B.extra ? 1 : 0);
      return ahead > 0 ? { status: "ahead", ahead_by: ahead, behind_by: 0 } : ahead === 0 ? { status: "identical", ahead_by: 0, behind_by: 0 } : { status: "behind", ahead_by: 0, behind_by: -ahead };
    }
    if (method === "GET" && p.startsWith("/issues?")) { const st = /state=(open|closed)/.exec(p)[1]; return [...issues.values()].filter((i) => i.state === st && i.labels.includes(LABEL)); }
    if (method === "GET" && p === `/labels/${LABEL}`) { if (!labelMade) throw new Error("404"); return {}; }
    if (method === "POST" && p === "/graphql") {
      // (provenance: the author as GraphQL names a bot, and the body's edits, each with its editor)
      const i = issues.get(body.variables.i);
      const edits = i?.edits ?? [];
      return { data: { repository: { issue: i ? { author: { login: i.user.login === "github-actions[bot]" ? "github-actions" : i.user.login }, editor: edits.length ? { login: edits.at(-1) } : null, userContentEdits: { totalCount: edits.length, nodes: edits.map((e) => ({ editor: { login: e } })) } } : null } } };
    }
    writes.push([method, p, body]);
    if (method === "POST" && p === "/labels") { labelMade = true; return {}; }
    if (method === "POST" && p === "/issues") { const i = { number: nextIssue++, title: body.title, body: body.body, labels: body.labels, state: "open", user: { login: "github-actions[bot]" }, edits: [], created_at: stamp() }; issues.set(i.number, i); return i; }
    if (method === "PATCH" && (m = /^\/issues\/(\d+)$/.exec(p)) && body.state === "closed" && faults.closeFails > 0) { faults.closeFails--; throw new Error("PATCH answered 503"); }
    if (method === "PATCH" && /^\/issues\/\d+$/.test(p) && body.body && faults.bodyFails > 0) { faults.bodyFails--; throw new Error("PATCH answered 503"); }
    if (method === "PATCH" && (m = /^\/issues\/(\d+)$/.exec(p))) { const i = issues.get(Number(m[1])); Object.assign(i, body); if (body.body) i.edits.push("github-actions"); if (body.state === "closed" && !i.closed_at) i.closed_at = stamp(); return {}; }
    if (method === "POST" && /^\/issues\/\d+\/comments$/.test(p)) return {};
    throw new Error(`unexpected ${method} ${p}`);
  };
  let nextRun = 1000, nextHead = 0;
  // (a queue group's run: its base, its pull requests, its jobs' conclusions; returns the run id)
  const group = (base, prs, results, conclusion = Object.values(results).includes("failure") ? "failure" : "success", extra = {}) => {
    const head = "f" + (nextHead++).toString(16).padStart(39, "0");
    groups.set(head, { base, prs });
    const id = nextRun++;
    runs.set(id, { id, path: WF, repository: { full_name: REPO }, status: "completed", conclusion, event: "merge_group", head_sha: head, head_branch: `gh-readonly-queue/master/pr-${prs.at(-1)}-${head}`, created_at: stamp() });
    jobs.set(id, Object.entries(results).map(([name, c]) => ({ name, conclusion: c, ...(name === "changes" && extra.steps ? { steps: extra.steps } : {}) })));
    return id;
  };
  const nightly = (at, results) => {
    const id = nextRun++;
    runs.set(id, { id, path: WF, repository: { full_name: REPO }, status: "completed", conclusion: Object.values(results).includes("failure") ? "failure" : "success", event: "schedule", head_sha: at, created_at: stamp() });
    jobs.set(id, Object.entries(results).map(([name, c]) => ({ name, conclusion: c })));
    return id;
  };
  const run = (id, now = new Date("2026-12-02T10:00:00Z")) => health({ api, repo: REPO, runId: id, now });
  return { runs, issues, writes, reads, faults, group, nightly, run };
}
const openOf = (w) => [...w.issues.values()].filter((i) => i.state === "open");

// ---- the block
{
  const b = { v: 1, job: "node-tests (1)", base: M[3], runs: [5, 6], held: [10, 11], cleared: null };
  assert.deepEqual(parseBlock(renderBody(b, REPO)), b);
  assert.equal(parseBlock("no block"), null);
  assert.equal(parseBlock(`${BLOCK_START}\n{"v":1,"job":"x","base":"nope","runs":[],"held":[],"cleared":null}\n-->`), null, "not a sha");
  assert.equal(parseBlock(`${BLOCK_START}\n{"v":1,"job":"x\`; rm","base":"${M[1]}","runs":[],"held":[],"cleared":null}\n-->`), null, "a job name outside the alphabet");
  assert.equal(parseBlock(`${BLOCK_START}\n{"v":1,"job":"x","base":"${M[1]}","runs":[],"held":["1"],"cleared":null}\n-->`), null, "held must be numbers");
  n += 5;
}
// ---- signal (a): two failed groups, one base, disjoint pull requests, the same job
{
  const w = world();
  const a = w.group(M[10], [1, 2], { changes: "success", census: "failure", "node-tests (1)": "success", ci: "failure" });
  assert.deepEqual(await w.run(a), ["failed, but nothing shows master itself red"], "one group alone proves nothing");
  const b = w.group(M[10], [3], { changes: "success", census: "failure", ci: "failure" });
  const out = await w.run(b);
  assert.deepEqual(out, ["#100: census is red"]);
  const i = w.issues.get(100);
  assert.deepEqual([i.title, i.labels], [titleFor("census"), [LABEL]]);
  assert.deepEqual(parseBlock(i.body), { v: 1, job: "census", base: M[10], runs: [a, b], held: [1, 2, 3], cleared: null });
  assert.ok(w.writes.some(([m, p]) => m === "POST" && p === "/labels"), "the label made when missing");
  assert.ok(!openOf(w).some((x) => x.title === titleFor("ci")), "never the summary itself");
  // (a third group failing it: added to the issue, no second one)
  const c = w.group(M[10], [4], { census: "failure", ci: "failure" });
  assert.deepEqual(await w.run(c), [`#100: census again, run ${c}`]);
  assert.deepEqual(parseBlock(w.issues.get(100).body).held, [1, 2, 3, 4]);
  assert.equal(openOf(w).length, 1);
  n += 8;
}
// (not evidence: overlapping pull requests, another base, another job)
for (const [what, second] of [
  ["overlapping pull requests", (w) => w.group(M[10], [2, 3], { census: "failure" })],
  ["another base", (w) => w.group(M[11], [3], { census: "failure" })],
  ["another job", (w) => w.group(M[10], [3], { modes: "failure" })],
]) {
  const w = world();
  w.group(M[10], [1, 2], { census: "failure" });
  await w.run(second(w));
  assert.equal(openOf(w).length, 0, what);
  n++;
}
// ---- signal (b): the latest nightly failed the job, the group's base at most 50 commits after it
{
  const w = world();
  w.nightly(M[20], { census: "failure", modes: "success" });
  assert.deepEqual(await w.run(w.group(M[23], [7], { census: "failure" })), ["#100: census is red"]);
  assert.deepEqual(parseBlock(w.issues.get(100).body).held, [7]);
  n += 2;
}
for (const [what, setup] of [
  ["a nightly 60 commits back", (w) => { w.nightly(M[20], { census: "failure" }); return w.group(M[80], [7], { census: "failure" }); }],
  ["a nightly that passed the job", (w) => { w.nightly(M[20], { census: "success" }); return w.group(M[21], [7], { census: "failure" }); }],
  ["a nightly after the group's base", (w) => { w.nightly(M[30], { census: "failure" }); return w.group(M[21], [7], { census: "failure" }); }],
]) {
  const w = world();
  await w.run(setup(w));
  assert.equal(openOf(w).length, 0, what);
  n++;
}
// ---- a group the hold stopped: its pull requests join the oldest open issue
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  const held = w.group(M[10], [8, 9], { changes: "failure", ci: "failure" }, "failure", { steps: [{ name: "checkout", conclusion: "success" }, { name: HOLD_STEP, conclusion: "failure" }] });
  assert.deepEqual(await w.run(held), ["#100: held #8, #9"]);
  assert.deepEqual(parseBlock(w.issues.get(100).body).held, [1, 2, 8, 9]);
  // (a changes failure that isn't the hold is an ordinary failure)
  const other = w.group(M[10], [5], { changes: "failure", ci: "failure" }, "failure", { steps: [{ name: "lint", conclusion: "failure" }] });
  assert.notDeepEqual(await w.run(other), ["#100: held #5"]);
  n += 3;
}
// ---- clears: a later group passing the job (head after the issue's base), or the nightly on a newer master
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  // (a group on an older base passing it: not a clear)
  assert.deepEqual(await w.run(w.group(M[5], [3], { census: "success" })), ["passed"]);
  assert.equal(w.issues.get(100).state, "open");
  // (the fix: a master-fix group on the same base, its head after the base, passes the job)
  const fix = w.group(M[10], [6], { census: "success", ci: "success" });
  assert.deepEqual(await w.run(fix), ["#100: cleared"]);
  const i = w.issues.get(100);
  assert.equal(i.state, "closed");
  assert.equal(parseBlock(i.body).cleared.run, fix);
  assert.deepEqual(parseBlock(i.body).held, [1, 2], "the held list kept, for apply");
  n += 5;
}
{
  const w = world();
  w.nightly(M[20], { census: "failure" });
  await w.run(w.group(M[21], [7], { census: "failure" }));
  assert.deepEqual(await w.run(w.nightly(M[21], { census: "failure" })), ["nightly: nothing to clear"]);
  assert.deepEqual(await w.run(w.nightly(M[25], { census: "success" })), ["#100: cleared"]);
  assert.equal(w.issues.get(100).state, "closed");
  n += 3;
}
// ---- only the bot's issues, only completed ci.yml runs of merge groups and the schedule
{
  const w = world();
  w.issues.set(50, { number: 50, title: titleFor("census"), labels: [LABEL], state: "open", user: { login: "someone" }, body: renderBody({ v: 1, job: "census", base: M[1], runs: [1], held: [999], cleared: null }, REPO) });
  w.group(M[10], [1], { census: "failure" });
  assert.deepEqual(await w.run(w.group(M[10], [2], { census: "failure" })), ["#100: census is red"], "someone else's issue is ignored: a new one");
  assert.deepEqual(parseBlock(w.issues.get(50).body).held, [999], "and left alone");
  n += 2;
}
{
  const w = world();
  const id = w.group(M[10], [1], { census: "failure" });
  w.runs.get(id).event = "pull_request";
  assert.deepEqual(await w.run(id), ["a pull_request run: nothing to do"]);
  w.runs.get(id).event = "merge_group"; w.runs.get(id).path = ".github/workflows/app.yml";
  assert.deepEqual(await w.run(id), ["not a completed ci.yml run of this repository"]);
  assert.equal(w.writes.length, 0);
  n += 3;
}
// ---- SEC H1 on #3331: a person's edit to the block is never read or saved again by the bot
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  const i = w.issues.get(100);
  const edited = { ...parseBlock(i.body), held: [1, 2, 4242] };
  i.body = renderBody(edited, REPO);
  i.edits.push("someone");
  // (another failure of the job, and a held group: the edited issue is left alone, a new one opened from the evidence)
  const before = i.body;
  await w.run(w.group(M[10], [3], { census: "failure" }));
  await w.run(w.group(M[10], [8], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] }));
  assert.equal(w.issues.get(100).body, before, "the edited issue isn't rewritten by the bot");
  assert.ok(!w.issues.get(100).edits.slice(w.issues.get(100).edits.indexOf("someone") + 1).length, "no bot edit after the person's");
  const fresh = [...w.issues.values()].find((x) => x.number !== 100 && x.state === "open");
  assert.ok(fresh && !parseBlock(fresh.body).held.includes(4242), "a new issue, without the injected pull request");
  // (and an issue whose last editor is the bot but an earlier edit was a person's: still not read)
  const w2 = world();
  w2.group(M[10], [1], { census: "failure" });
  await w2.run(w2.group(M[10], [2], { census: "failure" }));
  w2.issues.get(100).edits.push("someone", "github-actions");
  const b2 = w2.issues.get(100).body;
  await w2.run(w2.group(M[10], [3], { census: "failure" }));
  assert.equal(w2.issues.get(100).body, b2, "an earlier human edit taints the issue for good");
  n += 4;
}
// ---- TESTS-R1: a slow group on the old base, finishing after the fix cleared the hold, doesn't open it again
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  const slow = w.group(M[10], [3], { census: "failure" });
  const fix = w.group(M[11], [6], { census: "success" });
  assert.deepEqual(await w.run(fix), ["#100: cleared"]);
  assert.deepEqual(await w.run(slow), ["census: evidence from before a clear, ignored"]);
  assert.equal(openOf(w).length, 0, "no new issue from stale evidence");
  // (a real new breakage, on a base after the fix merged: a new issue)
  const fixHead = w.runs.get(fix).head_sha;
  M.splice(12, 0, fixHead);
  w.group(M[13], [7], { census: "failure" });
  assert.deepEqual(await w.run(w.group(M[13], [8], { census: "failure" })), ["#101: census is red"]);
  M.splice(12, 1);
  n += 4;
}
// (the clear boundary: a nightly at the issue's own base passing the job doesn't clear; strictly newer only)
{
  const w = world();
  w.nightly(M[20], { census: "failure" });
  await w.run(w.group(M[21], [7], { census: "failure" }));
  assert.deepEqual(await w.run(w.nightly(M[21], { census: "success" })), ["nightly: nothing to clear"]);
  assert.equal(w.issues.get(100).state, "open");
  assert.ok(!w.reads.includes(`/compare/${M[21]}...${M[21]}`), "the same commit is never after itself: no compare asked");
  n += 3;
}
// (a cleared issue someone else touched suppresses nothing: a forged clear can't hide a real red)
{
  const w = world();
  const forged = { number: 60, title: titleFor("census"), labels: [LABEL], state: "closed", user: { login: "github-actions[bot]" }, edits: ["someone"],
    body: renderBody({ v: 1, job: "census", base: M[1], runs: [1], held: [], cleared: { run: 2, at: "x", sha: M[100], base: M[100] } }, REPO) };
  w.issues.set(60, forged);
  w.group(M[10], [1], { census: "failure" });
  assert.deepEqual(await w.run(w.group(M[10], [2], { census: "failure" })), ["#100: census is red"]);
  n++;
}
// ---- Codex on #3331 (A): a close that fails after the clear is saved is retried on the next pass
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  w.faults.closeFails = 1;
  await assert.rejects(w.run(w.group(M[11], [6], { census: "success" })), /503/);
  assert.equal(w.issues.get(100).state, "open");
  assert.ok(parseBlock(w.issues.get(100).body).cleared, "the clear was saved before the close failed");
  assert.deepEqual(await w.run(w.nightly(M[30], { modes: "success" })), ["#100: closed (cleared earlier)"]);
  assert.equal(w.issues.get(100).state, "closed");
  n += 4;
}
// ---- (B): a fix that cleared but never merged doesn't hide fresh failures on a newer master
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  assert.deepEqual(await w.run(w.group(M[11], [6], { census: "success" })), ["#100: cleared"]);
  // (the fix's group never merged; master moves on without it, and two disjoint groups on M14 fail census)
  w.group(M[14], [7], { census: "failure" });
  assert.deepEqual(await w.run(w.group(M[14], [8], { census: "failure" })), ["#101: census is red"]);
  n += 2;
}
// ---- (C): a group the hold stopped after its issue closed joins that cleared issue, for apply to queue again
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  await w.run(w.group(M[11], [6], { census: "success" }));
  assert.equal(w.issues.get(100).state, "closed");
  const held = w.group(M[11], [9], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  assert.deepEqual(await w.run(held), ["#100: held #9"]);
  assert.deepEqual(parseBlock(w.issues.get(100).body).held, [1, 2, 9]);
  n += 3;
}
// ---- (A)+(C) in one pass (TESTS on #3331): the close failed after the clear, and the next event is a held group: the
// retried close and the held pull request both land, on that issue
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  w.faults.closeFails = 1;
  await assert.rejects(w.run(w.group(M[11], [6], { census: "success" })), /503/);
  const held = w.group(M[11], [9], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  assert.deepEqual(await w.run(held), ["#100: held #9", "#100: closed (cleared earlier)"]);
  assert.equal(w.issues.get(100).state, "closed");
  assert.deepEqual(parseBlock(w.issues.get(100).body).held, [1, 2, 9]);
  // (and when the close fails again in that pass: still recorded)
  const w2 = world();
  w2.group(M[10], [1], { census: "failure" });
  await w2.run(w2.group(M[10], [2], { census: "failure" }));
  w2.faults.closeFails = 2;
  await assert.rejects(w2.run(w2.group(M[11], [6], { census: "success" })), /503/);
  const held2 = w2.group(M[11], [9], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  assert.deepEqual(await w2.run(held2), ["#100: held #9", "#100: cleared, its close failed again"]);
  assert.deepEqual(parseBlock(w2.issues.get(100).body).held, [1, 2, 9]);
  n += 5;
}
// ---- Codex/SEC on #3331 (4): held groups whose own detector run GitHub replaced are still recorded, by the next pass
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  const heldGroup = (pr) => w.group(M[10], [pr], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  const h7 = heldGroup(7);
  w.group(M[10], [5], { modes: "failure" });
  heldGroup(8);
  const h9 = heldGroup(9);
  await w.run(h7);
  // (#8's pass never runs: its pending run was replaced by #9's)
  await w.run(h9);
  assert.deepEqual([...parseBlock(w.issues.get(100).body).held].sort((a, b) => a - b), [1, 2, 7, 8, 9], "all three held groups recorded, and no genuine failure's pull request (#5)");
  n += 1;
}
// ---- (5): a run the hold stopped is no evidence for a later genuine changes failure on the same base
{
  const w = world();
  w.group(M[20], [8], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  assert.deepEqual(await w.run(w.group(M[20], [9], { changes: "failure" }, "failure", { steps: [{ name: "lint", conclusion: "failure" }] })),
    ["failed, but nothing shows master itself red"]);
  assert.equal(openOf(w).length, 0, "one genuine changes failure is not enough");
  // (two genuine ones are)
  assert.deepEqual(await w.run(w.group(M[20], [10], { changes: "failure" }, "failure", { steps: [{ name: "lint", conclusion: "failure" }] })), ["#100: changes is red"]);
  n += 3;
}
// ---- SEC on #3331 (4, again): a held group's pass replaced by a later NON-held pass is still recorded, by that pass
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  w.group(M[10], [7], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  // (#7's own pass never runs; the next pass is a group with an ordinary failure of another job)
  const out = await w.run(w.group(M[10], [12], { modes: "failure" }));
  assert.ok(out.includes("#100: held #7"), JSON.stringify(out));
  // (and a passing group's pass too)
  w.group(M[10], [8], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  assert.ok((await w.run(w.group(M[9], [13], { modes: "success" }))).includes("#100: held #8"));
  // (and the nightly's)
  w.group(M[10], [14], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  assert.ok((await w.run(w.nightly(M[9], { modes: "success" }))).includes("#100: held #14"));
  assert.deepEqual([...parseBlock(w.issues.get(100).body).held].sort((a, b) => a - b), [1, 2, 7, 8, 14]);
  n += 4;
}
// (more failed queue runs since the incident than the scan reads: the pass stops before writing anything)
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  for (let k = 0; k < 1000; k++) w.group(M[10], [5000 + k], { modes: "failure" });
  const before = w.writes.length;
  await assert.rejects(w.run(w.group(M[10], [9], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] })), /can't all be read; nothing written/);
  assert.equal(w.writes.length, before, "no write");
  n += 2;
}
// (TESTS on #3331: 101 held groups across the page boundary, only the newest pass running: the oldest is recorded too)
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  const ids = [];
  for (let k = 0; k < 101; k++) ids.push(w.group(M[10], [6000 + k], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] }));
  await w.run(ids.at(-1));
  const held = parseBlock(w.issues.get(100).body).held;
  assert.ok(held.includes(6000) && held.includes(6100), "the oldest (page 2) and the newest recorded");
  assert.equal(held.length, 2 + 101);
  assert.ok(w.reads.some((r) => r.includes("event=merge_group&status=failure") && /[?&]page=2(&|$)/.test(r)), "page 2 read");
  n += 3;
}
// (TESTS on #3331: a capped scan in a pass that would CLEAR: it stops before the clear, so the incident never closes
// with held groups unrecorded; for a clearing group and a clearing nightly)
for (const clearing of ["group", "nightly"]) {
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  for (let k = 0; k < 1000; k++) w.group(M[10], [7000 + k], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  const before = w.writes.length;
  const id = clearing === "group" ? w.group(M[11], [6], { census: "success" }) : w.nightly(M[30], { census: "success" });
  await assert.rejects(w.run(id), /can't all be read; nothing written/, clearing);
  assert.equal(w.writes.length, before, `${clearing}: no write at all`);
  assert.equal(w.issues.get(100).state, "open", `${clearing}: the incident stays open`);
  assert.equal(parseBlock(w.issues.get(100).body).cleared, null, `${clearing}: not cleared`);
  n += 4;
}
// (SEC on #3331: an unreadable run listing, or an incident or held run without its creation time, stops the pass
// before any write, even one that would clear)
for (const [what, setup] of [
  ["a listing with no workflow_runs", (w) => { w.faults.runsListing = { message: "oops" }; }],
  ["an incident without created_at", (w) => { delete w.issues.get(100).created_at; }],
  ["a held run without created_at", (w) => { const id = w.group(M[10], [9], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] }); delete w.runs.get(id).created_at; }],
]) {
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  setup(w);
  const before = w.writes.length;
  await assert.rejects(w.run(w.group(M[11], [6], { census: "success" })), /nothing written/, what);
  assert.equal(w.writes.length, before, `${what}: no write`);
  assert.equal(w.issues.get(100).state, "open", `${what}: not closed`);
  n += 3;
}
// ---- Codex on #3331 at ba6ae2fc (1): overlapping incidents each keep their own held groups
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  // (#8 held while only #100 is open; its own pass is replaced)
  w.group(M[10], [8], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  // (then #101 opens on another job; its pass records #8, on #100, the incident open when #8 ran)
  w.group(M[10], [3], { modes: "failure" });
  await w.run(w.group(M[10], [4], { modes: "failure" }));
  assert.equal(w.issues.get(101).state, "open");
  // (a passing group clears #100; the nightly clears #101)
  await w.run(w.group(M[11], [6], { census: "success", modes: "failure" }));
  await w.run(w.nightly(M[30], { modes: "success", census: "success" }));
  assert.deepEqual([w.issues.get(100).state, w.issues.get(101).state], ["closed", "closed"]);
  assert.ok(parseBlock(w.issues.get(100).body).held.includes(8), "#8 on #100, the incident open when it ran");
  assert.ok(!parseBlock(w.issues.get(101).body).held.includes(8), "not on #101, opened after it");
  n += 4;
}
// ---- (2): a failed write of a known held group stops the pass before the clear: the incident stays open, held
{
  for (const clearing of ["group", "nightly"]) {
    const w = world();
    w.group(M[10], [1], { census: "failure" });
    await w.run(w.group(M[10], [2], { census: "failure" }));
    w.group(M[10], [8], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
    w.faults.bodyFails = 1;
    const id = clearing === "group" ? w.group(M[11], [6], { census: "success" }) : w.nightly(M[30], { census: "success" });
    await assert.rejects(w.run(id), /503/, clearing);
    assert.equal(w.issues.get(100).state, "open", `${clearing}: still open`);
    assert.equal(parseBlock(w.issues.get(100).body).cleared, null, `${clearing}: not cleared`);
    // (the next pass records #8 and clears)
    const again = clearing === "group" ? w.group(M[11], [7], { census: "success" }) : w.nightly(M[31], { census: "success" });
    await w.run(again);
    assert.ok(parseBlock(w.issues.get(100).body).held.includes(8) && w.issues.get(100).state === "closed", `${clearing}: then recorded and cleared`);
    n += 4;
  }
}
// ---- SEC on #3331 at 2c58cdb1: a closed incident without its close time stops the pass before writes
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  await w.run(w.group(M[11], [6], { census: "success" }));
  delete w.issues.get(100).closed_at;
  w.group(M[11], [9], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  const before = w.writes.length;
  await assert.rejects(w.run(w.nightly(M[30], { modes: "success" })), /close time can't be read: .*nothing written/);
  assert.equal(w.writes.length, before);
  n += 2;
}
// (times are compared as instants: an incident closed at H.500 is still open at H, though "…H.500Z" < "…HZ" as text)
{
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  w.group(M[10], [3], { modes: "failure" });
  await w.run(w.group(M[10], [4], { modes: "failure" }));
  const h = w.group(M[10], [9], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  await w.run(w.group(M[11], [6], { census: "success", modes: "failure" }));
  // (take #9 off #100 again and close #100 half a second after #9 ran; the next pass must put #9 back on #100)
  const i = w.issues.get(100), b = parseBlock(i.body);
  i.body = renderBody({ ...b, held: b.held.filter((x) => x !== 9) }, REPO);
  i.closed_at = w.runs.get(h).created_at.replace("Z", ".500Z");
  await w.run(w.nightly(M[9], { other: "success" }));
  assert.ok(parseBlock(w.issues.get(100).body).held.includes(9), "#9 on #100, open (by half a second) when it ran");
  assert.ok(!parseBlock(w.issues.get(101).body).held.includes(9), "not on #101");
  n += 2;
}
// ---- Codex on #3331: an impossible time (25:00, Feb 30) is no time at all: the pass stops before writes
for (const [what, setup] of [
  ["a closed incident at 25:00", (w) => { w.issues.get(100).closed_at = "2026-12-02T25:00:00Z"; }],
  ["an incident created on Feb 30", (w) => { w.issues.get(100).created_at = "2026-02-30T00:00:00Z"; }],
]) {
  const w = world();
  w.group(M[10], [1], { census: "failure" });
  await w.run(w.group(M[10], [2], { census: "failure" }));
  await w.run(w.group(M[11], [6], { census: "success" }));
  setup(w);
  w.group(M[11], [9], { changes: "failure" }, "failure", { steps: [{ name: HOLD_STEP, conclusion: "failure" }] });
  const before = w.writes.length;
  await assert.rejects(w.run(w.nightly(M[30], { modes: "success" })), /can't be read: .*nothing written/, what);
  assert.equal(w.writes.length, before, `${what}: no write`);
  n += 2;
}
console.log(`queue health: ${n} checks pass`);
