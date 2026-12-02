#!/usr/bin/env node
// Does any pull request in this merge queue group carry the `full-ci` label?  A merge_group payload has no labels, and
// the queue runs affected-only since Dec 1 2026 (scripts/ci-paths.mjs, CI_QUEUE_FULL_CI), so the label has to be read
// back.  The group's pull requests are its squash commits from the queue's base_sha to the checked-out head_sha, each
// subject ending "(#N)", from where the whole stack leaves the target branch; the newest is the pull request the
// queue's ref names (gh-readonly-queue/<base>/pr-N-<sha>).
// Each one's labels are read from the issues API with the run's read-only token.  The answer is "false" only when
// every commit names exactly one pull request, the newest is the ref's, and every lookup answered with a label list
// without full-ci; anything else (another event, an odd commit, a failed or partial lookup) is "true": the full tier.
// Only the one word is printed, never a label name.  And whether EVERY pull request in the group has master-fix, the
// label that passes the queue's hold while master is red (scripts/queue-health.mjs): "true" only when all were read and
// every one has it; anything else is "false", held.
//   queueFullCi({ env, commits, fetch }) -> { fullCi, masterFix, reason }
//   node scripts/ci-queue-labels.mjs   (in ci.yml's changes job: prints full_ci=true|false and master_fix=true|false)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
// (at most this many pull requests in one group: the ruleset's max_entries_to_build and _to_merge are far below it)
export const MAX_PRS = 50;

// The group's pull request numbers, oldest first, from its commits' subjects (oldest first), or a reason it can't be read
export function groupPrs(subjects, ref) {
  const m = /^refs\/heads\/gh-readonly-queue\/[^/]+(?:\/[^/]+)*\/pr-([1-9][0-9]*)-[0-9a-f]{40}$/.exec(ref ?? "");
  if (!m) return { error: "the ref isn't a merge queue ref" };
  if (!Array.isArray(subjects) || subjects.length === 0) return { error: "the group has no commits" };
  if (subjects.length > MAX_PRS) return { error: `the group has ${subjects.length} commits` };
  const prs = [];
  for (const s of subjects) {
    const n = /\(#([1-9][0-9]*)\)$/.exec(String(s).trim());
    if (!n) return { error: "a commit's subject names no pull request" };
    prs.push(Number(n[1]));
  }
  if (new Set(prs).size !== prs.length) return { error: "a pull request appears twice" };
  if (prs[prs.length - 1] !== Number(m[1])) return { error: "the newest commit isn't the ref's pull request" };
  return { prs };
}

export async function queueFullCi({ env = process.env, commits, fetch = globalThis.fetch } = {}) {
  const yes = (reason) => ({ fullCi: true, masterFix: false, reason });
  if (env.GITHUB_EVENT_NAME !== "merge_group") return yes("not a merge group");
  const repo = env.GITHUB_REPOSITORY ?? "";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) return yes("no repository");
  if (!env.GH_TOKEN) return yes("no token");
  let subjects;
  try {
    subjects = commits ? commits() : readSubjects(env);
  } catch (e) {
    return yes(`the group's commits can't be read: ${String(e?.message ?? e).split("\n")[0]}`);
  }
  const g = groupPrs(subjects, env.GITHUB_REF);
  if (g.error) return yes(g.error);
  const api = env.GITHUB_API_URL || "https://api.github.com";
  let fullCi = false, why = "", masterFix = true;
  for (const n of g.prs) {
    let body;
    try {
      const r = await fetch(`${api}/repos/${repo}/issues/${n}`, {
        headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
        signal: AbortSignal.timeout(20_000),
      });
      if (r.status !== 200) return yes(`#${n}'s lookup answered ${r.status}`);
      body = await r.json();
    } catch (e) {
      return yes(`#${n}'s lookup failed: ${e?.name ?? "error"}`);
    }
    if (body?.number !== n || !body?.pull_request || !Array.isArray(body?.labels)) return yes(`#${n}'s answer isn't that pull request's`);
    const names = body.labels.map((l) => (typeof l === "string" ? l : l?.name));
    if (names.includes("full-ci") && !fullCi) { fullCi = true; why = `#${n} has full-ci`; }
    if (!names.includes("master-fix")) masterFix = false;
  }
  return { fullCi, masterFix, reason: fullCi ? why : `${g.prs.length} pull request(s) read, none has full-ci` };
}

// (the subjects from base_sha to head_sha, oldest first; the checkout must be the group's head, as ci-paths.mjs checks)
function readSubjects(env) {
  const ev = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  const { base_sha: base, head_sha: head } = ev.merge_group ?? {};
  if (!SHA.test(base ?? "") || !SHA.test(head ?? "") || base === head) throw new Error("no base_sha and head_sha");
  const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
  if (git("rev-parse", "HEAD") !== head) throw new Error("the checkout isn't the group's head");
  git("merge-base", "--is-ancestor", base, head);
  // (every entry of the stack, not only the newest: a stacked entry's base_sha is the entry ahead of it, and a passing
  // run merges the entries ahead too; so from where the stack leaves origin/<base_ref>, as ci-paths.mjs classifies)
  const target = String(ev.merge_group.base_ref ?? "").replace(/^refs\/heads\//, "");
  if (!/^[A-Za-z0-9._/-]+$/.test(target)) throw new Error("no base_ref");
  const stackBase = git("merge-base", git("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${target}^{commit}`), head);
  git("merge-base", "--is-ancestor", stackBase, base);
  return git("log", "--reverse", "--first-parent", "--format=%s", `${stackBase}..${head}`).split("\n").filter(Boolean);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { fullCi, masterFix, reason } = await queueFullCi();
  console.error(`queue full-ci: ${fullCi}, master-fix: ${masterFix} (${reason})`);
  console.log(`full_ci=${fullCi}`);
  console.log(`master_fix=${masterFix}`);
}
