// ci: checks.3 order=99
// scripts/ci-queue-labels.mjs: a merge queue group's pull requests read from its squash commits, and their labels
// looked up; "false" (affected-only) only when every one was read and none has full-ci, anything else the full tier
import assert from "node:assert/strict";
import { groupPrs, queueFullCi, MAX_PRS } from "./ci-queue-labels.mjs";

const REF = (n) => `refs/heads/gh-readonly-queue/master/pr-${n}-${"c".repeat(40)}`;
const ENV = { GITHUB_EVENT_NAME: "merge_group", GITHUB_REPOSITORY: "o/r", GH_TOKEN: "t", GITHUB_REF: REF(12) };
let n = 0;

// ---- the group's pull requests
assert.deepEqual(groupPrs(["a fix (#10)", "b: more (#11)", "c (#12)"], REF(12)), { prs: [10, 11, 12] });
assert.deepEqual(groupPrs(["c, cf. (#3) (#12)"], REF(12)), { prs: [12] }, "the number GitHub appends, the last");
for (const [subjects, ref, re] of [
  [["c (#12)"], "refs/heads/master", /isn't a merge queue ref/],
  [[], REF(12), /no commits/],
  [["a (#10)", "a merge without a number"], REF(12), /names no pull request/],
  [["a (#12)", "b (#12)"], REF(12), /appears twice/],
  [["a (#10)", "b (#11)"], REF(12), /isn't the ref's/],
  [Array.from({ length: MAX_PRS + 1 }, (_, i) => `x (#${i + 1})`), REF(MAX_PRS + 1), /commits/],
]) { assert.match(groupPrs(subjects, ref).error ?? "", re, JSON.stringify(subjects).slice(0, 60)); }
n += 8;

// ---- the lookups
const issues = (labelsByPr, status = 200) => {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push([url, init.headers.authorization]);
    const pr = Number(/\/issues\/(\d+)$/.exec(url)[1]);
    return new Response(JSON.stringify({ number: pr, pull_request: {}, labels: (labelsByPr[pr] ?? []).map((name) => ({ name })) }), { status });
  };
  return { fetch, seen };
};
const commits = (...s) => () => s;
{
  const a = issues({ 10: ["bug"], 12: ["size-accepted"] });
  const r = await queueFullCi({ env: ENV, commits: commits("a (#10)", "c (#12)"), fetch: a.fetch });
  assert.equal(r.fullCi, false, r.reason);
  assert.deepEqual(a.seen.map(([u]) => u), ["https://api.github.com/repos/o/r/issues/10", "https://api.github.com/repos/o/r/issues/12"]);
  assert.equal(a.seen[0][1], "Bearer t");
  n += 3;
}
assert.equal((await queueFullCi({ env: ENV, commits: commits("a (#10)", "c (#12)"), fetch: issues({ 10: ["full-ci"] }).fetch })).fullCi, true, "an older entry's full-ci");
assert.equal((await queueFullCi({ env: ENV, commits: commits("c (#12)"), fetch: issues({ 12: ["full-ci"] }).fetch })).fullCi, true, "the ref's own full-ci");
n += 2;
// (master-fix: true only when every pull request in the group has it)
{
  const r = await queueFullCi({ env: ENV, commits: commits("a (#10)", "c (#12)"), fetch: issues({ 10: ["master-fix"], 12: ["master-fix", "bug"] }).fetch });
  assert.deepEqual([r.fullCi, r.masterFix], [false, true]);
  assert.equal((await queueFullCi({ env: ENV, commits: commits("a (#10)", "c (#12)"), fetch: issues({ 10: ["master-fix"] }).fetch })).masterFix, false, "one without it");
  const both = await queueFullCi({ env: ENV, commits: commits("c (#12)"), fetch: issues({ 12: ["master-fix", "full-ci"] }).fetch });
  assert.deepEqual([both.fullCi, both.masterFix], [true, true], "full-ci doesn't stop the scan");
  n += 4;
}
// (any doubt is the full tier, and held)
const doubt = [
  ["another event", { ...ENV, GITHUB_EVENT_NAME: "pull_request" }, commits("c (#12)"), issues({}).fetch],
  ["no token", { ...ENV, GH_TOKEN: "" }, commits("c (#12)"), issues({}).fetch],
  ["no repository", { ...ENV, GITHUB_REPOSITORY: "x" }, commits("c (#12)"), issues({}).fetch],
  ["unreadable commits", ENV, () => { throw new Error("git failed"); }, issues({}).fetch],
  ["an odd commit", ENV, commits("c"), issues({}).fetch],
  ["a 404", ENV, commits("c (#12)"), issues({}, 404).fetch],
  ["a network error", ENV, commits("c (#12)"), async () => { throw new TypeError("fetch failed"); }],
  ["not JSON", ENV, commits("c (#12)"), async () => new Response("nope")],
  ["another number", ENV, commits("c (#12)"), async () => new Response(JSON.stringify({ number: 13, pull_request: {}, labels: [] }))],
  ["an issue, not a pull request", ENV, commits("c (#12)"), async () => new Response(JSON.stringify({ number: 12, labels: [] }))],
  ["no label list", ENV, commits("c (#12)"), async () => new Response(JSON.stringify({ number: 12, pull_request: {} }))],
];
for (const [what, env, c, fetch] of doubt) {
  const r = await queueFullCi({ env, commits: c, fetch });
  assert.deepEqual([r.fullCi, r.masterFix], [true, false], what);
  n++;
}
console.log(`ci queue labels: ${n} checks pass`);
