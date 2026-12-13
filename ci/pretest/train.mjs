// The merge train's runs (own CI, the train interface as approved): a train is a branch train/<id> whose head is a
// commit the train's lander built on master; the service measures it as it measures a PR, and the result is the
// `pretest` check run on that head.
//
// A request: the branch train/<id> (a stack's parts as train/<id>-p<k>; a request made again is a new id), its head
// commit carrying the trailers
//   Train-Base: <sha>      required, once: the master commit the train was built on
//   Train-Jobs: a,b        optional, once: only these jobs of the plan (a name not in the plan makes the run infra);
//                          absent, the whole plan, the long tier included (the line's partial says which)
// The result: the check run is in progress from the start, updated as each lane finishes, then completed (neutral)
// with the summary and the controller's whole line as raw JSON in output.text.
//
// A train is measured only while GitHub's rules for train/<id> restrict both its creation and its update (the ruleset
// lets only the lander's App push there): the request is believed only because of who could push it, as its commits
// aren't verified.  With no such rule active, nothing is run and it's logged.  The plan is Train-Base's own, and only
// when Train-Base is on master and the head descends from it: no train content ever chooses what runs (C3).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import * as C from "./controller.mjs";
import { conclusionOf } from "./github.mjs";

export const SAME_REPO = "sagemathinc/sagebrush";
export const API = `https://api.github.com/repos/${SAME_REPO}`;
export const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const SHA = /^[0-9a-f]{40}$/;
const JOB = /^[a-z0-9][a-z0-9-]*$/;

const git = (dir, args) =>
  spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "credential.helper=", ...args], {
    cwd: dir, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/bin/false", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, maxBuffer: 64 << 20,
  });

// ---- the public API, anonymously
async function getJson(url, f) {
  const r = await f(url, { headers: { accept: "application/vnd.github+json", "user-agent": "sagebrush-pretest" } });
  if (!r.ok) throw new Error(`GitHub API ${r.status}`);
  return r.json();
}
// The train/* branches: [{id, head}], ids of the form above only.  Read with git ls-remote, not the API: it's polled
// between passes, and the anonymous API allows 60 calls an hour
export function lsRemote(repo = C.REPO) {
  const r = git(process.cwd(), ["ls-remote", "--refs", repo, "refs/heads/train/*"]);
  if (r.status !== 0) throw new Error(`ls-remote failed: ${r.stderr.trim().split("\n").pop()}`);
  return r.stdout;
}
export async function listTrains(ls = lsRemote) {
  const out = [];
  for (const l of String(await ls()).split("\n")) {
    const m = /^([0-9a-f]{40})\trefs\/heads\/train\/(.+)$/.exec(l);
    if (m && ID.test(m[2])) out.push({ id: m[2], head: m[1] });
  }
  return out;
}
// Whether GitHub's active rules for train/<id> restrict both its creation and its update
export async function guarded(id, f = fetch) {
  if (!ID.test(id)) return false;
  const rules = await getJson(`${API}/rules/branches/${encodeURIComponent(`train/${id}`)}`, f);
  if (!Array.isArray(rules)) return false;
  const types = new Set(rules.map((r) => r?.type));
  return types.has("creation") && types.has("update");
}

// ---- the request, from the head commit's message: {base, jobs|null} or {why}. Its trailers are git's own reading
// (git interpret-trailers --parse), so a trailer git recognizes ("Train-Jobs : a", say) is never missed
export function gitTrailers(message) {
  // (--no-divider: a "---" line in the message is text, not the end of it; run from / with the separator given, so no
  //  repository's trailer.* settings apply)
  const r = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "trailer.separators=:", "interpret-trailers", "--parse", "--no-divider"], {
    cwd: "/", input: String(message), encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  });
  if (r.status !== 0) throw new Error("git interpret-trailers failed");
  return r.stdout.split("\n").filter(Boolean);
}
export function trailers(message, parse = gitTrailers) {
  const base = [], jobs = [];
  for (const l of parse(message)) {
    const m = /^(Train-Base|Train-Jobs): ?(.*?)[ \t]*$/i.exec(l);
    if (m) (m[1].toLowerCase() === "train-base" ? base : jobs).push(m[2]);
  }
  if (base.length !== 1) return { why: base.length ? "Train-Base given twice" : "no Train-Base trailer" };
  if (!SHA.test(base[0])) return { why: "Train-Base isn't a full sha" };
  if (jobs.length > 1) return { why: "Train-Jobs given twice" };
  if (!jobs.length) return { base: base[0], jobs: null };
  const names = jobs[0].split(",").map((s) => s.trim());
  if (!names.length || !names.every((n) => JOB.test(n))) return { why: "Train-Jobs isn't a list of job names" };
  return { base: base[0], jobs: [...new Set(names)] };
}

// master and the train's head into the bare repo, and the head's message
export function fetchTrain(bare, repo, id) {
  if (!ID.test(id)) throw new Error("not a train id");
  const r = git(bare, ["fetch", "--quiet", "--no-tags", "--force", repo, "refs/heads/master:refs/pretest/master", `refs/heads/train/${id}:refs/pretest/train/${id}`]);
  if (r.status !== 0) throw new Error(`fetch of train ${id} failed: ${r.stderr.trim()}`);
  const rev = (ref) => git(bare, ["rev-parse", "--verify", `${ref}^{commit}`]).stdout.trim();
  const head = rev(`refs/pretest/train/${id}`);
  const msg = git(bare, ["log", "-1", "--format=%B", head]);
  if (msg.status !== 0) throw new Error("the train's message couldn't be read");
  return { master: rev("refs/pretest/master"), head, message: msg.stdout };
}
const isAncestor = (bare, a, b) => git(bare, ["merge-base", "--is-ancestor", a, b]).status === 0;
const isCommit = (bare, sha) => git(bare, ["cat-file", "-t", sha]).stdout.trim() === "commit";

// The plan's jobs, Train-Jobs' only when it names them: -> plan, or {why} for a name the plan doesn't have
export function filterPlan(plan, jobs) {
  if (!jobs) return plan;
  const have = new Set(plan.jobs.filter((j) => !C.EXCLUDE.includes(j.name)).map((j) => j.name));
  const odd = jobs.find((n) => !have.has(n));
  if (odd) return { why: `Train-Jobs names a job not in the plan: ${odd}` };
  // (engine-wasm's own entry kept aside: a shard of the train that builds the engine counts its build's time)
  const wasm = plan.jobs.find((j) => j.name === "engine-wasm");
  return { ...plan, jobs: plan.jobs.filter((j) => jobs.includes(j.name)), ...(wasm ? { engineWasm: wasm } : {}) };
}

// One train, one line (appended to a.out, as the controller's are), its check run kept up to date when check is
// given: check(id|null, body) -> id|null (github.mjs's checkRun, bound to the App)
export const POST_RETRY_MS = [5_000, 30_000];
// A train's conclusion (F3b): a Train-Jobs train ran only the jobs it named, so it covers nothing it could land: never a
// success; only a line that says it ran the whole plan, partial: false, can be one
export const trainConclusion = (line, shadow) => conclusionOf(line?.partial === false ? line.outcome : "partial", shadow);
// (a train's check run completed with its line's conclusion and JSON, a few tries: -> whether GitHub took it)
async function complete(a, id, line, runId, { now, check, text, sleep }) {
  const body = { status: "completed", conclusion: trainConclusion(line, a.shadow === true), completed_at: new Date(now()).toISOString(), output: text(id, line, { shadow: a.shadow === true }) };
  for (let k = 0; k <= POST_RETRY_MS.length; k++) {
    if (k) await sleep(POST_RETRY_MS[k - 1]);
    if ((await check(runId, runId == null ? { head_sha: line.head, ...body } : body)) != null) return true;
  }
  return false;
}
export async function measureTrain(a, vm, { id, head: expect }, { log = console.log, now = Date.now, preflight = C.runPreflight, check = null, text = null, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if ((await preflight(log)) !== true) throw new Error("the §4 preflight didn't pass: no run starts (see its lines above)");
  // (the VMs' run id: lowercase, at most 31 characters, so the train's own id is hashed into it)
  const run = `t${createHash("sha256").update(id).digest("hex").slice(0, 10)}-${now().toString(36)}`;
  let line, got = {}, runId = null, measured = null;
  const infra = (why) => ({ v: 1, run, train: id, pr: null, master: got.base ?? null, head: got.head, tree: null, outcome: "infra", why });
  try {
    got = fetchTrain(a.bare, a.repo, id);
    if (got.head !== expect) {
      log(`train ${id}: its head moved since it was listed: not measured`);
      return null;
    }
    const t = trailers(got.message);
    if (t.why) line = infra(`request: ${t.why}`);
    else {
      got.base = t.base;
      // (the plan is master's own: Train-Base is on master, and the train is built on it)
      if (!isCommit(a.bare, t.base)) line = infra("request: Train-Base isn't a commit");
      else if (!isAncestor(a.bare, t.base, got.master)) line = infra("request: Train-Base isn't on master");
      else if (!isAncestor(a.bare, t.base, got.head)) line = infra("request: the train isn't built on Train-Base");
      else {
        const m = C.mergeTree(a.bare, t.base, got.head);
        // (can't conflict: the train descends from Train-Base. Kept so a merge that isn't the train's own tree never runs)
        if (m.conflict) line = infra("request: the train conflicts with Train-Base");
        else {
          const plan = filterPlan(C.masterPlan(a.masterCheckout, a.bare, t.base, true), t.jobs);
          if (plan.why) line = infra(`request: ${plan.why}`);
          else {
            const shards = C.planShards(plan, a.shards, { units: true, engineBuild: true });
            if (check) runId = await check(null, { head_sha: got.head, status: "in_progress", started_at: new Date(now()).toISOString(), output: text(id, null, { done: 0, of: shards.length }) });
            // (each lane's update after the one before: GitHub sees them in order)
            let chain = Promise.resolve();
            const progress = (done, of) => { if (check && runId != null) chain = chain.then(() => check(runId, { output: text(id, null, { done, of }) })); };
            // (a Train-Jobs run is partial, its jobs named: its green covers only them, never the whole plan)
            measured = await C.measurePr(vm, { pr: null, master: t.base, head: got.head, tree: m.tree, shards, repo: a.repo, long: true, run, progress, alarm: C.shardAlarm(log, `train ${id}`), started: a.runStarted, budgetNow: a.budgetNow, budgetStart: a.budgetStart }, now);
            line = { ...measured, train: id,
              partial: !!t.jobs, ...(t.jobs ? { requested: t.jobs } : {}) };
            await chain;
          }
        }
      }
    }
  } catch (e) {
    line = { ...infra(null), outcome: "error", detail: String(e?.message ?? e).slice(0, 300) };
    delete line.why;
    // (a head chosen whose fetch failed: written against the listed head, so the try counts; never posted)
    if (!got.head) Object.assign(line, { head: expect, chosen: true });
  }
  // (the check run completed before the line is written, a few tries; one GitHub never took is written posted: false,
  //  with its check run's id, which doesn't make the train done: a later pass completes that check run from the line
  //  (postTrain), measuring nothing again (#4469))
  if (check && !line.chosen && !(await complete(a, id, line, runId, { now, check, text, sleep }))) {
    line.posted = false;
    if (runId != null) line.check_run = runId;
  }
  // (with the workers' details and diagnostics, which only runs.jsonl keeps: never in the line a check posts)
  const rec = measured ? C.recorded(measured) : {};
  appendFileSync(a.out, JSON.stringify({ ...line, ...(rec.worker_details ? { worker_details: rec.worker_details } : {}), ...(rec.worker_diag ? { worker_diag: rec.worker_diag } : {}) }) + "\n");
  log(`train ${id}: ${line.outcome}${line.wall_seconds != null ? `, ${Math.round(line.wall_seconds / 60)} min, ${line.vm_minutes} VM-min` : ""}`);
  if (line.outcome === "rights") throw new Error(`GCP refused a right the controller should have (train ${id}): stopped`);
  return line;
}

// A measured train whose completed check run GitHub never took (its line posted: false): the check run completed again
// from the recorded line (the in-progress one when the line names it, else a new one on its head), nothing measured
// again (#4469). A new line, the recorded one's marked repost: true (no second run, its VM-minutes spent once), is
// appended: without posted: false once GitHub took it (the train is done), with it when not (the try counts, as a
// measurement's would)
export async function postTrain(a, recorded, { log = console.log, now = Date.now, check = null, text = null, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!check || recorded?.posted !== false || !ID.test(String(recorded?.train ?? "")) || !SHA.test(String(recorded?.head ?? ""))) return null;
  // (the line the check posts never carries the workers' details, nor the record's own fields)
  const { posted, check_run: runId = null, repost, worker_details, worker_diag, ...line } = recorded;
  const ok = await complete(a, line.train, line, Number.isSafeInteger(runId) ? runId : null, { now, check, text, sleep });
  const rec = { ...line, repost: true, ...(ok ? {} : { posted: false, ...(Number.isSafeInteger(runId) ? { check_run: runId } : {}) }) };
  appendFileSync(a.out, JSON.stringify(rec) + "\n");
  log(`train ${line.train}: ${line.outcome}, its check run ${ok ? "completed from the recorded line" : "still not taken by GitHub"}`);
  return rec;
}
