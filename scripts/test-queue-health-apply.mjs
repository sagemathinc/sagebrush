// ci: checks.3 order=99
// scripts/queue-health-apply.mjs with gh stubbed: QUEUE_HOLD follows the open master-red issues (set to the lowest,
// changed, deleted), the pull requests a cleared issue held are queued again once (open, not draft, not queued, base
// master), and only issues the bot wrote and last edited count.  A dry run (plan alone) writes nothing.
import assert from "node:assert/strict";
import { MARKER, MAX_CANDIDATE_PAGES, VARIABLE, apply, holds, plan } from "./queue-health-apply.mjs";
import { LABEL, renderBody, titleFor } from "./queue-health.mjs";

const REPO = "o/r", BOT = "github-actions[bot]";
const SHA = "a".repeat(40);
let n = 0;
// (timeline: the issue's label/close/reopen/rename events as [type, actor, extra]; by default the bot labelled it when
// opening it, and closed it if it is closed)
const issue = (number, job, { state = "open", cleared = null, held = [], user = BOT, closed_at = null, timeline, title, gqlAuthor } = {}) => ({
  number, state, title: title ?? titleFor(job), labels: [{ name: LABEL }], user: { login: user }, closed_at, gqlAuthor,
  timeline: timeline ?? [["LabeledEvent", "github-actions", LABEL], ...(state === "closed" ? [["ClosedEvent", "github-actions"]] : [])],
  body: renderBody({ v: 1, job, base: SHA, runs: [1], held, cleared }, REPO),
});
function stub({ issues = [], hold = "", editors = {}, prs = {}, comments = {}, fill = null }) {
  const writes = [];
  const gh = (args) => {
    const a = args.join(" ");
    if (args[0] === "api" && args[1] === "graphql") {
      const q = args.find((x) => x.startsWith("query="));
      const v = Object.fromEntries(args.filter((x, i) => args[i - 1] === "-f" || args[i - 1] === "-F").filter((x) => !x.startsWith("query=")).map((x) => [x.split("=")[0], x.slice(x.indexOf("=") + 1)]));
      if (q.includes("enqueuePullRequest")) { writes.push(["enqueue", v.id]); return { data: { enqueuePullRequest: { mergeQueueEntry: { position: 1 } } } }; }
      if (q.includes("timelineItems")) {
        const i = issues.find((x) => x.number === Number(v.i));
        const nodes = (i?.timeline ?? []).map(([type, actor, extra]) => ({ __typename: type, actor: { login: actor }, ...(type.endsWith("abeledEvent") ? { label: { name: extra } } : {}), ...(type === "RenamedTitleEvent" ? { previousTitle: extra } : {}) }));
        return { data: { repository: { issue: i ? { author: { login: i.gqlAuthor ?? (i.user.login === BOT ? "github-actions" : i.user.login) }, title: i.title, timelineItems: { totalCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null }, nodes } } : null } } };
      }
      if (q.includes("issue(number")) {
        const e = editors[v.i] ?? { author: "github-actions", edits: ["github-actions"] };
        const edits = e.edits ?? [];
        return { data: { repository: { issue: { author: { login: e.author }, editor: edits.length ? { login: edits.at(-1) } : null, userContentEdits: { totalCount: edits.length, nodes: edits.map((x) => ({ editor: { login: x } })) } } } } };
      }
      if (q.includes("pullRequest(number")) return { data: { repository: { pullRequest: prs[v.p] ?? null } } };
      throw new Error(`graphql ${q}`);
    }
    if (a.includes("-X")) { writes.push(args.slice(2)); return null; }
    if (a === "api user") return { login: "admin-person" };
    if (a.startsWith(`api repos/${REPO}/actions/variables/${VARIABLE}`)) { if (!hold) throw new Error("HTTP 404: Not Found"); return { name: VARIABLE, value: hold }; }
    if (a.includes("issues?creator=")) {
      const pg = Number(/[?&]page=(\d+)/.exec(a)[1]);
      if (fill) return pg <= fill.pages ? Array.from({ length: 100 }, (_, k) => issue(100000 + pg * 100 + k, "x", { title: "other" })) : (pg === fill.pages + 1 ? issues : []);
      return pg === 1 ? issues : [];
    }
    const m = /issues\?state=(open|closed)/.exec(a);
    if (m) return /page=1(&|$)/.test(a) ? issues.filter((i) => i.state === m[1]) : [];
    const c = /issues\/(\d+)\/comments\?per_page=100&page=(\d+)/.exec(a);
    if (c) { const all = comments[c[1]] ?? []; const pg = Number(c[2]); return all.slice((pg - 1) * 100, pg * 100); }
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
  const cleared = issue(12, "census", { state: "closed", cleared: { run: 7, at: "2026-12-02T11:00:00Z", sha: SHA, base: SHA }, held: [1, 2, 3, 4, 5, 6], closed_at: "2026-12-02T11:00:00Z" });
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
  const mine = (body, extra = {}) => ({ user: { login: "admin-person" }, created_at: "t1", updated_at: "t1", body, ...extra });
  // (the marker apply itself posted, read back: every held pull request listed, nothing left to do)
  const posted = comment.at(-1).slice("body=".length);
  const again = stub({ issues: [cleared], prs, comments: { 12: [mine(posted)] } });
  assert.deepEqual(plan({ gh: again.gh, repo: REPO, now: NOW }).requeue, []);
  // (a pull request held after that marker, Codex on #3331: only it is planned)
  const later = { ...cleared, body: renderBody({ v: 1, job: "census", base: SHA, runs: [1], held: [1, 2, 3, 4, 5, 6, 7], cleared: { run: 7, at: "x", sha: SHA, base: SHA } }, REPO) };
  const p7 = { ...prs, 7: { id: "P7", state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "master" } };
  const late = plan({ gh: stub({ issues: [later], prs: p7, comments: { 12: [mine(posted)] } }).gh, repo: REPO, now: NOW });
  assert.deepEqual(late.requeue[0].prs.map((x) => [x.n, x.action]), [[7, "enqueue"]]);
  n += 7;
}
// (not while any issue is still open; not an issue closed long ago)
{
  const cleared = issue(12, "census", { state: "closed", cleared: { run: 7, at: "x", sha: SHA, base: SHA }, held: [1], closed_at: "2026-12-02T11:00:00Z" });
  const s = stub({ issues: [cleared, issue(13, "modes")], prs: { 1: { id: "P1", state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "master" } } });
  assert.deepEqual(plan({ gh: s.gh, repo: REPO, now: NOW }).requeue, [], "still held");
  const old = issue(12, "census", { state: "closed", cleared: { run: 7, at: "x", sha: SHA, base: SHA }, held: [1], closed_at: "2026-11-25T11:00:00Z" });
  // (an issue cleared a week ago, its pull requests never handled, is still planned: a hold can outlast any window,
  // Codex on #3331)
  assert.deepEqual(plan({ gh: stub({ issues: [old] }).gh, repo: REPO, now: NOW }).requeue.map((r) => r.issue), [12], "cleared a week ago, still planned");
  n += 2;
}
// ---- only bodies the bot wrote and alone edited supply pull requests: a touched cleared issue queues nothing
{
  const cleared = (user) => issue(12, "census", { state: "closed", cleared: { run: 7, at: "x", sha: SHA, base: SHA }, held: [1], closed_at: "2026-12-02T11:00:00Z", user });
  const prs = { 1: { id: "P1", state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "master" } };
  for (const [what, opts] of [
    ["written by someone else", { issues: [cleared("someone")], prs }],
    ["last edited by someone else", { issues: [cleared()], prs, editors: { 12: { author: "github-actions", edits: ["github-actions", "someone"] } } }],
    ["edited by someone else, then by the bot (SEC H1)", { issues: [cleared()], prs, editors: { 12: { author: "github-actions", edits: ["someone", "github-actions"] } } }],
    ["a GraphQL author not the bot", { issues: [cleared()], prs, editors: { 12: { author: "someone", edits: [] } } }],
  ]) {
    assert.deepEqual(plan({ gh: stub(opts).gh, repo: REPO, now: NOW }).requeue, [], what);
    n++;
  }
  // (the same issue untouched: queued)
  assert.equal(plan({ gh: stub({ issues: [cleared()], prs }).gh, repo: REPO, now: NOW }).requeue.length, 1);
  n++;
}
// ---- SEC H2: the marker is this login's own unedited comment, on any page
{
  const cleared = issue(12, "census", { state: "closed", cleared: { run: 7, at: "x", sha: SHA, base: SHA }, held: [1], closed_at: "2026-12-02T11:00:00Z" });
  const prs = { 1: { id: "P1", state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "master" } };
  const filler = Array.from({ length: 100 }, (_, k) => ({ user: { login: "someone" }, created_at: "t", updated_at: "t", body: `note ${k}` }));
  const cases = [
    ["someone else's marker doesn't stop the re-queue", [{ user: { login: "someone" }, created_at: "t", updated_at: "t", body: `${MARKER}\n- #1: queued again` }], 1],
    ["an edited marker of ours doesn't count", [{ user: { login: "admin-person" }, created_at: "t1", updated_at: "t2", body: `${MARKER}\n- #1: queued again` }], 1],
    ["our marker on page 2 does", [...filler, { user: { login: "admin-person" }, created_at: "t1", updated_at: "t1", body: `${MARKER}\n- #1: queued again` }], 0],
    ["our marker without that pull request doesn't", [{ user: { login: "admin-person" }, created_at: "t1", updated_at: "t1", body: `${MARKER}\n- #99: queued again` }], 1],
  ];
  for (const [what, cs, want] of cases) {
    assert.equal(plan({ gh: stub({ issues: [cleared], prs, comments: { 12: cs } }).gh, repo: REPO, now: NOW }).requeue.length, want, what);
    n++;
  }
}
// ---- TESTS-R2: a failed enqueue leaves no marker; the next run tries it again
{
  const cleared = issue(12, "census", { state: "closed", cleared: { run: 7, at: "x", sha: SHA, base: SHA }, held: [1], closed_at: "2026-12-02T11:00:00Z" });
  const prs = { 1: { id: "P1", state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "master" } };
  const s = stub({ issues: [cleared], prs });
  const failing = (args) => { if (args.some((x) => String(x).includes("enqueuePullRequest"))) throw new Error("HTTP 503"); return s.gh(args); };
  const p = plan({ gh: failing, repo: REPO, now: NOW });
  const done = apply({ gh: failing, repo: REPO, p });
  assert.match(done.join(" "), /1 enqueue\(s\) failed, tried again next run/);
  assert.ok(!s.writes.some((w) => String(w[1]).endsWith("/comments")), "no marker after a failure");
  assert.equal(plan({ gh: s.gh, repo: REPO, now: NOW }).requeue[0].prs[0].action, "enqueue", "planned again");
  n += 3;
}
// ---- an edit never lifts the hold: the hold is set, the only open issue is touched, nothing is deleted (SEC on #3331)
{
  const s = stub({ issues: [issue(12, "census")], hold: "12", editors: { 12: { author: "github-actions", edits: ["github-actions", "someone"] } } });
  const p = plan({ gh: s.gh, repo: REPO, now: NOW });
  assert.deepEqual(p.hold, { from: "12", to: "12" }, "the touched issue still holds");
  assert.deepEqual(apply({ gh: s.gh, repo: REPO, p }), []);
  assert.ok(!s.writes.some((w) => w[0] === "DELETE"), "no DELETE");
  // (and from no hold: a touched open issue sets it)
  const t = stub({ issues: [issue(13, "census")], editors: { 13: { author: "github-actions", edits: ["someone"] } } });
  assert.deepEqual(plan({ gh: t.gh, repo: REPO, now: NOW }).hold, { from: "", to: "13" });
  // (but someone else's issue with the label holds nothing)
  assert.deepEqual(plan({ gh: stub({ issues: [issue(14, "census", { user: "someone" })] }).gh, repo: REPO, now: NOW }).hold, { from: "", to: "" });
  n += 5;
}
// ---- the hold follows the trusted lifecycle only (SEC on #3331): a person's label, reopen or close changes nothing
{
  // (1) an unrelated bot issue a person labelled master-red: no hold
  const nightly = issue(20, "x", { title: "Nightly full CI failed on master, 2026-12-02", timeline: [["LabeledEvent", "someone", LABEL]] });
  assert.deepEqual(plan({ gh: stub({ issues: [nightly] }).gh, repo: REPO, now: NOW }).hold, { from: "", to: "" }, "a person's label");
  // (and renamed by a person to look like one: its first title wasn't, still no hold)
  const renamed = issue(21, "x", { title: titleFor("census"), timeline: [["RenamedTitleEvent", "someone", "Nightly full CI failed on master, 2026-12-02"], ["LabeledEvent", "someone", LABEL]] });
  assert.deepEqual(plan({ gh: stub({ issues: [renamed] }).gh, repo: REPO, now: NOW }).hold, { from: "", to: "" }, "a person's rename and label");
  // (2) a cleared bot issue a person reopened: no hold
  const reopened = issue(22, "census", { state: "open", cleared: { run: 7, at: "x", sha: SHA, base: SHA }, timeline: [["LabeledEvent", "github-actions", LABEL], ["ClosedEvent", "github-actions"], ["ReopenedEvent", "someone"]] });
  assert.deepEqual(plan({ gh: stub({ issues: [reopened] }).gh, repo: REPO, now: NOW }).hold, { from: "", to: "" }, "a person's reopen");
  // (3) the real holder closed, or unlabelled, by a person while the hold is set: it still holds, nothing deleted
  for (const [what, extra] of [["closed", ["ClosedEvent", "someone"]], ["unlabelled", ["UnlabeledEvent", "someone", LABEL]]]) {
    const real = issue(23, "census", { state: what === "closed" ? "closed" : "open", timeline: [["LabeledEvent", "github-actions", LABEL], extra] });
    const st = stub({ issues: [real], hold: "23" });
    const p = plan({ gh: st.gh, repo: REPO, now: NOW });
    assert.deepEqual(p.hold, { from: "23", to: "23" }, `a person ${what} the holder`);
    apply({ gh: st.gh, repo: REPO, p });
    assert.ok(!st.writes.some((w) => w[0] === "DELETE"), `${what}: no DELETE`);
  }
  // (the trusted actors: the bot closing it ends the hold; so does the login running apply)
  for (const actor of ["github-actions", "admin-person"]) {
    const done = issue(24, "census", { state: "closed", timeline: [["LabeledEvent", "github-actions", LABEL], ["ClosedEvent", actor]] });
    assert.deepEqual(plan({ gh: stub({ issues: [done], hold: "24" }).gh, repo: REPO, now: NOW }).hold, { from: "24", to: "" }, `closed by ${actor}`);
  }
  // (the rules one by one: a bot-labelled issue whose first title isn't "Master is red: " holds nothing; the real one
  // renamed by a person still holds, by its first title; a trusted unlabel ends the hold, a trusted reopen restores it;
  // a GraphQL author not the bot holds nothing)
  const cases = [
    ["a bot-labelled issue of another kind", issue(30, "x", { title: "Nightly full CI failed on master, 2026-12-02" }), ""],
    ["the real one, renamed by a person", issue(31, "census", { title: "whatever", timeline: [["LabeledEvent", "github-actions", LABEL], ["RenamedTitleEvent", "someone", titleFor("census")]] }), "31"],
    ["unlabelled by the login running apply", issue(32, "census", { timeline: [["LabeledEvent", "github-actions", LABEL], ["UnlabeledEvent", "admin-person", LABEL]] }), ""],
    ["closed by the bot, reopened by the login running apply", issue(33, "census", { timeline: [["LabeledEvent", "github-actions", LABEL], ["ClosedEvent", "github-actions"], ["ReopenedEvent", "admin-person"]] }), "33"],
    ["a GraphQL author not the bot", issue(34, "census", { gqlAuthor: "someone" }), ""],
  ];
  for (const [what, i, want] of cases) assert.equal(plan({ gh: stub({ issues: [i] }).gh, repo: REPO, now: NOW }).hold.to, want, what);
  n += 8 + cases.length;
}
// (a bot issue whose timeline couldn't all be read holds, whatever it looks like: fail closed)
assert.equal(holds({ author: { login: "github-actions" }, title: "anything", timelineItems: { nodes: [] } }, "admin-person", false), true);
assert.equal(holds({ author: { login: "github-actions" }, title: "anything", timelineItems: { nodes: [] } }, "admin-person", true), false);
n += 2;
// ---- the candidate scan is all or nothing: the cap filled, the real holder beyond it, planning stops, nothing written
{
  const s = stub({ issues: [issue(23, "census")], hold: "23", fill: { pages: MAX_CANDIDATE_PAGES } });
  assert.throws(() => plan({ gh: s.gh, repo: REPO, now: NOW }), /the hold can't be computed; nothing written/);
  assert.equal(s.writes.length, 0, "no write at all");
  // (one page under the cap: read to the end, the holder found)
  const t = stub({ issues: [issue(23, "census")], hold: "23", fill: { pages: MAX_CANDIDATE_PAGES - 1 } });
  assert.deepEqual(plan({ gh: t.gh, repo: REPO, now: NOW }).hold, { from: "23", to: "23" });
  n += 3;
}
// ---- Codex on #3331: a pull request two cleared issues list is enqueued once
{
  const a = issue(100, "census", { state: "closed", cleared: { run: 7, at: "x", sha: SHA, base: SHA }, held: [8, 1], closed_at: "2026-12-01T11:00:00Z" });
  const b = issue(101, "modes", { state: "closed", cleared: { run: 9, at: "x", sha: SHA, base: SHA }, held: [8, 2], closed_at: "2026-12-02T17:00:00Z" });
  const prs = Object.fromEntries([1, 2, 8].map((x) => [x, { id: `P${x}`, state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "master" }]));
  const s = stub({ issues: [b, a], prs });
  const p = plan({ gh: s.gh, repo: REPO, now: NOW });
  apply({ gh: s.gh, repo: REPO, p });
  assert.deepEqual(s.writes.filter((w) => w[0] === "enqueue").map((w) => w[1]).sort(), ["P1", "P2", "P8"], "each once");
  assert.deepEqual(p.requeue.find((r) => r.issue === 101).prs.find((x) => x.n === 8), { n: 8, action: "with", issue: 100 });
  n += 2;
}
// (polls one after another: the markers a poll posts are read by the next, at times after every close; fail(write)
// names a write that throws HTTP 503 instead, once)
function polls({ issues, prs, fail = () => false, editors = {} }) {
  const comments = {};
  const s = stub({ issues, prs, comments, editors });
  const enqueues = [];
  let t = Date.parse("2026-12-03T00:00:00Z");
  const failed = new Set();
  const gh = (args) => {
    const enq = args[1] === "graphql" && args.some((x) => x.includes("enqueuePullRequest"));
    const post = args.includes("-X") && /issues\/(\d+)\/comments$/.exec(args[3] ?? "");
    const key = enq ? `enqueue ${args.find((x) => x.startsWith("id="))}` : post ? `marker #${post[1]}` : "";
    if (key && fail(key) && !failed.has(key)) { failed.add(key); throw new Error("HTTP 503: Service Unavailable"); }
    if (enq) enqueues.push(args.find((x) => x.startsWith("id=")).slice(3));
    if (post) {
      const at = new Date((t += 60000)).toISOString().replace(/\.000Z$/, "Z");
      (comments[post[1]] ??= []).push({ user: { login: "admin-person" }, created_at: at, updated_at: at, body: args.find((x) => x.startsWith("body=")).slice(5) });
    }
    return s.gh(args);
  };
  const poll = () => { try { apply({ gh, repo: REPO, p: plan({ gh, repo: REPO, now: NOW }) }); } catch (e) { if (!/503/.test(e.message)) throw e; } };
  return { poll, enqueues, comments };
}
const openPrs = (...ns) => Object.fromEntries(ns.map((x) => [x, { id: `P${x}`, state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "master" }]));
const twoIssues = () => [
  issue(100, "census", { state: "closed", cleared: { run: 7, at: "x", sha: SHA, base: SHA }, held: [8], closed_at: "2026-12-01T11:00:00Z" }),
  issue(101, "modes", { state: "closed", cleared: { run: 9, at: "x", sha: SHA, base: SHA }, held: [8], closed_at: "2026-12-02T17:00:00Z" }),
];
// ---- Codex on #3331: #8 queued and recorded on #100, the marker on #101 failing (503), #8 ejected before the next
// poll: that poll doesn't queue it again; #100's line names #101, whose hold it released too
{
  const r = polls({ issues: twoIssues(), prs: openPrs(8), fail: (k) => k === "marker #101" });
  r.poll();
  assert.equal(r.comments["101"], undefined, "the marker on #101 failed");
  r.poll();
  r.poll();
  assert.deepEqual(r.enqueues, ["P8"], "one enqueue for one hold release");
  n += 2;
}
// (the enqueue under #100 failing: #101's line naming #100 counts as nothing, so the next poll tries #8 again, and
// once that succeeds nothing more)
{
  const r = polls({ issues: twoIssues(), prs: openPrs(8), fail: (k) => k === "enqueue id=P8" });
  r.poll();
  assert.match(r.comments["101"][0].body, /^- #8: handled with #100$/m);
  assert.deepEqual(r.enqueues, [], "the first enqueue failed");
  r.poll();
  r.poll();
  assert.deepEqual(r.enqueues, ["P8"], "tried again, then done");
  n += 3;
}
// (a line answers only the issues it names: #8 queued again for #100, then held by #102, is queued again when #102
// clears)
{
  const later = issue(102, "census", { state: "closed", cleared: { run: 11, at: "x", sha: SHA, base: SHA }, held: [8], closed_at: "2026-12-04T09:00:00Z" });
  const first = twoIssues().slice(0, 1);
  const r = polls({ issues: first, prs: openPrs(8) });
  r.poll();
  first.push(later);
  r.poll();
  r.poll();
  assert.deepEqual(r.enqueues, ["P8", "P8"], "once per hold");
  n += 1;
}
// (SEC on #3331: a marker and a close in the same second can't be ordered, so which issues a requeue released is named
// on its line, not inferred from times.  The first poll's marker is posted at 2026-12-03T00:01:00Z; #102 closes in
// that same second, either after the poll, a new hold, queued again, or before it, released with #100, once)
{
  const same = (k) => issue(k, "census", { state: "closed", cleared: { run: 11, at: "x", sha: SHA, base: SHA }, held: [8], closed_at: "2026-12-03T00:01:00Z" });
  const after = twoIssues().slice(0, 1);
  const r = polls({ issues: after, prs: openPrs(8) });
  r.poll();
  assert.equal(r.comments["100"][0].created_at, "2026-12-03T00:01:00Z");
  after.push(same(102));
  r.poll();
  r.poll();
  assert.deepEqual(r.enqueues, ["P8", "P8"], "closed after the marker, in its second: a new hold, queued again");
  const before = polls({ issues: [twoIssues()[0], same(102)], prs: openPrs(8), fail: (k) => k === "marker #102" });
  before.poll();
  assert.match(before.comments["100"][0].body, /^- #8: queued again \[also #102\]$/m);
  before.poll();
  before.poll();
  assert.deepEqual(before.enqueues, ["P8"], "closed before the marker, in its second: released with #100, once");
  n += 4;
}
// (Codex on #3331: #8 queued and both markers posted, then someone else edits #100's body, and #8 is ejected: #100 is
// no longer trusted to plan from, but its marker, this login's own and unedited, still releases #101 with it; so too
// when the edit leaves no block to parse)
for (const edit of ["a note added", "the block gone"]) {
  const issues = twoIssues(), editors = {};
  const r = polls({ issues, prs: openPrs(8), editors });
  r.poll();
  assert.match(r.comments["100"][0].body, /^- #8: queued again \[also #101\]$/m);
  editors[100] = { author: "github-actions", edits: ["github-actions", "someone"] };
  if (edit === "the block gone") issues[0].body = "Master is red. (edited)";
  r.poll();
  r.poll();
  assert.deepEqual(r.enqueues, ["P8"], `${edit}: one enqueue for one hold release`);
  n += 2;
}
// (more closed master-red issues than the scan reads: the requeue isn't planned, and nothing of it is written; the
// hold, computed from the open issues alone, still follows them)
{
  const many = Array.from({ length: 100 }, (_, k) => issue(5000 + k, "x", { state: "closed", cleared: { run: 1, at: "x", sha: SHA, base: SHA }, held: [], closed_at: "2026-12-01T00:00:00Z" }));
  const s = stub({ issues: [] });
  const gh = (args) => (String(args[1] ?? "").includes("issues?state=closed") ? many : s.gh(args));
  const p = plan({ gh, repo: REPO, now: NOW });
  assert.match(p.requeueError ?? "", /can't all be read; nothing written/);
  assert.deepEqual(p.requeue, []);
  apply({ gh, repo: REPO, p });
  assert.equal(s.writes.length, 0);
  n += 3;
}
// ---- Codex on #3331 (28ec7af0): a comment read that fails can't keep the queue held.  #100 was closed by hand, never
// cleared, and reading its comments answers 503; #101 is cleared and held #8.  Only cleared issues' comments are read,
// so the hold goes and #8 is queued on the first poll; and if a cleared issue's read fails, the hold still goes and the
// requeue waits for the next run.
{
  const manual = issue(100, "census", { state: "closed", closed_at: "2026-12-02T10:00:00Z" });
  const cleared = issue(101, "census", { state: "closed", cleared: { run: 7, at: "2026-12-02T11:00:00Z", sha: SHA, base: SHA }, held: [8], closed_at: "2026-12-02T11:00:00Z" });
  const prs = { 8: { id: "P8", state: "OPEN", isDraft: false, isInMergeQueue: false, baseRefName: "master" } };
  const failOn = (s, k) => (args) => { if (args.join(" ").includes(`issues/${k}/comments?`)) throw new Error("HTTP 503: Service Unavailable"); return s.gh(args); };
  const s = stub({ issues: [manual, cleared], hold: "100", prs });
  const gh = failOn(s, 100);
  const p = plan({ gh, repo: REPO, now: NOW });
  assert.deepEqual(p.hold, { from: "100", to: "" }, "no open holder: the hold goes");
  assert.equal(p.requeueError, undefined, "the never-cleared issue's comments aren't read");
  assert.deepEqual(p.requeue.map((r) => [r.issue, r.prs.map((x) => [x.n, x.action])]), [[101, [[8, "enqueue"]]]]);
  apply({ gh, repo: REPO, p });
  assert.deepEqual(s.writes[0], ["DELETE", `repos/${REPO}/actions/variables/${VARIABLE}`]);
  assert.deepEqual(s.writes.filter((w) => w[0] === "enqueue"), [["enqueue", "P8"]], "#8 queued on the first poll");
  // (the cleared issue's own read failing: the hold still goes, nothing is queued, and the error is reported)
  const t = stub({ issues: [manual, cleared], hold: "100", prs });
  const gt = failOn(t, 101);
  const q = plan({ gh: gt, repo: REPO, now: NOW });
  assert.deepEqual(q.hold, { from: "100", to: "" });
  assert.deepEqual(q.requeue, [], "no partial requeue");
  assert.match(q.requeueError ?? "", /503/);
  apply({ gh: gt, repo: REPO, p: q });
  assert.deepEqual(t.writes, [["DELETE", `repos/${REPO}/actions/variables/${VARIABLE}`]], "only the hold's removal");
  n += 9;
}
console.log(`queue health apply: ${n} checks pass`);
