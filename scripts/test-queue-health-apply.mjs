// ci: checks.3 order=99
// scripts/queue-health-apply.mjs with gh stubbed: QUEUE_HOLD follows the open master-red issues (set to the lowest,
// changed, deleted), the pull requests a cleared issue held are queued again once (open, not draft, not queued, base
// master), and only issues the bot wrote and last edited count.  A dry run (plan alone) writes nothing.
import assert from "node:assert/strict";
import { MARKER, VARIABLE, apply, plan } from "./queue-health-apply.mjs";
import { LABEL, renderBody, titleFor } from "./queue-health.mjs";

const REPO = "o/r", BOT = "github-actions[bot]";
const SHA = "a".repeat(40);
let n = 0;
const issue = (number, job, { state = "open", cleared = null, held = [], user = BOT, closed_at = null } = {}) => ({
  number, state, title: titleFor(job), labels: [{ name: LABEL }], user: { login: user }, closed_at,
  body: renderBody({ v: 1, job, base: SHA, runs: [1], held, cleared }, REPO),
});
function stub({ issues = [], hold = "", editors = {}, prs = {}, comments = {} }) {
  const writes = [];
  const gh = (args) => {
    const a = args.join(" ");
    if (args[0] === "api" && args[1] === "graphql") {
      const q = args.find((x) => x.startsWith("query="));
      const v = Object.fromEntries(args.filter((x, i) => args[i - 1] === "-f" || args[i - 1] === "-F").filter((x) => !x.startsWith("query=")).map((x) => [x.split("=")[0], x.slice(x.indexOf("=") + 1)]));
      if (q.includes("enqueuePullRequest")) { writes.push(["enqueue", v.id]); return { data: { enqueuePullRequest: { mergeQueueEntry: { position: 1 } } } }; }
      if (q.includes("issue(number")) { const e = editors[v.i] ?? { author: "github-actions", editor: "github-actions" }; return { data: { repository: { issue: { author: { login: e.author }, editor: e.editor ? { login: e.editor } : null } } } }; }
      if (q.includes("pullRequest(number")) return { data: { repository: { pullRequest: prs[v.p] ?? null } } };
      throw new Error(`graphql ${q}`);
    }
    if (a.includes("-X")) { writes.push(args.slice(2)); return null; }
    if (a.startsWith(`api repos/${REPO}/actions/variables/${VARIABLE}`)) { if (!hold) throw new Error("HTTP 404: Not Found"); return { name: VARIABLE, value: hold }; }
    const m = /issues\?state=(open|closed)/.exec(a);
    if (m) return /page=1(&|$)/.test(a) ? issues.filter((i) => i.state === m[1]) : [];
    const c = /issues\/(\d+)\/comments/.exec(a);
    if (c) return comments[c[1]] ?? [];
    throw new Error(`gh ${a}`);
  };
  return { gh, writes };
}
const NOW = new Date("2026-12-02T12:00:00Z");

// ---- the hold follows the open issues
{
  const s = stub({ issues: [issue(12, "census"), issue(9, "modes")] });
  const p = plan({ gh: s.gh, repo: REPO, now: NOW });
  assert.deepEqual(p.hold, { from: "", to: "9" }, "the lowest open issue");
  assert.equal(s.writes.length, 0, "a plan writes nothing");
  assert.deepEqual(apply({ gh: s.gh, repo: REPO, p }), [`${VARIABLE} = 9`]);
  assert.deepEqual(s.writes, [["POST", `repos/${REPO}/actions/variables`, "-f", `name=${VARIABLE}`, "-f", "value=9"]]);
  n += 4;
}
{
  const s = stub({ issues: [issue(12, "census")], hold: "9" });
  const p = plan({ gh: s.gh, repo: REPO, now: NOW });
  apply({ gh: s.gh, repo: REPO, p });
  assert.deepEqual(s.writes, [["PATCH", `repos/${REPO}/actions/variables/${VARIABLE}`, "-f", `name=${VARIABLE}`, "-f", "value=12"]], "changed");
  const same = stub({ issues: [issue(12, "census")], hold: "12" });
  assert.deepEqual(apply({ gh: same.gh, repo: REPO, p: plan({ gh: same.gh, repo: REPO, now: NOW }) }), [], "already right: nothing");
  n += 2;
}
// ---- none open: the hold deleted, the cleared issue's pull requests queued again, once
{
  const cleared = issue(12, "census", { state: "closed", cleared: { run: 7, at: "2026-12-02T11:00:00Z" }, held: [1, 2, 3, 4, 5, 6], closed_at: "2026-12-02T11:00:00Z" });
  const prs = {
    1: { id: "P1", state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "master" },
    2: { id: "P2", state: "MERGED", isDraft: false, isInMergeQueue: false, baseRefName: "master" },
    3: { id: "P3", state: "OPEN", isDraft: true, isInMergeQueue: false, baseRefName: "master" },
    4: { id: "P4", state: "OPEN", isDraft: false, isInMergeQueue: true, baseRefName: "master" },
    5: { id: "P5", state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "track/r" },
  };
  const s = stub({ issues: [cleared], hold: "12", prs });
  const p = plan({ gh: s.gh, repo: REPO, now: NOW });
  assert.deepEqual(p.hold, { from: "12", to: "" });
  assert.deepEqual(p.requeue[0].prs.map((x) => [x.n, x.action]), [[1, "enqueue"], [2, "skip"], [3, "skip"], [4, "skip"], [5, "skip"], [6, "skip"]]);
  apply({ gh: s.gh, repo: REPO, p });
  assert.deepEqual(s.writes[0], ["DELETE", `repos/${REPO}/actions/variables/${VARIABLE}`]);
  assert.deepEqual(s.writes.filter((w) => w[0] === "enqueue"), [["enqueue", "P1"]], "only the open, ready one");
  const comment = s.writes.find((w) => w[0] === "POST" && String(w[1]).endsWith("/issues/12/comments"));
  assert.ok(comment && comment.at(-1).startsWith(`body=${MARKER}`), "the marker comment");
  // (once: the marker is there next time)
  const again = stub({ issues: [cleared], prs, comments: { 12: [{ body: `${MARKER}\ndone` }] } });
  assert.deepEqual(plan({ gh: again.gh, repo: REPO, now: NOW }).requeue, []);
  n += 6;
}
// (not while any issue is still open; not an issue closed long ago)
{
  const cleared = issue(12, "census", { state: "closed", cleared: { run: 7, at: "x" }, held: [1], closed_at: "2026-12-02T11:00:00Z" });
  const s = stub({ issues: [cleared, issue(13, "modes")], prs: { 1: { id: "P1", state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "master" } } });
  assert.deepEqual(plan({ gh: s.gh, repo: REPO, now: NOW }).requeue, [], "still held");
  const old = issue(12, "census", { state: "closed", cleared: { run: 7, at: "x" }, held: [1], closed_at: "2026-11-25T11:00:00Z" });
  assert.deepEqual(plan({ gh: stub({ issues: [old] }).gh, repo: REPO, now: NOW }).requeue, [], "closed a week ago");
  n += 2;
}
// ---- only the bot's issues: written and last edited by github-actions
{
  for (const [what, opts] of [
    ["written by someone else", { issues: [issue(12, "census", { user: "someone" })] }],
    ["last edited by someone else", { issues: [issue(12, "census")], editors: { 12: { author: "github-actions", editor: "someone" } } }],
    ["a GraphQL author not the bot", { issues: [issue(12, "census")], editors: { 12: { author: "someone", editor: null } } }],
  ]) {
    assert.deepEqual(plan({ gh: stub(opts).gh, repo: REPO, now: NOW }).hold, { from: "", to: "" }, what);
    n++;
  }
}
console.log(`queue health apply: ${n} checks pass`);
