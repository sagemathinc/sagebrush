// The bump's part of a cycle's decision (plan-auto-dev-deploy r2 §1.1-§1.3): the selection of a green core commit,
// what to do with the open bump PR, and whether to open one.  It is all bump.mjs re-plans with the App's token, so
// it is a module of its own that can't read the deploy records: nothing in its import closure comes from
// web/cloud/deploy/ or plan.mjs, or names that API (the coordinator, after a reviewer's AD-RB-2: the guard is the module
// boundary, not a flag; check-auto-dev-workflow.mjs's checkBumpModules checks it).  plan.mjs's planCycle is this plus the deploy part, for the no-secret plan job.
//   planBumpCycle({ gh, core, cloud, repo, app, checkoutHead }) -> { repo, main, lock, master, selection, pr, bump }
//   gitOps(dir): read-only git on a clone (core / cloud below)
// core / cloud: { isAncestor(a, b), lastChange(a, b, paths), show(rev, path), diffNames(a, b, paths), facts(a, b),
// migrations(rev), has(rev) }.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { selectTarget, appPushPaths, SHA } from "./select.mjs";
import { pinsStateAt } from "./pins.mjs";
import { decide } from "./merge-predicate.mjs";
import { makeBody, factsFromGit } from "./body.mjs";
import { PROTECTED } from "./protected.mjs";
import { RELEASES, appendRelease } from "./releases.mjs";
import { enabledAt } from "./flag.mjs";

// (where core keeps the share database's migrations, MIT then MS-RSL: gitOps(core).migrations reads both)
export const MIGRATION_DIRS = ["web/share/migrations", "web/cloud/share/migrations"];
export const CORE = "sagemathinc/sagebrush";

export async function planBumpCycle({ gh, core, cloud, repo, app, checkoutHead }) {
  const out = { repo };
  const main = (await gh.get(`/repos/${repo}/branches/main`)).commit.sha;
  // (a review's G-R3-3: the scripts deciding are main's own; if main moved after the checkout, the next cycle decides)
  if (checkoutHead !== undefined && checkoutHead !== main) throw new Error(`the checkout is ${String(checkoutHead).slice(0, 8)}, main is ${main.slice(0, 8)}: main moved during this cycle, the next one decides`);
  if (!cloud.has(main)) throw new Error(`main ${main.slice(0, 8)} isn't in the cloud clone: fetch first`);
  const lock = cloud.show(main, "core.lock").trim();
  const master = (await gh.get(`/repos/${CORE}/branches/master`)).commit.sha;
  // (the switch, at main: off unless scripts/auto-dev.config.json says exactly {"enabled": true}, flag.mjs)
  const enabled = enabledAt(cloud.show, main);
  Object.assign(out, { main, lock, master, enabled });

  // ---- A: the selection (§1.1)
  let selection;
  if (!core.has(master)) selection = { wait: `master ${master.slice(0, 8)} isn't in the core clone yet` };
  else {
    const atH = await gh.list(`/repos/${CORE}/actions/runs?head_sha=${master}`, "workflow_runs");
    let lastAppChange = null, appRuns = { items: [], complete: true };
    if (SHA.test(lock) && core.has(lock) && core.isAncestor(lock, master)) {
      lastAppChange = core.lastChange(lock, master, appPushPaths(core.show(master, ".github/workflows/app.yml")));
      if (lastAppChange) {
        const L = lastAppChange;
        appRuns = await gh.list(`/repos/${CORE}/actions/workflows/app.yml/runs?branch=master&event=push`, "workflow_runs", { stop: (r) => !(core.has(r.head_sha) && core.isAncestor(L, r.head_sha)) });
      }
    }
    if (!atH.complete) selection = { wait: `master's runs at ${master.slice(0, 8)} weren't all read` };
    else if (!appRuns.complete) selection = { wait: "app's push runs weren't read back to the last app-path change" };
    else selection = selectTarget({ lock, head: master, runs: [...atH.items, ...appRuns.items], lastAppChange, pins: pinsStateAt(core, master), isAncestor: (a, b) => core.has(a) && core.has(b) && core.isAncestor(a, b) });
  }
  out.selection = selection;

  // ---- C: the open bump PR (§1.2, §1.3)
  const open = (await gh.list(`/repos/${repo}/pulls?state=open`, null)).items.filter((p) => /^auto\/core-/.test(p.head?.ref ?? ""));
  out.pr = null;
  if (open.length > 1) out.pr = { action: "wait", numbers: open.map((p) => p.number), reasons: [`${open.length} open bump PRs: a person decides`] };
  else if (open.length === 1) {
    const pr = await gh.get(`/repos/${repo}/pulls/${open[0].number}`);
    const head = pr.head.sha;
    const files = (await gh.list(`/repos/${repo}/pulls/${pr.number}/files`, null)).items;
    const c = await gh.get(`/repos/${repo}/contents/core.lock?ref=${head}`);
    const lockAtHead = Buffer.from(c.content ?? "", c.encoding === "base64" ? "base64" : "utf8").toString("utf8");
    const headParents = (await gh.get(`/repos/${repo}/git/commits/${head}`)).parents.map((p) => p.sha);
    const runs = await gh.list(`/repos/${repo}/actions/runs?head_sha=${head}`, "workflow_runs");
    const jobsAttempt1 = {};
    let jobsComplete = true;
    for (const r of runs.items.filter((r) => r.name === "ci" && r.run_attempt === 1 && r.status === "completed")) {
      const j = await gh.list(`/repos/${repo}/actions/runs/${r.id}/attempts/1/jobs`, "jobs");
      jobsAttempt1[r.id] = j.items;
      jobsComplete &&= j.complete;
    }
    const r = await gh.get(`/repos/${repo}/contents/${RELEASES}?ref=${head}`);
    const releasesHead = Buffer.from(r.content ?? "", r.encoding === "base64" ? "base64" : "utf8").toString("utf8");
    const prLock = lockAtHead.trim();
    // (the protected paths from main's core.lock to the PR's, by git, never from the PR's body; a core commit the clone
    // hasn't got yet waits)
    const known = SHA.test(prLock) && core.has(prLock) && SHA.test(lock) && core.has(lock);
    const protectedPaths = known ? core.diffNames(lock, prLock, PROTECTED) : null;
    let d = decide({ pr, files, lockAtHead, headParents, runs: runs.items, jobsAttempt1, mainHead: main, app, releasesBase: cloud.show(main, RELEASES), releasesHead, protectedPaths, enabled });
    if (d.action === "block" && !known) d = { action: "wait", reasons: [`core ${prLock.slice(0, 8)} isn't in the core clone yet`] };
    if (d.action === "merge" && (!runs.complete || !jobsComplete)) d = { action: "wait", reasons: ["its runs or jobs weren't all read"] };
    // (it names the selected commit, and descends from main's core.lock; a newer green commit replaces it)
    if (d.action === "merge" && !core.isAncestor(lock, prLock)) d = { action: "block", reasons: [`core ${prLock.slice(0, 8)} doesn't descend from main's core.lock ${lock.slice(0, 8)}`] };
    // (a merge needs a valid selection naming exactly the PR's core, SEC's H4.  A selection still pending (master's CI
    // running or not yet started, runs not all read) waits: no label, no bump, decided again when CI settles.  A
    // settled one that can't select (a red or re-run master, none) blocks for a person.  the coordinator's ruling, SEC
    // agreeing, Nov 23 2026, after #212 was blocked for a pending run)
    if (d.action === "merge" && !SHA.test(selection.target ?? "")) {
      d = selection.wait !== undefined
        ? { action: "wait", reasons: [`no valid selection yet: ${selection.wait}`] }
        : { action: "block", reasons: [`no valid selection to merge against (${selection.none ?? "none"})`] };
    }
    else if (d.action === "merge" && selection.target !== prLock) d = { action: "supersede", reasons: [`core ${selection.target.slice(0, 8)} is newer and green`] };
    // (a newer green commit replaces a bump still waiting for CI; a held or blocked one waits for a person)
    if (d.action === "wait" && selection.target && !lockAtHead.startsWith(selection.target)) d = { action: "supersede", reasons: [`core ${selection.target.slice(0, 8)} is newer and green`] };
    out.pr = { number: pr.number, head, branch: pr.head.ref, lockAtHead: lockAtHead.trim(), ...d };
  }

  // ---- B: a new bump, when no PR stays open (none, or the open one closes now)
  out.bump = null;
  const prStays = out.pr && !["close", "supersede", "noop"].includes(out.pr.action);
  if (!prStays && selection.target) {
    // (the bump's two files: core.lock, and the registry with its one entry appended in the file's own layout)
    let release;
    try { release = appendRelease(cloud.show(main, RELEASES), selection.target); } catch (e) { release = { refused: e.message }; }
    if (release.refused) out.bumpRefused = release.refused;
    else out.bump = { target: selection.target, lock, base: main, branch: `auto/core-${selection.target.slice(0, 8)}-${main.slice(0, 8)}`, n: release.n, releases: release.text, body: makeBody(core.facts(lock, selection.target), release) };
  }

  return out;
}

// git, read-only, on a clone at dir
export function gitOps(dir) {
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", maxBuffer: 64 << 20 });
  const ok = (...a) => { try { git(...a); return true; } catch { return false; } };
  return {
    has: (rev) => SHA.test(rev ?? "") && ok("cat-file", "-e", `${rev}^{commit}`),
    isAncestor: (a, b) => ok("merge-base", "--is-ancestor", a, b),
    lastChange: (a, b, paths) => git("log", "-1", "--format=%H", `${a}..${b}`, "--", ...paths).trim() || null,
    show: (rev, path) => git("show", `${rev}:${path}`),
    // (an object id, or "-" when absent: as core's sourceIds reads them)
    revParse: (spec) => { try { return git("rev-parse", "--verify", "--quiet", spec).trim(); } catch { return "-"; } },
    // (--no-renames: a rename lists both its paths, so a file moved out of a gated path is still seen: G-RB-1)
    diffNames: (a, b, paths) => git("diff", "--no-renames", "--name-only", "-z", a, b, "--", ...paths).split("\0").filter(Boolean),
    facts: (a, b) => factsFromGit(dir, a, b),
    // (the share database's migrations at a CORE commit: core's web/share/migrations (MIT) and web/cloud/share/migrations
    // (MS-RSL), one numbering, merged by name (web/cloud/share/migrations.mjs); a name in both directories is refused)
    migrations: (rev) => {
      const out = [];
      for (const d of MIGRATION_DIRS) for (const l of git("ls-tree", "-r", "-z", rev, "--", d).split("\0").filter(Boolean)) {
        const [meta, path] = l.split("\t");
        const blob = meta.split(" ")[2];
        const bytes = execFileSync("git", ["-C", dir, "cat-file", "blob", blob]);
        // (each by its full, directory-qualified path: dev-auto-deploy r3 §5)
        out.push({ name: path, sha256: createHash("sha256").update(bytes).digest("hex") });
      }
      const base = (n) => n.slice(n.lastIndexOf("/") + 1);
      const dup = out.map((m) => base(m.name)).find((n, i, a) => a.indexOf(n) !== i);
      if (dup) throw new Error(`migration ${dup} is in both ${MIGRATION_DIRS.join(" and ")} at ${rev.slice(0, 8)}`);
      return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
  };
}
