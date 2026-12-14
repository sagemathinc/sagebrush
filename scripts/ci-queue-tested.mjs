#!/usr/bin/env node
// Was this exact master commit already tested by the merge queue?  The queue pushes to master the very commit its
// merge_group run tested (the CI capacity ruling's second cut, Nov 22 2026: merge_group 45098226265 and push
// 45101250283 both ran 881d80a8, 86 jobs twice).  So a master push whose head_sha has a SUCCESSFUL merge_group run
// of this workflow, in this repository, skips the tests that run repeated (scripts/ci-paths.mjs, CI_QUEUE_TESTED);
// what only a push does still runs.  Any doubt is a full run: another event or ref, no such run, a failed or
// unreadable lookup, an answer that doesn't name this commit, workflow and repository exactly.
// (The queue merges once the run's required `ci` check passed, a moment before the run itself reads completed: a
// matching run still in progress is asked again, every 30 s for at most 3 minutes, then it's a full run.)
//
// And a promotion from next (the `next` model, the coordinator's decision of Dec 13 2026): the hourly full ci.yml and
// app.yml runs, dispatched on next, both passed at a commit S, and every required status check of master's ruleset is
// a successful check run of GitHub Actions at S inside those two runs' check suites; the promoter then opens a pull
// request batch/promote-<sha8 of S> -> master, merged with a merge commit.  The tree that pull request's run tests, and
// the tree master's push of the merge then tests, is S's own tree, so neither repeats the suite:
//   (A) a pull_request whose head branch is exactly batch/promote-<the first 8 hex of its head sha>, whose head
//       repository is this one (a fork's never qualifies) and whose base is this repository's master: S is the head
//       sha from the event payload, the run's checked-out merge commit (GITHUB_SHA) has S as its second parent and S's
//       tree as its own;
//   (B) a push to master of exactly one merge commit (its first parent the push's before) whose second parent is S and
//       whose tree is S's tree.
// In both, S must be on the branch next (compare S...heads/next: ahead or identical) and have the dispatch runs and
// the checks above (promotionTested below).  Names are never trusted
// alone: the commits and trees are compared by sha, check runs count only from the GitHub Actions app (15368) and only
// inside the two runs' own check suites.  Anything unreadable, missing or different: a full run.
//   queueTested({ env, fetch, sleep, tries, event, promotionOnly }) -> { tested, reason }
//   node scripts/ci-queue-tested.mjs   (in ci.yml's changes job: prints queue_tested=true|false for $GITHUB_OUTPUT)
//   node scripts/ci-queue-tested.mjs --promotion   (app.yml's wasm-changes job: the promotion alone, (A) or (B); the
//                                                   merge queue doesn't build the desktop app, so its runs don't count)
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const WORKFLOW = ".github/workflows/ci.yml";
export const APP_WORKFLOW = ".github/workflows/app.yml";
// (GitHub Actions' app id: the only producer of check runs this trusts)
export const ACTIONS_APP_ID = 15368;
export const PROMOTE_HEAD = /^batch\/promote-[0-9a-f]{8}$/;
export const NEXT = "next";
const SHA = /^[0-9a-f]{40}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

// (the event payload GitHub wrote for this run; null when it can't be read: then no promotion)
function readEvent(env) {
  try {
    return env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")) : null;
  } catch {
    return null;
  }
}

export async function queueTested({ env = process.env, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 7, event, promotionOnly = false } = {}) {
  if (!promotionOnly) {
    const queued = await mergeGroupTested({ env, fetch, sleep, tries });
    if (queued.tested) return queued;
    const promoted = await promotionTested({ env, fetch, event: event === undefined ? readEvent(env) : event });
    return promoted.tested ? promoted : { tested: false, reason: `${queued.reason}; ${promoted.reason}` };
  }
  return promotionTested({ env, fetch, event: event === undefined ? readEvent(env) : event });
}

async function mergeGroupTested({ env, fetch, sleep, tries }) {
  const no = (reason) => ({ tested: false, reason });
  if (env.GITHUB_EVENT_NAME !== "push" || env.GITHUB_REF !== "refs/heads/master") return no("not a master push");
  const repo = env.GITHUB_REPOSITORY ?? "", sha = env.GITHUB_SHA ?? "";
  if (!REPO.test(repo) || !SHA.test(sha)) return no("no repository or commit");
  if (!env.GH_TOKEN) return no("no token");
  const api = env.GITHUB_API_URL || "https://api.github.com";
  for (let attempt = 1; ; attempt++) {
    let body;
    try {
      const r = await fetch(`${api}/repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&event=merge_group&per_page=100`, {
        headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
        signal: AbortSignal.timeout(20_000),
      });
      if (r.status !== 200) return no(`the runs lookup answered ${r.status}`);
      body = await r.json();
    } catch (e) {
      return no(`the runs lookup failed: ${e?.name ?? "error"}`);
    }
    const runs = (Array.isArray(body?.workflow_runs) ? body.workflow_runs : []).filter((r) => r?.head_sha === sha && r?.event === "merge_group" &&
      r?.path === WORKFLOW && r?.repository?.full_name === repo && r?.head_repository?.full_name === repo);
    const run = runs.find((r) => r.status === "completed" && r.conclusion === "success");
    if (run) return { tested: true, reason: `merge_group run ${run.id} passed on ${sha.slice(0, 12)}` };
    if (!runs.some((r) => r.status !== "completed")) return no(`no successful merge_group run on ${sha.slice(0, 12)}`);
    if (attempt >= tries) return no(`the merge_group run on ${sha.slice(0, 12)} hadn't completed after ${tries} lookups`);
    await sleep(30_000);
  }
}

// (a refusal carried as an exception through the lookups below: its message is the reason)
class No extends Error {}

export async function promotionTested({ env = process.env, fetch = globalThis.fetch, event = readEvent(env) } = {}) {
  const no = (reason) => ({ tested: false, reason: `no promotion: ${reason}` });
  const repo = env.GITHUB_REPOSITORY ?? "", sha = env.GITHUB_SHA ?? "", name = env.GITHUB_EVENT_NAME;
  const pullRequest = name === "pull_request", masterPush = name === "push" && env.GITHUB_REF === "refs/heads/master";
  if (!pullRequest && !masterPush) return no("neither a pull request nor a master push");
  if (!REPO.test(repo) || !SHA.test(sha)) return no("no repository or commit");
  if (!env.GH_TOKEN) return no("no token");
  if (event === null || typeof event !== "object" || Array.isArray(event)) return no("no event payload");
  const api = env.GITHUB_API_URL || "https://api.github.com";
  const get = async (path) => {
    let r;
    try {
      r = await fetch(`${api}/repos/${repo}/${path}`, {
        headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      throw new No(`${path.split("?")[0]} failed: ${e?.name ?? "error"}`);
    }
    if (r.status !== 200) throw new No(`${path.split("?")[0]} answered ${r.status}`);
    try {
      return await r.json();
    } catch {
      throw new No(`${path.split("?")[0]} isn't JSON`);
    }
  };
  const commit = async (c) => {
    const body = await get(`git/commits/${c}`);
    const tree = body?.tree?.sha, parents = Array.isArray(body?.parents) ? body.parents.map((p) => p?.sha) : null;
    if (body?.sha !== c || !SHA.test(tree ?? "") || parents === null || !parents.every((p) => SHA.test(p ?? ""))) throw new No(`commit ${c.slice(0, 12)} unreadable`);
    return { tree, parents };
  };
  try {
    // (S, and the commit this run tests, whose tree must be S's)
    let S, tested;
    if (pullRequest) {
      const pr = event.pull_request;
      if (pr?.base?.ref !== "master" || pr?.base?.repo?.full_name !== repo) return no("not a pull request into this repository's master");
      const head = pr?.head;
      if (typeof head?.ref !== "string" || !PROMOTE_HEAD.test(head.ref)) return no("the head branch isn't batch/promote-<sha8>");
      // (a fork's, or a deleted fork's, head never qualifies)
      if (head?.repo?.full_name !== repo) return no("the head isn't this repository's");
      S = head?.sha;
      if (!SHA.test(S ?? "") || head.ref !== `batch/promote-${S.slice(0, 8)}`) return no("the head branch doesn't name the head commit");
      if (!Number.isInteger(pr?.number) || env.GITHUB_REF !== `refs/pull/${pr.number}/merge`) return no("not the pull request's merge ref");
      // (the run checks out GITHUB_SHA, the merge of S into master: its second parent must be S, its tree S's tree)
      tested = await commit(sha);
      if (tested.parents.length !== 2 || tested.parents[1] !== S) return no(`the merge ref ${sha.slice(0, 12)} isn't a merge of the head`);
    } else {
      const before = event.before;
      if (event.after !== sha || !SHA.test(before ?? "")) return no("the push's before or after isn't this commit's");
      tested = await commit(sha);
      if (tested.parents.length !== 2 || tested.parents[0] !== before) return no(`${sha.slice(0, 12)} isn't one merge commit onto master's previous head`);
      S = tested.parents[1];
    }
    const s = await commit(S);
    if (s.tree !== tested.tree) return no(`the tree of ${sha.slice(0, 12)} isn't the tree of ${S.slice(0, 12)}`);
    // (the full runs dispatched on next at S, ci.yml's and app.yml's: of each, the newest completed run must be a success)
    // (S is on the branch next, as promote-next.py requires: next's head is S or a descendant of it.  The compare names
    // refs/heads/next explicitly, so a tag named next can't stand in for the branch.  The run objects below carry
    // head_branch, which for a dispatch on a tag is the tag's name, and no ref, so they alone can't tell a run on a tag
    // named next from one on the branch; this check is what pins S to the branch)
    const onNext = await get(`compare/${S}...heads/${NEXT}?per_page=1`);
    if (onNext?.base_commit?.sha !== S || !["ahead", "identical"].includes(onNext?.status)) return no(`${S.slice(0, 12)} isn't on ${NEXT} (compare: ${onNext?.status})`);
    const suites = new Map();
    for (const path of [WORKFLOW, APP_WORKFLOW]) {
      const file = path.split("/").pop();
      const body = await get(`actions/workflows/${file}/runs?head_sha=${S}&event=workflow_dispatch&branch=${NEXT}&per_page=100`);
      const all = Array.isArray(body?.workflow_runs) ? body.workflow_runs : null;
      if (all === null || !(Number(body?.total_count) <= all.length)) return no(`${file}'s runs at ${S.slice(0, 12)} unreadable or more than a page`);
      const runs = all.filter((r) => r?.head_sha === S && r?.event === "workflow_dispatch" && r?.head_branch === NEXT && r?.path === path &&
        r?.repository?.full_name === repo && r?.head_repository?.full_name === repo && r?.status === "completed" && Number.isInteger(r?.id));
      const run = runs.sort((a, b) => b.id - a.id)[0];
      if (!run) return no(`no completed dispatch run of ${file} on ${NEXT} at ${S.slice(0, 12)}`);
      if (run.conclusion !== "success") return no(`the newest dispatch run of ${file} at ${S.slice(0, 12)}, ${run.id}, concluded ${run.conclusion}`);
      if (!Number.isInteger(run.check_suite_id) || run.check_suite_id <= 0) return no(`run ${run.id} has no check suite`);
      suites.set(run.check_suite_id, run.id);
    }
    // (G2: every required status check of master's ruleset, a successful GitHub Actions check run at S in those suites)
    const rules = await get("rules/branches/master");
    if (!Array.isArray(rules)) return no("master's rules unreadable");
    const contexts = [];
    for (const rule of rules) {
      if (rule?.type !== "required_status_checks") continue;
      const checks = rule?.parameters?.required_status_checks;
      if (!Array.isArray(checks)) return no("a required_status_checks rule without its checks");
      for (const c of checks) {
        if (typeof c?.context !== "string" || c.context === "") return no("a required status check without a name");
        contexts.push(c.context);
      }
    }
    if (contexts.length === 0) return no("master requires no status check");
    for (const context of [...new Set(contexts)]) {
      const body = await get(`commits/${S}/check-runs?check_name=${encodeURIComponent(context)}&filter=latest&per_page=100`);
      const all = Array.isArray(body?.check_runs) ? body.check_runs : null;
      if (all === null || !(Number(body?.total_count) <= all.length)) return no(`the check runs ${context} at ${S.slice(0, 12)} unreadable or more than a page`);
      const ours = all.filter((c) => c?.name === context && c?.head_sha === S && c?.app?.id === ACTIONS_APP_ID && suites.has(c?.check_suite?.id));
      if (ours.length === 0) return no(`no ${context} check run of GitHub Actions at ${S.slice(0, 12)} in the dispatch runs' suites`);
      if (!ours.every((c) => c.status === "completed" && c.conclusion === "success")) return no(`${context} at ${S.slice(0, 12)} isn't a success`);
    }
    return { tested: true, reason: `promoted ${S.slice(0, 12)}: next's dispatch runs ${[...suites.values()].join(" and ")} passed, with ${[...new Set(contexts)].join(", ")}, on the same tree` };
  } catch (e) {
    if (e instanceof No) return no(e.message);
    return no(`a lookup failed: ${e?.name ?? "error"}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { tested, reason } = await queueTested({ promotionOnly: process.argv.includes("--promotion") });
  console.error(`queue tested: ${tested} (${reason})`);
  console.log(`queue_tested=${tested}`);
}
