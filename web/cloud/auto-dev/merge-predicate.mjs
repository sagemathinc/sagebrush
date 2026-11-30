// What to do with the open automatic bump PR (plan-auto-dev-deploy r2 §1 C; dev-auto-deploy r3 §6, the exact
// predicate): merge it, leave it, or close it.  Every condition, or the reasons not.  Nothing here retries: a red run or
// a hold leaves the PR for the coordinator.
//   decide({ pr, files, lockAtHead, headParents, runs, jobsAttempt1, mainHead, app, releasesBase, releasesHead,
//     protectedPaths, enabled }) -> { action: "merge" | "wait" | "block" | "close" | "noop", reasons, label? }
// pr: the pull request (REST); files: its changed files; lockAtHead: core.lock's text at its head; headParents:
// the head commit's parents; runs: EVERY ci run at its head (REST, latest attempt each); jobsAttempt1: for each of
// those runs, by id, its FIRST attempt's jobs (/runs/{id}/attempts/1/jobs); mainHead: main's commit now; app: the
// bump App's login ("<slug>[bot]"); releasesBase / releasesHead: web/cloud/sync/releases.json at main and at its head;
// protectedPaths: the core paths under protected.mjs's PROTECTED changed from main's core.lock to its head's (git's
// answer, never the body's text); enabled: the switch (flag.mjs).  It merges only when ALL of these hold: the App's PR,
// not a draft, from this repository, base main, its head's one parent main's head, no hold or auto-blocked label;
// exactly two files changed, core.lock (the selected commit and a newline) and web/cloud/sync/releases.json (main's with
// exactly that one entry appended, releases.mjs); every ci run at its head green on its first attempt with its required
// jobs; no protected path changed; and the switch on.  With the switch off, a PR that would merge waits for a person.
//   noop: already merged or closed (a second look).  close: main moved (the head's parent isn't main's head), so
// the tested tree isn't what would merge; a fresh bump follows.  wait: a run is still going, or none has started.
// block: anything else that fails; it stays open with the reasons (label auto-blocked:<why>), and an auto-blocked
// or hold label is itself a refusal.
import { RELEASES, oneAppend } from "./releases.mjs";

export const REQUIRED_JOBS = ["cloud", "cloud-lti"];
export const HOLD = "hold";
export const BLOCKED = "auto-blocked:";
export const BRANCH = /^auto\/core-([0-9a-f]{8})-([0-9a-f]{8})$/;
const LOCK = /^([0-9a-f]{40})\n$/;
export const OVERLAY_LABEL = "auto-blocked:overlay";

export function decide({ pr, files, lockAtHead, headParents, runs, jobsAttempt1, mainHead, app, releasesBase, releasesHead, protectedPaths, enabled = false }) {
  const reasons = [];
  const no = (m) => reasons.push(m);
  if (pr?.merged || pr?.state !== "open") return { action: "noop", reasons: [`the PR is ${pr?.merged ? "merged" : pr?.state}`] };
  if (!mainHead || !Array.isArray(headParents) || headParents.length !== 1 || headParents[0] !== mainHead) {
    return { action: "close", reasons: ["main has moved (the bump commit's parent isn't main's head): close it and bump afresh"] };
  }
  if (pr.draft) no("the PR is a draft");
  if (!app || pr.user?.login !== app) no(`opened by ${pr.user?.login}, not ${app}`);
  if (!pr.head?.repo?.full_name || pr.head.repo.full_name !== pr.base?.repo?.full_name) no("its head isn't in this repository");
  const b = BRANCH.exec(pr.head?.ref ?? "");
  if (!b) no(`branch ${pr.head?.ref} isn't auto/core-<core8>-<main8>`);
  else if (!mainHead.startsWith(b[2])) no(`the branch names main ${b[2]}, main is ${mainHead.slice(0, 8)}`);
  const names = (files ?? []).map((f) => f.filename).sort();
  if (JSON.stringify(names) !== JSON.stringify(["core.lock", RELEASES]) || !files.every((f) => f.status === "modified")) no(`it changes ${JSON.stringify(names)}, not exactly core.lock and ${RELEASES} (both modified)`);
  const l = LOCK.exec(lockAtHead ?? "");
  if (!l) no("core.lock at its head isn't one commit and a newline");
  else {
    if (b && !l[1].startsWith(b[1])) no(`core.lock names ${l[1].slice(0, 8)}, the branch ${b[1]}`);
    for (const r of oneAppend(releasesBase ?? "", releasesHead ?? "", l[1])) no(r);
  }
  let overlay = false;
  if (!Array.isArray(protectedPaths)) no("the protected paths weren't computed");
  else if (protectedPaths.length) { overlay = true; no(`core changed ${protectedPaths.length} protected path(s), e.g. ${protectedPaths.slice(0, 3).join(", ")}: a cloud port or a person's decision first`); }
  if (pr.base?.ref !== "main") no(`its base is ${pr.base?.ref}, not main`);
  for (const x of pr.labels ?? []) if (x.name === HOLD || x.name.startsWith(BLOCKED)) no(`it's labelled ${x.name}`);
  const mine = (runs ?? []).filter((r) => r.name === "ci" && r.head_sha === pr.head?.sha);
  if (mine.length === 0) return { action: reasons.length ? "block" : "wait", reasons: [...reasons, "no ci run at its head yet"] };
  let going = false;
  for (const r of mine) {
    if (r.run_attempt !== 1) no(`ci run ${r.id} was re-run (attempt ${r.run_attempt}): only a first attempt counts`);
    else if (r.status !== "completed") going = true;
    else if (r.conclusion !== "success") no(`ci run ${r.id} (${r.event}) concluded ${r.conclusion}`);
    else {
      const jobs = jobsAttempt1?.[r.id];
      if (!Array.isArray(jobs)) { no(`no first-attempt jobs for ci run ${r.id}`); continue; }
      for (const j of REQUIRED_JOBS) {
        const js = jobs.filter((x) => x.name === j);
        if (js.length !== 1) no(`ci run ${r.id}: ${js.length} jobs named ${j}`);
        else if (js[0].conclusion !== "success") no(`ci run ${r.id}: job ${j} concluded ${js[0].conclusion}`);
      }
      for (const x of jobs) if (!REQUIRED_JOBS.includes(x.name) && !["success", "skipped"].includes(x.conclusion)) no(`ci run ${r.id}: job ${x.name} concluded ${x.conclusion}`);
    }
  }
  if (reasons.length) return { action: "block", reasons, ...(overlay ? { label: OVERLAY_LABEL } : {}) };
  if (going) return { action: "wait", reasons: ["a ci run at its head is still going"] };
  if (enabled !== true) return { action: "wait", reasons: ["every condition holds, but the automatic merge is off (scripts/auto-dev.config.json): a person merges it"] };
  return { action: "merge", reasons: [] };
}
