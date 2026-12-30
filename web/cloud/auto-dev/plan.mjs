// One cycle's decision (plan-auto-dev-deploy r2 §1.4, r3; since the hosted service moved into sagebrush, one
// repository and no core.lock to bump), made with no secret: whether to deploy to DEV the newest commit C on master's
// first-parent line whose own run of ci (master's push, or the merge queue's at that commit) is green (the candidate,
// below; C is master's head M when M's is).  Reads only: the GitHub API (this repository) and git (a full clone of it).  Every list is read to its end or the cycle waits.
//   planCycle({ gh, git, repo, checkoutHead, nOf, inputs }) -> decision: { repo, head, main, lock, enabled, candidate, deploy }
//     (head: M; main: C, the commit checked, built, deployed and recorded; lock: C again, the commit the build checks
//      out; candidate: how C was found; nOf(commit): its release n, release-id.mjs derive)
//   node web/cloud/auto-dev/plan.mjs <clone> > decision.json
//     (env GITHUB_TOKEN, REPO; CHECKOUT_HEAD: the commit these scripts are, which must be master's head)
import { fileURLToPath } from "node:url";
import { makeGitHub } from "./github.mjs";
import { gitOps, SHA, SYNC_PATHS } from "./git.mjs";
import { enabledAt } from "./flag.mjs";
import { pinsStateAt } from "./pins.mjs";
import { decideDeploy, baselineOf, adoptionOf, WORKFLOW_CREATOR } from "../deploy/gates.mjs";
import { readRecords } from "../deploy/records.mjs";
import { derive } from "../deploy/release-id.mjs";
import { reportedVersion } from "../deploy/dev-state.mjs";

// (`ci`, run at a commit by master's push or the merge queue, and the jobs the hosted service needs in it)
export const CI_WORKFLOW = "ci";
export const REQUIRED_JOBS = ["web-sync (hosted-sync)", "web-sync (hosted-site)", "web-sync (hosted-ui)", "web-sync (hosted-tiered)", "web-sync (hosted-long)", "web-sync (hosted-portable)", "web-sync (lti)", "web-sync (lti-b)", "web-sync (my-files)"];

// every `ci` run at a commit, read from the API: master's push runs and the merge queue's runs at that same commit
// (a merge group's commit is the one the queue then puts on master, so its run tested exactly that tree; at the queue's
// rate it is often the only run there is: master's push run of the same commit is pending, replaced by a newer push, and
// a superseded group's run is cancelled).  A run repeated once counts by that second attempt, whose list of jobs has the
// first one's green jobs too: a test that fails now and then, green when repeated, doesn't keep a commit from DEV.
// One repeated more often is red, for green at the third try says little.  A red run, or a required job red in a green
// one, is red; a cancelled run (a superseded group, a replaced push) is no answer, and so is a merge group's run
// that isn't green (a red job outside the deploy's still lands the commit) or that left out or skipped a required job
// (its change didn't affect it); one run green with every required job: { green }; else { wait }.  Nothing here comes from an event payload a pull request could set: a merge group's branch and repository
// are GitHub's own (gh-readonly-queue/master/..., this repository), and a fork can't add to the queue.
export const QUEUE_PREFIX = "gh-readonly-queue/master/";
export const CI_PATH = ".github/workflows/ci.yml";
const counted = (repo, main) => (r) => r.name === CI_WORKFLOW && r.head_sha === main && ((r.event === "push" && r.head_branch === "master") || (r.event === "merge_group" && r.path === CI_PATH && String(r.head_branch ?? "").startsWith(QUEUE_PREFIX) && r.head_repository?.full_name === repo));
// GitHub answers the jobs of a re-run ci run's attempt (attempt > 1) with a 502 at 100 a page for some runs; 30 a page
// answers, as scripts/flake-quarantine.mjs reads them. A first attempt is unaffected, so it keeps the default 100.
const jobsPageOpt = (attempt) => (attempt > 1 ? { pageSize: 30 } : {});
export async function ciGreen(gh, repo, runs, main) {
  const mine = runs.filter(counted(repo, main));
  if (!mine.length) return { wait: true, reason: `no push or merge-queue run of ${CI_WORKFLOW} at ${main.slice(0, 8)} yet` };
  let green = false, wait = null;
  for (const r of mine) {
    const what = `${CI_WORKFLOW} run ${r.id}${r.event === "merge_group" ? " (merge queue)" : ""}`;
    if (r.run_attempt !== 1 && r.run_attempt !== 2) return { red: true, reason: `${what} was re-run more than once (attempt ${r.run_attempt})` };
    if (r.status !== "completed") { wait ??= `${what} is ${r.status}`; continue; }
    if (r.conclusion === "cancelled") { wait ??= `${what} was cancelled (${r.event === "merge_group" ? "a superseded merge group" : "replaced by a newer push"})`; continue; }
    // (a merge group's run is evidence only when green: one red on a job outside the deploy's, a Windows smoke, still
    // lands the commit, and master's push run then decides)
    if (r.event === "merge_group" && r.conclusion !== "success") { wait ??= `${what} concluded ${r.conclusion}: only a green merge-queue run counts`; continue; }
    if (r.conclusion !== "success") return { red: true, reason: `${what} concluded ${r.conclusion}` };
    const { items: jobs, complete } = await gh.list(`/repos/${repo}/actions/runs/${r.id}/attempts/${r.run_attempt}/jobs`, "jobs", jobsPageOpt(r.run_attempt));
    if (!complete) return { wait: true, reason: `run ${r.id}'s jobs weren't all read` };
    let all = true;
    for (const j of REQUIRED_JOBS) {
      const js = jobs.filter((x) => x.name === j);
      // (a merge group's run leaves out, or skips, the jobs its change doesn't affect: no answer for that job)
      if (r.event === "merge_group" && (js.length === 0 || (js.length === 1 && js[0].conclusion === "skipped"))) { all = false; wait ??= `${what} didn't run job ${j}`; continue; }
      if (js.length !== 1 || js[0].conclusion !== "success") return { red: true, reason: `run ${r.id}: job ${j} ${js.length === 1 ? js[0].conclusion : `x${js.length}`}` };
    }
    if (all) green = true;
  }
  return green ? { green: true } : { wait: true, reason: wait };
}

// A person's dispatch inputs, from the environment the workflow gives the plan step (never inside a run: script):
// ACK, migrations_applied (JSON [{name, sha256}]); ACK_DRIFT, ack_drift (JSON [path]); ACK_SYNC, ack_sync (JSON [path]);
// RESUME, "true" to clear a halt; ADOPT_RUN, adopt_run (a run id: gates.mjs adoptionOf); ACK_VERSION, ack_version (the
// live site Worker version a person vouches for, as given, never trimmed: gates.mjs, dev-state.mjs prior); EVENT, the run's event; MODE,
// the dispatch's mode (empty for a schedule event).
export function inputsFrom(env) {
  const json = (v) => { if (!(v ?? "").trim()) return null; try { return JSON.parse(v); } catch { return "unparseable"; } };
  return { event: env.EVENT ?? "schedule", ack: json(env.ACK), ackDrift: json(env.ACK_DRIFT), ackSync: json(env.ACK_SYNC), resume: env.RESUME === "true", mode: (env.MODE ?? "").trim() || null, adoptRun: (env.ADOPT_RUN ?? "").trim() || null, ackVersion: env.ACK_VERSION || null };
}

// Whether master's history still holds the baseline: on M's first-parent line, and (unless it is the seed, whose n is
// the frozen registry's) still deriving its recorded n.  { ok } | { ok: false, reason }
export function historyOf(git, base, main, nOf) {
  if (!base) return { ok: true };
  if (!git.has(base.cloud)) return { ok: false, reason: `the baseline ${base.cloud.slice(0, 8)} isn't in the clone` };
  if (!git.isFirstParentAncestor(base.cloud, main)) return { ok: false, reason: `the baseline ${base.cloud.slice(0, 8)} isn't on ${main.slice(0, 8)}'s first-parent line` };
  if (base.seed) return { ok: true };
  let n;
  try { n = nOf(base.cloud); } catch (e) { return { ok: false, reason: `the baseline's n: ${e.message}` }; }
  if (n !== base.n) return { ok: false, reason: `the baseline ${base.cloud.slice(0, 8)} recorded n ${base.n}, and derives ${n} now` };
  return { ok: true };
}

// The version an adopted run deployed, from its own deploy job's log, always (a failure record's deployed_version, when
// present, must be the same: the bot that writes records is shared by every workflow of this repository, so a record
// alone never proves which run deployed what): the run is this repository's cloud-dev.yml on master, by its id: its
// event a dispatch or the schedule, and its commit on master's first-parent line (head, master's head, as historyOf
// checks the baseline), since head_branch is only a ref name (a tag named master, with a changed cloud-dev.yml, reports
// it too, and could print any log line and write the bot's records); its attempt has exactly one job named deploy; that job's log has exactly one `after:` line of dev-state.mjs (ours and
// live one version, deployed true), and cf deploy's one Current Version ID is the same version.  Job logs are written
// only by the job itself and read here through the API with the plan's actions: read; nothing a person supplies.
// For an adopted run whose failure record is outcome "unknown" (gates.mjs ADOPTABLE_WITH_VERSION: recover found the
// prior version still live, but this run's version existed), { unknown: true }: its one `after:` line may say
// "deployed unknown" (its version wasn't live yet when after ran; run 48350159035, Dec 9), naming ours as a version id;
// cf deploy's one Current Version ID must still be ours, the record's deployed_version must equal it (adoptionFor), and
// dev-state.mjs prior still requires it live.  Liveness is checked at adoption, not taken from the log.
//   -> { version, headSha: the run's commit }, or throws
export const WORKFLOW = ".github/workflows/cloud-dev.yml";
const UUID_RE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
export function versionFromLog(log, { unknown = false } = {}) {
  // (each line of a job log starts with its timestamp)
  const lines = String(log ?? "").split(/\r?\n/).map((l) => l.replace(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z /, ""));
  if (unknown) {
    // (exactly one `after:` line of any form, and it names ours as a version id, deployed true (ours live) or unknown)
    const all = lines.filter((l) => l.startsWith("after: "));
    if (all.length !== 1) throw new Error(`the deploy job's log has ${all.length} "after:" lines, not one`);
    const m = new RegExp(`^after: ours (${UUID_RE}), live (${UUID_RE}|unreadable), deployed (true|unknown)(?: \\(.*\\))?$`).exec(all[0]);
    if (!m) throw new Error("the deploy job's after line doesn't name this run's version");
    if (m[3] === "true" && m[1] !== m[2]) throw new Error("the deploy job's after line names two versions");
    const cfv = reportedVersion(lines.join("\n"));
    if (cfv !== m[1]) throw new Error(`the deploy job's cf deploy reported ${cfv ?? "no single version"}, not ${m[1]}`);
    return m[1];
  }
  const afters = lines.map((l) => new RegExp(`^after: ours (${UUID_RE}), live (${UUID_RE}), deployed true$`).exec(l)).filter(Boolean);
  if (afters.length !== 1) throw new Error(`the deploy job's log has ${afters.length} "after: ... deployed true" lines, not one`);
  const [, ours, live] = afters[0];
  if (ours !== live) throw new Error("the deploy job's after line names two versions");
  const cf = reportedVersion(lines.join("\n"));
  if (cf !== ours) throw new Error(`the deploy job's cf deploy reported ${cf ?? "no single version"}, not ${ours}`);
  return ours;
}
export const RUN_EVENTS = ["workflow_dispatch", "schedule"];
export async function runVersion(gh, git, repo, run, attempt, head, opts = {}) {
  const r = await gh.get(`/repos/${repo}/actions/runs/${run}`);
  if (String(r?.id) !== String(run) || r?.path !== WORKFLOW || r?.repository?.full_name !== repo || r?.head_repository?.full_name !== repo || r?.head_branch !== "master") throw new Error(`run ${run} isn't this repository's ${WORKFLOW} on master`);
  if (!RUN_EVENTS.includes(r?.event)) throw new Error(`run ${run} isn't this repository's ${WORKFLOW} on master: its event is ${JSON.stringify(r?.event ?? null)}, not ${RUN_EVENTS.join(" or ")}`);
  if (!SHA.test(r?.head_sha ?? "") || !SHA.test(head ?? "") || !git.has(r.head_sha) || !git.isFirstParentAncestor(r.head_sha, head)) throw new Error(`run ${run} isn't this repository's ${WORKFLOW} on master: its commit ${String(r?.head_sha ?? null).slice(0, 8)} isn't on master's first-parent line`);
  const { items, complete } = await gh.list(`/repos/${repo}/actions/runs/${run}/attempts/${attempt}/jobs`, "jobs", jobsPageOpt(attempt));
  const jobs = items.filter((j) => j.name === "deploy");
  if (!complete || jobs.length !== 1 || !Number.isSafeInteger(jobs[0].id)) throw new Error(`run ${run} attempt ${attempt} hasn't exactly one deploy job`);
  const log = await gh.get(`/repos/${repo}/actions/jobs/${jobs[0].id}/logs`);
  if (typeof log !== "string") throw new Error(`run ${run}'s deploy job log isn't text`);
  return { version: versionFromLog(log, opts), headSha: r.head_sha };
}

// The adoption for the input adopt_run (gates.mjs adoptionOf, then the run's n, derived from its cloud commit; the
// version it deployed, from its deploy job's log (runVersion, the run's commit on master's head's first-parent line),
// equal to its failure record's deployed_version when that is present; and DEV's D1 inventory, adopted): the facts
// dev-state.mjs prior identifies the live version by, and the D1 gate's inventory, or { reason }.
// (the recorded commit, pinned to exactly the one DEV serves before anything is read from it: adoptionOf has its
// attempt and failure records name the same cloud and core; core is cloud (a decision's core is its main); cloud is in
// the clone and on master's head's first-parent line, where n is one per commit, so the served n, derive(cloud), names
// that one commit; and it is the run's own commit or a first-parent ancestor of it, since a run deploys a candidate at
// or before its head)
// (the D1 inventory: the adopted run passed the D1 gate against this same baseline (nothing between is a success) with
// the migration files at its commit (its decision.deploy.migrations, git.migrations of its cloud), so those are exactly
// the baseline's plus the files it acknowledged as applied: no record carries that acknowledgment, the commit does)
const mkey = (m) => `${m.name} ${m.sha256}`;
export async function adoptionFor(gh, git, repo, records, run, nOf, head) {
  const a = adoptionOf(records, run);
  if (a.reason) return a;
  const refuse = (why) => ({ reason: `adopt_run ${JSON.stringify(run)}: ${why}` });
  let n, version, headSha, migrations;
  if (a.core !== a.cloud) return refuse(`its records' core ${a.core.slice(0, 8)} isn't their cloud ${a.cloud.slice(0, 8)}: a decision's core is the commit it deploys`);
  if (!git.has(a.cloud)) return refuse(`its commit ${a.cloud.slice(0, 8)} isn't in the clone`);
  if (!SHA.test(head ?? "") || !git.isFirstParentAncestor(a.cloud, head)) return refuse(`its commit ${a.cloud.slice(0, 8)} isn't on master's first-parent line: its n doesn't name one commit`);
  try { n = nOf(a.cloud); } catch (e) { return refuse(`no release n for ${a.cloud.slice(0, 8)}: ${e.message}`); }
  if (!Number.isSafeInteger(n) || n < 1) return refuse(`no release n for ${a.cloud.slice(0, 8)}: ${JSON.stringify(n)}`);
  // (an unknown outcome is adoptable only with its record's version (adoptionOf), which must equal the log's below)
  const unknown = a.outcome === "unknown";
  if (unknown && !a.deployed_version) return refuse("its unknown outcome names no deployed_version");
  try { ({ version, headSha } = await runVersion(gh, git, repo, run, a.run_attempt, head, { unknown })); } catch (e) { return refuse(`the version it deployed can't be identified: ${e.message}`); }
  if (a.deployed_version && a.deployed_version !== version) return refuse(`its failure record's deployed_version ${a.deployed_version} isn't ${version}, the version its deploy job's log names`);
  if (!git.isFirstParentAncestor(a.cloud, headSha)) return refuse(`its commit ${a.cloud.slice(0, 8)} isn't the run's own ${headSha.slice(0, 8)} or a first-parent ancestor of it: a run deploys a candidate at or before its head`);
  const base = baselineOf(records);
  try { migrations = git.migrations(a.cloud); } catch (e) { return refuse(`its D1 inventory: ${e.message}`); }
  const at = new Set(migrations.map(mkey)), missing = base.migrations_applied.map(mkey).filter((k) => !at.has(k));
  if (missing.length) return refuse(`the migration files at its commit lack the baseline's ${missing.join(", ")}: its deploy can't have passed the D1 gate`);
  const { deployed_version, ...facts } = a;
  return { ...facts, n, version, version_from: deployed_version ? "record and log" : "log", migrations_applied: migrations };
}

// (how far back the candidate is looked for: master's push runs are one running and one pending, a newer push replacing
// the pending one, so at the merge queue's rate M's own run is seldom finished when a cycle looks)
export const CANDIDATE_DEPTH = 40;

// One commit's readiness: its runs of ci green (ciGreen), and its wasm pins its own source's build.
async function readyAt(gh, git, repo, c) {
  // A GitHub read for this one commit that fails (a 502, a network error) makes the commit wait, not the whole plan
  // fail: an older green commit is then taken, as when the commit simply isn't ready. planCycle's own reads (the
  // branch head) are outside this and still throw.
  let runs;
  try { runs = await gh.list(`/repos/${repo}/actions/runs?head_sha=${c}`, "workflow_runs"); }
  catch (e) { return { wait: true, reason: `the runs at ${c.slice(0, 8)} couldn't be read: ${e.message}` }; }
  let ci;
  try { ci = runs.complete ? await ciGreen(gh, repo, runs.items, c) : { wait: true, reason: "master's runs weren't all read" }; }
  catch (e) { return { wait: true, reason: `the runs at ${c.slice(0, 8)} couldn't be read: ${e.message}` }; }
  if (!ci.green) return ci;
  // (an engine whose wasm pins aren't its own source's build is never built: core-wasm.mjs --release refuses it)
  const pins = pinsStateAt(git, c);
  return pins.state === "current" ? ci : { wait: true, reason: `the wasm pins at ${c.slice(0, 8)} are ${pins.state}${pins.reason ? ` (${pins.reason})` : ""}` };
}

// (the tooling a deploy runs from the deployed commit's own checkout: the build checks out decision.main.  A commit
// older than M whose tooling differs from M's isn't a candidate, so a fix to it at M protects the next deploy at once
// rather than once a commit after it is green; SEC review A's N1.  With the post-deploy sync probes cloud-dev.yml runs
// from that checkout, and the one module they import; and the npm packages the deploy installs there, the cf CLI that
// runs with the deploy's credentials among them.  Of .github/workflows, cloud-dev.yml only: no other workflow takes
// part in a deploy, and ci.yml changes with most merges, which passed every older commit over and left DEV waiting
// for a head that was green with current pins at once, which the merge queue's rate almost never allows)
export const TOOLING_PATHS = [
  "web/cloud/deploy",
  "web/cloud/auto-dev",
  ".github/workflows/cloud-dev.yml",
  "web/cloud/sync/dev-dbsize-probe.mjs",
  "web/cloud/sync/dev-purge-canary.mjs",
  "web/cloud/sync/dev-delete-probe.mjs",
  "web/cloud/sync/dev-volume-check.mjs",
  "web/cloud/sync/dev-trial-session.mjs",
  "web/cloud/sync/dev-delete-trial.mjs",
  "web/cloud/sync/delete-trial.mjs",
  "web/cloud/sync/trial-browser.mjs",
  "web/cloud/sync/size-fixture.mts",
  // (what smoke.mjs imports isn't listed, on purpose: the dev-probe job always checks out master, no deploy runs it)
  "web/cloud/hostrelay/dev-session.mjs",
  "web/cloud/hostrelay/smoke.mjs",
  "web/cloud/site/package.json",
  "web/cloud/site/package-lock.json",
];

// The candidate C: the newest commit on M's first-parent line, M itself first, that readyAt finds ready and whose
// tooling is M's; looked for back to, not including, the baseline's commit (nothing older is new to DEV), at most
// CANDIDATE_DEPTH commits.  None ready: M itself with M's own answer, so the cycle says why M waits.
//   -> { target, ci, skipped: [{ commit, reason }] }
export async function candidateOf(gh, git, repo, head, base) {
  const skipped = [];
  for (const c of git.firstParents(head, CANDIDATE_DEPTH)) {
    if (base && c === base.cloud) break;
    // (git only, before any API call: an older commit with other tooling is never one, whatever its run)
    const tooling = c === head ? [] : git.diffNames(c, head, TOOLING_PATHS);
    if (tooling.length) { skipped.push({ commit: c, reason: `its deploy tooling differs from master's (${tooling.slice(0, 3).join(", ")}${tooling.length > 3 ? ", ..." : ""})` }); continue; }
    const ci = await readyAt(gh, git, repo, c);
    if (ci.green) return { target: c, ci, skipped };
    skipped.push({ commit: c, reason: ci.reason });
  }
  return { target: head, ci: skipped[0]?.commit === head ? { wait: true, reason: skipped[0].reason } : await readyAt(gh, git, repo, head), skipped };
}

export async function planCycle({ gh, git, repo, checkoutHead, nOf, inputs = { event: "schedule", ack: null, ackDrift: null, ackSync: null, resume: false } }) {
  const head = (await gh.get(`/repos/${repo}/branches/master`)).commit.sha;
  // (the scripts deciding are master's own; if master moved after the checkout, the next cycle decides)
  if (checkoutHead !== undefined && checkoutHead !== head) throw new Error(`the checkout is ${String(checkoutHead).slice(0, 8)}, master is ${head.slice(0, 8)}: master moved during this cycle, the next one decides`);
  if (!git.has(head)) throw new Error(`master ${head.slice(0, 8)} isn't in the clone: fetch first`);
  // (the switch, at M: off unless web/cloud/deploy/auto-dev.config.json says exactly {"enabled": true}, flag.mjs)
  const enabled = enabledAt(git.show, head);
  const out = { repo, head, main: head, lock: head, enabled };

  const { records, complete } = await readRecords(gh, repo);
  const base = baselineOf(records);
  // (#5701: records only accumulate, so a list cut short at readRecords' pages is the normal case once there are more
  //  than 200.  Every decision here reads the records from the newest back to the baseline (haltOf stops at the newest
  //  success; adoption and decideDeploy read the baseline and what is newer), and baselineOf takes the newest record
  //  that qualifies, so a newest-first prefix holding a baseline the workflow wrote decides exactly as the whole list
  //  would.  Not a seed: the seed qualifies only as the oldest record of all, which a cut-short list can't show.  With
  //  no such baseline in what was read, it waits, as before.)
  if (!complete && !(base && base.creator === WORKFLOW_CREATOR && base.seed !== true)) { out.deploy = { action: "skip", reason: "the dev-site records weren't all read, and no baseline the workflow wrote is among the newest read" }; return out; }
  // (adopt_run: the adopted run's live deploy, for the prior-state check only; every gate stays the real baseline's)
  const adoption = inputs.adoptRun ? await adoptionFor(gh, git, repo, records, inputs.adoptRun, nOf, head) : null;
  // (from here, `main` is C: the commit checked, built, deployed and recorded)
  const found = await candidateOf(gh, git, repo, head, base);
  const main = found.target, ci = found.ci;
  Object.assign(out, { main, lock: main, candidate: { behind: main === head ? 0 : found.skipped.length, skipped: found.skipped.slice(0, 5) } });
  let n = null;
  try { n = nOf(main); } catch (e) { out.nRefused = e.message; }
  const facts = base ? {
    migrations: git.migrations(main),
    drift: git.has(base.cloud) ? git.diffNames(base.cloud, main, []) : ["(the baseline's commit is missing from the clone)"],
    syncChanged: git.has(base.core) ? git.diffNames(base.core, main, SYNC_PATHS) : ["(the baseline's core commit is missing from the clone)"],
  } : {};
  // (whether M's site Worker answers /api/version: the post-deploy check needs the stamp only once it does)
  let versionRoute = false;
  try { versionRoute = /\bhandleVersion\(request, BUILD_ID\)/.test(git.show(main, "web/cloud/site/src/index.ts")); } catch {}
  const history = historyOf(git, base, main, nOf);
  out.deploy = { ...decideDeploy({ main, n, history, ci: { green: !!ci.green, reason: ci.reason }, records, ...facts, enabled, event: inputs.event, ack: inputs.ack, ackDrift: inputs.ackDrift ?? null, ackSync: inputs.ackSync ?? null, resume: inputs.resume, mode: inputs.mode ?? null, adoption, ackVersion: inputs.ackVersion ?? null }), main, core: main, n, migrations: facts.migrations ?? null, versionRoute, baseline: base ? { cloud: base.cloud, core: base.core, seed: !!base.seed, n: Number.isSafeInteger(base.n) ? base.n : null, worker_version: typeof base.worker_version === "string" ? base.worker_version : null, stamp: base.stamp === true } : null, ...(adoption ? { adoption: adoption.reason ? null : adoption } : {}), ...(inputs.ackVersion ? { ack_version: inputs.ackVersion } : {}) };
  // (master read again after every other read: if it moved meanwhile (a newer commit, the switch turned off), this
  //  decision may be stale and the next cycle decides; Codex #5685 r1 item 2)
  const after = (await gh.get(`/repos/${repo}/branches/master`)).commit.sha;
  if (after !== head) throw new Error(`master was ${head.slice(0, 8)} and is ${after.slice(0, 8)}: master moved during this cycle, the next one decides`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir] = process.argv.slice(2);
  try {
    if (!dir || !process.env.REPO) throw new Error("usage: REPO=o/r CHECKOUT_HEAD=<sha> node web/cloud/auto-dev/plan.mjs <clone>");
    // (required, so the checkout guard can't be skipped by a missing variable)
    if (!SHA.test(process.env.CHECKOUT_HEAD ?? "")) throw new Error("CHECKOUT_HEAD must be the checkout's commit (40 hex digits): the plan decides only for the commit its scripts are");
    const gh = makeGitHub({ token: process.env.GITHUB_TOKEN });
    const d = await planCycle({ gh, git: gitOps(dir), repo: process.env.REPO, checkoutHead: process.env.CHECKOUT_HEAD, nOf: (m) => derive(dir, m), inputs: inputsFrom(process.env) });
    process.stdout.write(JSON.stringify(d, null, 1) + "\n");
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
