#!/usr/bin/env node
// The frozen replay list for ci/pretest/replay/ (coordinator's ruling, Dec 10; the security review's SEC A conditions; the Codex review's
// receipts). Read-only on GitHub (gh, signed in); writes nothing but its two output files.
//
//   node scripts/pretest-replay-list.mjs --image pretest-img-... --ci-local <sha> --out ci/pretest/replay/<name>.jsonl
//       [--frozen-at ISO] [--hours 72] [--max 40] [--lanes 24] [--usd-cap 60] [--reds N] [--reference CLONE]
//
// The rule, fixed here before any replay result exists:
//   - every run of the `ci` workflow (ci.yml) that COMPLETED within --hours before --frozen-at (default: now) with
//     conclusion success or failure (cancelled, skipped, timed out and the rest are out), for a pull_request event
//     from a branch of this repository to master (pick()'s own eligibility: no forks), or a push to master;
//   - one entry per distinct head: the latest completed run for it;
//   - its receipts: the run id and attempt, completed_at, the jobs (ids, names, conclusions), the commit GitHub
//     actually tested (the checkout's merge commit for a PR; the pushed commit for master), that commit's tree, and
//     the base: the merge commit's first parent (for master: the pushed commit's first parent);
//   - the merge commit must still be fetchable by sha and be exactly "Merge <head> into <base>", else no provable
//     tree: the head is excluded (no credit), with its reason;
//   - GitHub's newest failures up to --reds (default max/2), then its successes, then the remaining failures, each
//     newest first by completed_at; one head per PR; the first --max are the list, the rest excluded ("over max_runs").
// Every excluded run is written to <out>.exclusions.jsonl with its reason. Nothing is chosen by hand.
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { promisify } from "node:util";
const execFileP = promisify(execFile);
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = "sagemathinc/sagebrush";
const SHA = /^[0-9a-f]{40}$/;
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, all) => (x.startsWith("--") ? [...acc, [x.slice(2), all[i + 1]]] : acc), []));
for (const k of ["image", "ci-local", "out"]) if (!args[k]) { console.error(`--${k} is required`); process.exit(2); }
if (!/^pretest-img-[a-z0-9-]+$/.test(args.image) || !SHA.test(args["ci-local"])) { console.error("bad --image or --ci-local"); process.exit(2); }
const frozenAt = args["frozen-at"] ? new Date(args["frozen-at"]) : new Date();
const hours = Number(args.hours ?? 72), max = Number(args.max ?? 40), lanes = Number(args.lanes ?? 24), usdCap = Number(args["usd-cap"] ?? 60);
const since = new Date(frozenAt.getTime() - hours * 3600_000);
// (the service's own limits: a list it would refuse is never written (Codex on #9917))
if (!(Number.isInteger(max) && max >= 1 && max <= 40 && Number.isInteger(lanes) && lanes >= 1 && lanes <= 24 && usdCap > 0 && usdCap <= 60 && hours > 0 && hours <= 72)) {
  console.error("--max is 1-40, --lanes 1-24, --usd-cap at most 60, --hours at most 72"); process.exit(2);
}
if (!args.image.endsWith(`-${args["ci-local"].slice(0, 8)}`)) { console.error("--ci-local must be the image's own sha"); process.exit(2); }

// (each call retried on a server error (5xx) up to 4 times, a few seconds apart)
const ghText = async (path) => {
  for (let i = 0; ; i++) {
    try { return (await execFileP("gh", ["api", path], { encoding: "utf8", maxBuffer: 256 << 20 })).stdout; } catch (e) {
      if (i < 4 && /HTTP 5\d\d|Server Error/.test(String(e.stderr ?? ""))) { await new Promise((r) => setTimeout(r, 3000 * (i + 1))); continue; }
      throw e;
    }
  }
};
const gh = async (path) => JSON.parse(await ghText(path));
const ghAll = async (path, key) => {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const r = await gh(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    out.push(...r[key]);
    if (r[key].length < 100) break;
  }
  return out;
};

// the workflow's completed runs created in the window (a run created before it can't complete within it... except a
// long one: read from a day earlier and filtered on completion time)
// (GitHub's run search returns at most 1,000 runs per query, so the window, from a day before it (a long run created
//  before it can still complete inside it), is read in 3-hour slices, each checked to be under that limit (Codex on #9917))
const runs = [];
for (let t = since.getTime() - 24 * 3600_000; t < frozenAt.getTime(); t += 3 * 3600_000) {
  const a = new Date(t).toISOString().slice(0, 19), b = new Date(Math.min(t + 3 * 3600_000, frozenAt.getTime()) - 1000).toISOString().slice(0, 19);
  const slice = await ghAll(`repos/${REPO}/actions/workflows/ci.yml/runs?status=completed&created=${encodeURIComponent(`${a}Z..${b}Z`)}`, "workflow_runs");
  if (slice.length >= 1000) { console.error(`the slice ${a}..${b} has 1,000 runs or more: the search may be cut`); process.exit(1); }
  runs.push(...slice);
}
const bare = mkdtempSync(join(tmpdir(), "replay-list-"));
spawnSync("git", ["init", "-q", "--bare", bare]);
// (--reference DIR: an existing clone's objects borrowed (read only, through alternates), so a fetch brings only what's new)
if (args.reference) writeFileSync(join(bare, "objects", "info", "alternates"), `${execFileSync("git", ["-C", args.reference, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" }).trim()}/objects\n`);
const git = (...a) => spawnSync("git", ["-C", bare, ...a], { encoding: "utf8" });

const include = [], exclude = [];
const out = (r, reason, extra = {}) => exclude.push({ run_id: r.id, attempt: r.run_attempt, event: r.event, head: r.head_sha, pr: r.pull_requests?.[0]?.number ?? null, completed_at: r.updated_at, conclusion: r.conclusion, reason, ...extra });
const seenHead = new Set();
const cands = [];
for (const r of runs.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))) {
  const done = new Date(r.updated_at);
  if (done < since || done > frozenAt) continue;   // (outside the window: not a candidate at all)
  if (!["success", "failure"].includes(r.conclusion)) { out(r, `conclusion ${r.conclusion}`); continue; }
  const isPr = r.event === "pull_request", isPush = r.event === "push" && r.head_branch === "master";
  if (!isPr && !isPush) { out(r, `event ${r.event}${r.head_branch ? ` on ${r.head_branch}` : ""}`); continue; }
  if (isPr && r.head_repository?.full_name !== REPO) { out(r, "a fork's branch (pick() never takes it)"); continue; }
  // (a PR run counts only for a PR into master; checked before the head is taken, so an ineligible run never hides an
  //  eligible one of the same head (Codex on #9917))
  if (isPr && !r.pull_requests?.some((p) => p.base?.ref === "master")) { out(r, "no PR into master on the run"); continue; }
  if (seenHead.has(r.head_sha)) { out(r, "an older run of a head already listed"); continue; }
  seenHead.add(r.head_sha);
  cands.push({ r, isPr, isPush });
}
// (GitHub's reds first, then its greens, each newest first: the list needs genuine red/red agreements, and the order is
//  fixed here, before any result, by GitHub's own conclusion only)
// (half and half by default (--reds N, default max/2): GitHub's newest reds up to N, then its newest greens, then any reds
//  left; the order depends only on GitHub's conclusion and time)
const redsWanted = Number(args.reds ?? Math.floor(max / 2));
{
  const newest = (a, b) => Date.parse(b.r.updated_at) - Date.parse(a.r.updated_at);
  const reds = cands.filter((c) => c.r.conclusion === "failure").sort(newest), greens = cands.filter((c) => c.r.conclusion === "success").sort(newest);
  cands.splice(0, cands.length, ...reds.slice(0, redsWanted), ...greens, ...reds.slice(redsWanted));
}
// (in batches of 16: each batch's GitHub reads 8 at a time, then its git work one at a time; once the
//  list is full (max distinct PRs), the rest are excluded as over max_runs without being read)
const listedPrs = new Set();
const readBatch = async (batch) => {
  const det = new Array(batch.length);
  let at = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (at < batch.length) {
      const i = at++, { r, isPr } = batch[i];
      try {
        const jobs = (await ghAll(`repos/${REPO}/actions/runs/${r.id}/attempts/${r.run_attempt}/jobs`, "jobs")).map((j) => ({ id: j.id, name: j.name, conclusion: j.conclusion }));
        let log = "";
        // (the first job whose log carries the checkout's merge receipt: a job that failed before its checkout has none
        //  (Codex on #9917))
        if (isPr) {
          for (const j of jobs.filter((x) => x.conclusion && x.conclusion !== "skipped").slice(0, 8)) {
            let t = "";
            try { t = await ghText(`repos/${REPO}/actions/jobs/${j.id}/logs`); } catch { t = ""; }
            if (/HEAD is now at [0-9a-f]+ Merge [0-9a-f]{40} into [0-9a-f]{40}/.test(t)) { log = t; break; }
          }
        }
        det[i] = { jobs, log };
      } catch (e) { det[i] = { error: String(e?.stderr ?? e?.message ?? e).split("\n")[0].slice(0, 120) }; }
      process.stderr.write(`run ${r.id} ${r.event} ${r.head_sha.slice(0, 8)} ${r.conclusion}\n`);
    }
  }));
  return det;
};
for (let k = 0; k < cands.length; k += 16) {
  if (listedPrs.size >= max) {
    for (const { r } of cands.slice(k)) out(r, `over max_runs (${max}): not read`);
    break;
  }
  const batch = cands.slice(k, k + 16);
  const details = await readBatch(batch);
  for (const [i, { r, isPr, isPush }] of batch.entries()) {
    if (listedPrs.size >= max) { out(r, `over max_runs (${max}): not read`); continue; }
    const det = details[i];
    if (det.error) { out(r, `GitHub couldn't be read: ${det.error}`); continue; }
  const { jobs, log } = det;
  let pr = r.pull_requests?.find((p) => p.base?.ref === "master")?.number ?? null;
  let tested, base, tree;
  if (isPush) {
    tested = r.head_sha;
    const f = git("fetch", "--quiet", "--no-tags", `https://github.com/${REPO}`, tested);
    if (f.status !== 0) { out(r, "the pushed commit can't be fetched"); continue; }
    base = git("rev-parse", `${tested}^1`).stdout.trim();
    tree = git("rev-parse", `${tested}^{tree}`).stdout.trim();
    const msg = git("log", "-1", "--format=%s", tested).stdout;
    pr = pr ?? Number((msg.match(/\(#(\d+)\)\s*$/) ?? [])[1] ?? 0);
    if (!pr) { out(r, "a master commit that names no PR"); continue; }
  } else {
    if (!pr) { out(r, "no PR into master on the run"); continue; }
    const m = log.match(/HEAD is now at [0-9a-f]+ Merge ([0-9a-f]{40}) into ([0-9a-f]{40})/);
    const full = log.match(/\[command\]\/usr\/bin\/git log -1 --format=%H\s*\n.*?([0-9a-f]{40})/);
    if (!m || m[1] !== r.head_sha) { out(r, "the checkout's merge commit isn't in the log (no provable tree)"); continue; }
    base = m[2];
    tested = full?.[1] ?? null;
    if (!tested) { out(r, "the checkout's full merge sha isn't in the log (no provable tree)"); continue; }
    const f = git("fetch", "--quiet", "--no-tags", `https://github.com/${REPO}`, tested);
    if (f.status !== 0) { out(r, "the merge commit GitHub tested can't be fetched any more (no provable tree)", { tested }); continue; }
    const parents = git("rev-list", "--parents", "-n", "1", tested).stdout.trim().split(" ");
    if (parents[1] !== base || parents[2] !== r.head_sha) { out(r, "the merge commit's parents aren't the logged base and head", { tested }); continue; }
    tree = git("rev-parse", `${tested}^{tree}`).stdout.trim();
  }
  if (![tested, base, tree].every((x) => SHA.test(x))) { out(r, "a receipt sha couldn't be read"); continue; }
  include.push({ pr, head: r.head_sha, base, tree, gh_tested_commit: tested, gh_event: r.event, gh_run_id: r.id, gh_run_attempt: r.run_attempt, gh_conclusion: r.conclusion, gh_completed_at: r.updated_at, gh_jobs: jobs });
    listedPrs.add(include.at(-1)?.pr);
  }
}
rmSync(bare, { recursive: true, force: true });
// (one head per PR in the list: a PR's newest listed head; its older ones are excluded with that reason)
const byPr = new Set(), list = [];
for (const e of include) {
  if (byPr.has(e.pr)) { exclude.push({ run_id: e.gh_run_id, head: e.head, pr: e.pr, completed_at: e.gh_completed_at, reason: "an older head of a PR already listed (the controller runs a PR once per list)" }); continue; }
  if (list.length >= max) { exclude.push({ run_id: e.gh_run_id, head: e.head, pr: e.pr, completed_at: e.gh_completed_at, reason: `over max_runs (${max})` }); continue; }
  byPr.add(e.pr);
  list.push(e);
}
const header = { kind: "pretest-replay", lanes, max_runs: max, usd_cap: usdCap, image: args.image, ci_local: args["ci-local"], frozen_at: frozenAt.toISOString(), window_hours: hours, rule: "scripts/pretest-replay-list.mjs (see its header)" };
const text = [JSON.stringify(header), ...list.map((e) => JSON.stringify(e))].join("\n") + "\n";
writeFileSync(args.out, text);
writeFileSync(`${args.out}.exclusions.jsonl`, exclude.map((e) => JSON.stringify(e)).join("\n") + (exclude.length ? "\n" : ""));
const red = list.filter((e) => e.gh_conclusion === "failure").length;
console.log(`replay list: ${list.length} heads (${red} red on GitHub), ${exclude.length} excluded; sha256 ${createHash("sha256").update(text).digest("hex")}`);
