// ci: checks.6 order=37
// scripts/wasm-pin-commit.mjs, master's pin commit (design/wasm-artifacts.md section 13), on a scratch repository
// whose origin is a local bare repository: it commits exactly wasm/pins.json for this run's build with this source,
// on pins/auto, opens one pull request from it and queues it as exactly that commit, never pushing master; does nothing
// when the pull request already has those pins; replaces an older pin in the order dequeue, auto-merge off,
// force-update, auto-merge on (an older pin already in a group included); and refuses another event, another
// checkout, another run's artifact, pins of this source with other bytes, two pin pull requests, a branch that doesn't
// read back, and a refused queueing (the job fails); and replaces a pin with this build's pins cut before master's
// pins last changed (it conflicts with master).  Newest for the pin is master's head having this commit's wasm source
// (scripts/master-newest.mjs, Dec 9 2026): a head with the same source pins, one with another source supersedes, a
// head that already pins this build commits nothing, and a head missing here is fetched.
//   node scripts/test-wasm-pin-commit.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pack } from "./wasm-artifact.mjs";
import { pinCommit } from "./wasm-pin-commit.mjs";
import { sameSourceAsHead } from "./master-newest.mjs";
import { MODULES, SOURCE_PATHS, formatPins, loadPinsSource, sha256, sourceOf } from "./wasm-modules.mjs";

let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));
const refused = (fn, pattern, what) => {
  try {
    fn();
    ok(false, `${what} (no error)`);
  } catch (e) {
    ok(pattern.test(e.message), `${what}${pattern.test(e.message) ? "" : `: wrong error: ${e.message}`}`);
  }
};
const dir = mkdtempSync(join(tmpdir(), "wasm-pin-commit-"));
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const gitIn = (cwd) => (...a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: gitEnv }).trim();
try {
  const remote = join(dir, "origin.git"), repo = join(dir, "repo"), other = join(dir, "other");
  execFileSync("git", ["init", "-q", "--bare", "-b", "master", remote]);
  mkdirSync(join(repo, "wasm"), { recursive: true });
  mkdirSync(join(repo, "engine"));
  const git = gitIn(repo);
  git("init", "-q", "-b", "master");
  // (the repository's own identity, as the wasm-pins job sets one: pinCommit's git has no other, on a runner)
  git("config", "user.name", "pins");
  git("config", "user.email", "pins@example.invalid");
  git("remote", "add", "origin", remote);
  const old = Object.fromEntries(MODULES.map((n) => [n, { sha256: "0".repeat(64), bytes: 1 }]));
  writeFileSync(join(repo, "engine", "lib.rs"), "fn f() {}\n");
  writeFileSync(join(repo, ".gitignore"), "wasm/*.wasm\n");
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(old, "f".repeat(64)));
  git("add", "-A");
  git("commit", "-qm", "an engine change, its pins pending");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const sha = git("rev-parse", "HEAD");
  // this run's build: the modules, packed as the wasm-modules job does
  const mods = Object.fromEntries(MODULES.map((n) => [n, Buffer.from(`\0asm\x01\0\0\0 ${n} build`)]));
  const run = { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master", GITHUB_SHA: sha, GITHUB_RUN_ID: "41", GITHUB_REPOSITORY: "o/r" };
  const artifact = (env) => {
    const src = mkdtempSync(join(dir, "build-")), out = join(src, "artifact");
    mkdirSync(join(src, "wasm"));
    for (const n of MODULES) writeFileSync(join(src, "wasm", n), mods[n]);
    pack(out, { root: src, env });
    return out;
  };
  const art = artifact(run);
  const source = sourceOf(repo);
  // (GitHub, as the job's gh sees it: the open pin pull requests, and every call made)
  const hub = { prs: [], calls: [], dequeueFails: false, enableFails: false, inQueue: false, queueState: "QUEUED", staleHead: 0 };
  const gh = (args) => {
    hub.calls.push(args);
    const q = args.find((a) => a.startsWith("query=")) ?? "";
    const v = (k) => (args.find((a) => a.startsWith(k + "=")) ?? "").slice(k.length + 1);
    if (args[0] === "api" && args[1] === "graphql" && /^query=query/.test(q)) {
      const pr = hub.prs.find((p) => p.node_id === v("id"));
      return { data: { node: { autoMergeRequest: pr.queued === pr.head.sha ? { enabledAt: "t" } : null, mergeQueueEntry: hub.inQueue ? { state: hub.queueState } : null } } };
    }
    if (args[0] === "api" && args[1] === "graphql") {
      if (/dequeuePullRequest/.test(q) && hub.dequeueFails) throw Object.assign(new Error("x"), { stderr: "the pull request is already in a merge group" });
      if (/disablePullRequestAutoMerge/.test(q)) throw Object.assign(new Error("x"), { stderr: "auto-merge is not enabled" });
      if (/enablePullRequestAutoMerge/.test(q)) {
        if (hub.enableFails) throw Object.assign(new Error("x"), { stderr: "pull request is not mergeable" });
        if (hub.staleHead > 0) {
          hub.staleHead--;
          throw Object.assign(new Error("x"), { stderr: "gh: Failed to add PR #7: expected head oid does not match the current head oid" });
        }
        const pr = hub.prs.find((p) => p.node_id === v("id"));
        pr.queued = v("oid");
      }
      return {};
    }
    if (args[0] === "api" && args[1] === "-X" && args[2] === "POST") {
      const pr = { number: 7, node_id: "PR_7", head: { sha: gitIn(remote)("rev-parse", "refs/heads/pins/auto") }, title: v("title"), base: { ref: v("base") } };
      hub.prs.push(pr);
      return pr;
    }
    if (args[0] === "api" && args[1] === "-X" && args[2] === "PATCH") {
      const pr = hub.prs[0];
      // (a retarget sends only base=, an update only title= and body=)
      if (v("base")) Object.assign(pr, { base: { ref: v("base") } });
      else Object.assign(pr, { title: v("title"), head: { sha: gitIn(remote)("rev-parse", "refs/heads/pins/auto") } });
      return pr;
    }
    // (the open ones into the asked base; a pull request opened without one is master's)
    const listed = /^repos\/o\/r\/pulls\?state=open&base=(master|next)&head=o:pins\/auto/.exec(args[0] === "api" ? args[1] : "");
    if (listed) return hub.prs.filter((p) => (p.base?.ref || "master") === listed[1]);
    // (the pull request itself: its commit count, as GitHub gives it, the head's commits not on master)
    if (args[0] === "api" && /^repos\/o\/r\/pulls\/\d+$/.test(args[1])) {
      const R = gitIn(remote), head = hub.prs[0].head.sha;
      return { number: hub.prs[0].number, commits: Number(R("rev-list", "--count", `master..${head}`)) };
    }
    if (args[0] === "api" && /^repos\/o\/r\/pulls\/\d+\/files\?per_page=100$/.test(args[1])) {
      // (the pull request's files: its head's diff from its merge base with master, as GitHub lists them; or a list a
      // row sets, for shapes a local diff can't produce, such as GitHub's one-entry rename)
      if (hub.files) return hub.files;
      const head = hub.prs[0].head.sha, R = gitIn(remote);
      const base = R("merge-base", "master", head);
      return R("diff", "--name-status", "--no-renames", base, head).split("\n").filter(Boolean).map((l) => ({ filename: l.split("\t")[1], status: l[0] === "M" ? "modified" : l[0] === "A" ? "added" : "removed" }));
    }
    throw new Error("unexpected gh call " + JSON.stringify(args));
  };
  const mutations = () => hub.calls.filter((a) => a[1] === "graphql" && !a.some((x) => /^query=query/.test(x))).map((a) => /(dequeuePullRequest|disablePullRequestAutoMerge|enablePullRequestAutoMerge)/.exec(a.join(" "))[1]);

  refused(() => pinCommit(art, { root: repo, env: { ...run, GITHUB_EVENT_NAME: "pull_request" }, gh }), /only on a push to master/, "a pull request's run: refused");
  refused(() => pinCommit(art, { root: repo, env: { ...run, GITHUB_REF: "refs/heads/track/math" }, gh }), /only on a push to master/, "a track's push: refused");
  refused(() => pinCommit(art, { root: repo, env: { ...run, GITHUB_SHA: "e".repeat(40) }, gh }), /isn't this run's commit/, "a checkout that isn't the run's commit: refused");
  refused(() => pinCommit(artifact({ ...run, GITHUB_RUN_ID: "40" }), { root: repo, env: run, gh }), /not this run/, "another run's artifact: refused");
  ok(git("rev-parse", "HEAD") === sha && gitIn(remote)("rev-parse", "master") === sha && hub.calls.length === 0, "...and none of them committed, pushed or called GitHub");

  // pending pins, no pin pull request yet: the pin commit on pins/auto, a pull request from it, queued as exactly it
  const r = pinCommit(art, { root: repo, env: run, gh });
  const pin = git("rev-parse", "HEAD");
  const want = Object.fromEntries(MODULES.map((n) => [n, { sha256: sha256(mods[n]), bytes: mods[n].length }]));
  ok(r.action === "queued" && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === pin, "pending pins: the pin commit is pushed to pins/auto");
  ok(gitIn(remote)("rev-parse", "master") === sha, "...never to master (master moves only through the queue)");
  ok(git("rev-parse", "HEAD^") === sha && git("diff", "--name-only", "HEAD^", "HEAD") === "wasm/pins.json", "...a commit on the run's commit, changing exactly wasm/pins.json");
  ok(readFileSync(join(repo, "wasm", "pins.json"), "utf8") === formatPins(want, source) && loadPinsSource(repo) === sourceOf(repo), "...whose pins are this run's build, recording this source (unchanged by the commit)");
  ok(hub.prs.length === 1 && hub.prs[0].queued === pin && JSON.stringify(mutations()) === JSON.stringify(["enablePullRequestAutoMerge"]), "...a pull request opened from pins/auto and queued with expectedHeadOid = the pin commit");

  // a re-run on the same commit, the same build (another run id, so another pin commit with the same pins): the open
  // pull request already has these pins, nothing is done
  git("reset", "-q", "--hard", sha);
  hub.calls = [];
  const rerun = { ...run, GITHUB_RUN_ID: "46" };
  const again = pinCommit(artifact(rerun), { root: repo, env: rerun, gh });
  ok(git("rev-parse", "HEAD") !== pin, "(the re-run's pin commit is another commit with the same pins)");
  ok(again.action === "current" && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === pin && hub.calls.filter((a) => a[1] !== "graphql" && a[1] !== "-X").length === 3 && mutations().length === 0, "the same pins already in the open pull request: nothing pushed, nothing queued again (three reads: the list, the pull request's files, its commit count)");

  // the same pins in the pull request's head, but with another file too (a writer's push to pins/auto): not reused,
  // replaced by this run's pins-only commit (SEC N1)
  {
    const other = join(dir, "writer");
    execFileSync("git", ["clone", "-q", "-b", "pins/auto", remote, other], { env: gitEnv });
    const gw = gitIn(other);
    writeFileSync(join(other, "extra.txt"), "not a pin\n");
    gw("add", "-A");
    gw("commit", "-qm", "the same pins and another file");
    gw("push", "-q", "origin", "HEAD:refs/heads/pins/auto");
    hub.prs[0].head = { sha: gw("rev-parse", "HEAD") };
    hub.prs[0].queued = hub.prs[0].head.sha;
    git("reset", "-q", "--hard", sha);
    hub.calls = [];
    const rerun2 = { ...run, GITHUB_RUN_ID: "47" };
    const w = pinCommit(artifact(rerun2), { root: repo, env: rerun2, gh });
    const now = gitIn(remote)("rev-parse", "refs/heads/pins/auto");
    ok(w.action === "queued" && now === git("rev-parse", "HEAD") && gitIn(remote)("diff", "--name-only", `${now}^`, now) === "wasm/pins.json" && hub.prs[0].queued === now, "the same pins with another file in the head: replaced by the pins-only pin commit, which is queued");
    ok(JSON.stringify(mutations()) === JSON.stringify(["dequeuePullRequest", "disablePullRequestAutoMerge", "enablePullRequestAutoMerge"]), "...through the force-update path, never queuing the writer's head");
  }

  // a writer's commit with another file, then a pins-only commit with these pins on top: head^..head is pins-only, but
  // the pull request proposes more, so it is not reused (SEC N1b)
  {
    const other = join(dir, "writer2");
    execFileSync("git", ["clone", "-q", "-b", "pins/auto", remote, other], { env: gitEnv });
    const gw = gitIn(other);
    const pinsNow = readFileSync(join(other, "wasm", "pins.json"), "utf8");
    writeFileSync(join(other, "extra2.txt"), "not a pin\n");
    gw("add", "-A");
    gw("commit", "-qm", "X: another file");
    writeFileSync(join(other, "wasm", "pins.json"), pinsNow.replace(/\n$/, "\n\n"));
    gw("commit", "-qam", "Y: pins only");
    writeFileSync(join(other, "wasm", "pins.json"), pinsNow);
    gw("commit", "-qam", "Y': the same pins again, pins only");
    gw("push", "-q", "origin", "HEAD:refs/heads/pins/auto");
    hub.prs[0].head = { sha: gw("rev-parse", "HEAD") };
    hub.prs[0].queued = null;
    git("reset", "-q", "--hard", sha);
    hub.calls = [];
    const rerun3 = { ...run, GITHUB_RUN_ID: "48" };
    const w = pinCommit(artifact(rerun3), { root: repo, env: rerun3, gh });
    const now = gitIn(remote)("rev-parse", "refs/heads/pins/auto");
    ok(w.action === "queued" && now === git("rev-parse", "HEAD") && hub.prs[0].queued === now && gitIn(remote)("diff", "--name-only", `${now}^`, now) === "wasm/pins.json", "a pins-only last commit over a writer's other commit: not reused, replaced by the pin commit, which is queued");
  }

  // GitHub's own list shapes: a rename into wasm/pins.json (one entry, status renamed: another file is gone), or one
  // file that isn't the pins: neither is a pins-only pull request, so the pin commit replaces it
  for (const [what, files] of [
    ["a rename into wasm/pins.json", [{ filename: "wasm/pins.json", status: "renamed", previous_filename: "engine/lib.rs" }]],
    ["one file that isn't the pins", [{ filename: "README", status: "modified" }]],
  ]) {
    git("reset", "-q", "--hard", sha);
    hub.files = files;
    hub.prs[0].queued = null;
    hub.calls = [];
    const rr = { ...run, GITHUB_RUN_ID: "49" };
    const w = pinCommit(artifact(rr), { root: repo, env: rr, gh });
    ok(w.action === "queued" && mutations().includes("dequeuePullRequest"), `the pull request's files ${what}: not reused, replaced by the pin commit`);
    hub.files = null;
  }

  // a newer build (another source on master): dequeue, auto-merge off, force-update, the same pull request, queued anew
  writeFileSync(join(repo, "engine", "lib.rs"), "fn f() { 2; }\n");
  git("commit", "-qam", "another engine change");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const sha2 = git("rev-parse", "HEAD");
  const run2 = { ...run, GITHUB_SHA: sha2, GITHUB_RUN_ID: "42" };
  hub.calls = [];
  const r2 = pinCommit(artifact(run2), { root: repo, env: run2, gh });
  const pin2 = git("rev-parse", "HEAD");
  ok(r2.action === "queued" && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === pin2 && hub.prs.length === 1 && hub.prs[0].queued === pin2, "an older pin in the pull request: pins/auto force-updated to the new pin, the same pull request queued with its oid");
  ok(JSON.stringify(mutations()) === JSON.stringify(["dequeuePullRequest", "disablePullRequestAutoMerge", "enablePullRequestAutoMerge"]), "...in the order dequeue, auto-merge off, (force-update), auto-merge on");
  ok(gitIn(remote)("rev-parse", "master") === sha2, "...master untouched");

  // an older pin in the merge queue: left to land, nothing dequeued, pushed or queued (#4603: a pin replaced at every
  // source change rarely landed, and each replacement rebuilt the groups behind it)
  // (a merge on master's tip, never on the local pin commit: the open pin stays unmerged)
  const engineChange = (text, id) => {
    git("reset", "-q", "--hard", gitIn(remote)("rev-parse", "master"));
    writeFileSync(join(repo, "engine", "lib.rs"), text);
    git("commit", "-qam", "an engine change " + id);
    git("push", "-q", "origin", "HEAD:refs/heads/master");
    return { ...run, GITHUB_SHA: git("rev-parse", "HEAD"), GITHUB_RUN_ID: id };
  };
  const runQ = engineChange("fn f() { 21; }\n", "50");
  hub.inQueue = true;
  hub.calls = [];
  const rq = pinCommit(artifact(runQ), { root: repo, env: runQ, gh });
  ok(rq.action === "waiting" && mutations().length === 0 && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === pin2 && rq.lines.some((l) => /#7's older pin .* is in the merge queue: left to land/.test(l)), "an older pin in the merge queue: left to land (nothing dequeued, pushed or queued)");
  // ...but one proposing anything more than wasm/pins.json is replaced even in the queue (a writer's push never lands as the pin)
  hub.files = [{ filename: "wasm/pins.json", status: "modified" }, { filename: "engine/lib.rs", status: "modified" }];
  git("reset", "-q", "--hard", runQ.GITHUB_SHA);
  hub.calls = [];
  const rw = pinCommit(artifact(runQ), { root: repo, env: runQ, gh, sleep: () => {} });
  ok(rw.action === "queued" && JSON.stringify(mutations()) === JSON.stringify(["dequeuePullRequest", "disablePullRequestAutoMerge", "enablePullRequestAutoMerge"]) && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === git("rev-parse", "HEAD"), "...unless it proposes more than wasm/pins.json: replaced through the force-update path, in the queue or not");
  hub.files = undefined;
  hub.inQueue = false;
  // GitHub still reading the old head right after the force-update: auto-merge tried again until it takes, never unqueued
  const runS = engineChange("fn f() { 22; }\n", "51");
  hub.staleHead = 2;
  hub.calls = [];
  let slept = 0;
  let rs = { action: "threw" };
  const waits = [];
  try { rs = pinCommit(artifact(runS), { root: repo, env: runS, gh, sleep: (ms) => (slept++, waits.push(ms)) }); } catch (e) { rs.why = e.message; }
  ok(waits.length === 2 && waits.every((ms) => ms === 5000), `(each wait between tries is 5 s: ${JSON.stringify(waits)})`);
  ok(rs.action === "queued" && hub.prs[0].queued === git("rev-parse", "HEAD") && slept === 2 && mutations().filter((m) => m === "enablePullRequestAutoMerge").length === 3, "a stale-head refusal of auto-merge (the branch just pushed): tried again, and queued on the third try");
  const runS2 = engineChange("fn f() { 23; }\n", "52");
  hub.staleHead = 99;
  slept = 0;
  refused(() => pinCommit(artifact(runS2), { root: repo, env: runS2, gh, sleep: () => slept++ }), /couldn't be queued: .*expected head oid does not match/, "...at most six tries: then the job fails, naming the refusal");
  ok(slept === 5, `...five waits between the six tries (${slept})`);
  hub.staleHead = 0;
  git("reset", "-q", "--hard", runS2.GITHUB_SHA);

  // ...not one the queue reports UNMERGEABLE (a conflicting entry is removed there anyway): replaced (Codex on #4604)
  const runU = engineChange("fn f() { 24; }\n", "53");
  hub.inQueue = true;
  hub.queueState = "UNMERGEABLE";
  hub.calls = [];
  const ru = pinCommit(artifact(runU), { root: repo, env: runU, gh, sleep: () => {} });
  ok(ru.action === "queued" && JSON.stringify(mutations()) === JSON.stringify(["dequeuePullRequest", "disablePullRequestAutoMerge", "enablePullRequestAutoMerge"]), "an older pin the queue reports UNMERGEABLE: replaced, not left to land");
  hub.queueState = "QUEUED";
  // ...nor one cut before master's pins last changed (it conflicts with master): replaced (Codex on #4604)
  git("reset", "-q", "--hard", gitIn(remote)("rev-parse", "master"));
  writeFileSync(join(repo, "wasm", "pins.json"), gitIn(remote)("show", `${hub.prs[0].head.sha}:wasm/pins.json`) + "\n");
  git("commit", "-qam", "another pin lands on master");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const runB = engineChange("fn f() { 25; }\n", "54");
  hub.calls = [];
  const rb = pinCommit(artifact(runB), { root: repo, env: runB, gh, sleep: () => {} });
  ok(rb.action === "queued" && JSON.stringify(mutations()) === JSON.stringify(["dequeuePullRequest", "disablePullRequestAutoMerge", "enablePullRequestAutoMerge"]), "an older pin in the queue cut before master's pins last changed (it conflicts): replaced, not left to land");
  hub.inQueue = false;
  // a head whose parent has no wasm/pins.json (a writer deleted it, then added a file): replaced, never a failing job
  git("reset", "-q", "--hard", gitIn(remote)("rev-parse", "master"));
  git("rm", "-q", "wasm/pins.json");
  git("commit", "-qm", "a writer deletes the pins");
  writeFileSync(join(repo, "README"), "x\n");
  git("add", "README");
  git("commit", "-qm", "and adds a file");
  git("push", "-q", "--force", "origin", "HEAD:refs/heads/pins/auto");
  hub.prs[0].head = { sha: git("rev-parse", "HEAD") };
  hub.files = [{ filename: "README", status: "added" }];
  const runM = engineChange("fn f() { 26; }\n", "55");
  hub.calls = [];
  let rm = { action: "threw" };
  try { rm = pinCommit(artifact(runM), { root: repo, env: runM, gh, sleep: () => {} }); } catch (e) { rm.why = e.message; }
  ok(rm.action === "queued" && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === git("rev-parse", "HEAD") && hub.prs[0].queued === git("rev-parse", "HEAD"), `a pin head whose parent lacks wasm/pins.json: replaced by the pin commit (${rm.action}${rm.why ? ": " + rm.why : ""})`);
  hub.files = undefined;

  // a pins-only branch of two commits that conflicts with master though its head's parent has master's pins (A to X to C
  // there, A to X on master): never left to land, never "nothing to do"; replaced (Codex round 2 on #4604)
  const twoCommitPin = (cPins, state) => {
    const M = gitIn(remote)("rev-parse", "master");
    git("reset", "-q", "--hard", M);
    const X = formatPins(want, String(state.length % 10).repeat(64));
    writeFileSync(join(repo, "wasm", "pins.json"), X);
    git("commit", "-qam", "master's pins move to X");
    git("push", "-q", "origin", "HEAD:refs/heads/master");
    const runK = engineChange(`fn f() { ${state.length}; }\n`, "6" + state.length);
    const C = cPins === "build" ? formatPins(want, sourceOf(repo)) : formatPins(want, "2".repeat(64));
    git("checkout", "-q", "-B", "two", M);
    writeFileSync(join(repo, "wasm", "pins.json"), X);
    git("commit", "-qam", "the branch moves to X too");
    writeFileSync(join(repo, "wasm", "pins.json"), C);
    git("commit", "-qam", "then to C");
    git("push", "-q", "--force", "origin", "HEAD:refs/heads/pins/auto");
    hub.prs[0].head = { sha: git("rev-parse", "HEAD") };
    git("checkout", "-q", "--detach", runK.GITHUB_SHA);
    hub.inQueue = true;
    hub.queueState = state;
    hub.calls = [];
    let r = { action: "threw" };
    try { r = pinCommit(artifact(runK), { root: repo, env: runK, gh, sleep: () => {} }); } catch (e) { r.why = e.message; }
    hub.inQueue = false;
    hub.queueState = "QUEUED";
    return r;
  };
  const t1 = twoCommitPin("older", "AWAITING_CHECKS");
  ok(t1.action === "queued" && mutations().includes("dequeuePullRequest") && hub.prs[0].queued === gitIn(remote)("rev-parse", "refs/heads/pins/auto"), `a queued older pin on a two-commit branch conflicting with master: replaced, not left to land (${t1.action}${t1.why ? ": " + t1.why : ""})`);
  const t2 = twoCommitPin("build", "UNMERGEABLE");
  ok(t2.action === "queued" && mutations().includes("dequeuePullRequest"), `this build's pins on a two-commit branch conflicting with master, UNMERGEABLE: replaced, not "nothing to do" (${t2.action}${t2.why ? ": " + t2.why : ""})`);

  // the older pin already in a merge group (the dequeue refused): the force-update and the new queueing still land it
  writeFileSync(join(repo, "engine", "lib.rs"), "fn f() { 3; }\n");
  git("commit", "-qam", "a third engine change");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const sha3 = git("rev-parse", "HEAD");
  const run3 = { ...run, GITHUB_SHA: sha3, GITHUB_RUN_ID: "43" };
  hub.dequeueFails = true;
  hub.calls = [];
  const r3 = pinCommit(artifact(run3), { root: repo, env: run3, gh });
  const pin3 = git("rev-parse", "HEAD");
  ok(r3.action === "queued" && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === pin3 && hub.prs[0].queued === pin3 && r3.lines.some((l) => /not dequeued .*already in a merge group.*force-update drops it/.test(l)), "the older pin already in a group (dequeue refused): force-updated and queued anew all the same");
  hub.dequeueFails = false;

  // queueing refused: the job fails (fails closed), nothing claimed queued
  writeFileSync(join(repo, "engine", "lib.rs"), "fn f() { 4; }\n");
  git("commit", "-qam", "a fourth engine change");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const sha4 = git("rev-parse", "HEAD");
  const run4 = { ...run, GITHUB_SHA: sha4, GITHUB_RUN_ID: "44" };
  hub.enableFails = true;
  let waited = 0;
  refused(() => pinCommit(artifact(run4), { root: repo, env: run4, gh, sleep: () => waited++ }), /#7 at [0-9a-f]{40} couldn't be queued: pull request is not mergeable/, "auto-merge refused for the new pin: the job fails, naming the pull request");
  ok(waited === 0, `...at once: only a stale-head refusal is tried again (${waited} waits)`);
  ok(hub.prs[0].queued === pin3, "...and the queue still holds only what it held (nothing new queued unchecked)");
  hub.enableFails = false;
  // ...and the next run of that build, finding its pins in the pull request but not queued, queues them
  git("reset", "-q", "--hard", sha4);
  hub.calls = [];
  const r4 = pinCommit(artifact(run4), { root: repo, env: run4, gh });
  const pin4 = gitIn(remote)("rev-parse", "refs/heads/pins/auto");
  ok(r4.action === "queued" && hub.prs[0].queued === pin4 && JSON.stringify(mutations()) === JSON.stringify(["enablePullRequestAutoMerge"]), "the pull request's pins already this build's but not queued (a failed run): queued now, as its head");
  git("reset", "-q", "--hard", sha4);
  hub.calls = [];
  ok(pinCommit(artifact(run4), { root: repo, env: run4, gh }).action === "current" && mutations().length === 0, "...and once queued, the next run does nothing");

  // an older pin lands on master after this build's pin was cut (master's wasm/pins.json changes, its source doesn't):
  // the open pull request has this build's pins but conflicts with master, so it gets no checks and is never queued;
  // the next run replaces it with a pin commit on master, never "already has this build's pins" (#3596)
  git("reset", "-q", "--hard", sha4);
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(old, "e".repeat(64)));
  git("commit", "-qam", "an older pin lands on master");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const sha6 = git("rev-parse", "HEAD");
  const run6 = { ...run, GITHUB_SHA: sha6, GITHUB_RUN_ID: "50" };
  hub.calls = [];
  const r6 = pinCommit(artifact(run6), { root: repo, env: run6, gh });
  const pin6 = gitIn(remote)("rev-parse", "refs/heads/pins/auto");
  ok(r6.action === "queued" && pin6 !== pin4 && gitIn(remote)("rev-parse", `${pin6}^`) === sha6 && hub.prs[0].queued === pin6, "the same pins in a pull request cut before master's pins changed: replaced by a pin commit on master, which is queued");
  ok(gitIn(remote)("rev-parse", `${pin6}:wasm/pins.json`) === gitIn(remote)("rev-parse", `${pin4}:wasm/pins.json`) && JSON.stringify(mutations()) === JSON.stringify(["dequeuePullRequest", "disablePullRequestAutoMerge", "enablePullRequestAutoMerge"]), "...the same pins, through the force-update path");
  git("reset", "-q", "--hard", sha6);
  hub.calls = [];
  ok(pinCommit(artifact(run6), { root: repo, env: run6, gh }).action === "current" && mutations().length === 0, "...and the next run of that build does nothing");

  // a shallow checkout, as CI's is (actions/checkout, depth 1): the open pin and its parent are fetched (depth 2), so its
  // base can be compared; at depth 1 its parent would be missing and every run with an open pin would fail
  {
    const shallow = join(dir, "shallow");
    execFileSync("git", ["clone", "-q", "--depth", "1", "-b", "master", `file://${remote}`, shallow], { env: gitEnv });
    const gs = gitIn(shallow);
    gs("config", "user.name", "pins");
    gs("config", "user.email", "pins@example.invalid");
    ok(gs("rev-parse", "--is-shallow-repository") === "true" && gs("rev-parse", "HEAD") === sha6, "(a depth-1 clone of master at the run's commit)");
    hub.calls = [];
    const rs = { ...run6, GITHUB_RUN_ID: "51" };
    let s1;
    try { s1 = pinCommit(artifact(rs), { root: shallow, env: rs, gh }); } catch (e) { s1 = { action: "threw: " + e.message.slice(0, 120) }; }
    ok(s1.action === "current" && mutations().length === 0, `in a shallow checkout, the open pin with this build's pins on master's pins: nothing to do (${s1.action})`);
  }

  // two open pin pull requests: refused before any push
  git("reset", "-q", "--hard", sha4);
  hub.prs.push({ ...hub.prs[0], number: 8, node_id: "PR_8" });
  const before = gitIn(remote)("rev-parse", "refs/heads/pins/auto");
  refused(() => pinCommit(artifact(run4), { root: repo, env: run4, gh }), /2 open pull requests from pins\/auto/, "two open pin pull requests: refused");
  ok(gitIn(remote)("rev-parse", "refs/heads/pins/auto") === before, "...pins/auto untouched");
  hub.prs.pop();

  // a push of pins/auto that doesn't land (the branch reads back otherwise): refused, nothing queued
  git("reset", "-q", "--hard", gitIn(remote)("rev-parse", "master"));
  writeFileSync(join(repo, "engine", "lib.rs"), "fn f() { 6; }\n");
  git("commit", "-qam", "a fifth engine change");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const run5 = { ...run, GITHUB_SHA: git("rev-parse", "HEAD"), GITHUB_RUN_ID: "45" };
  hub.calls = [];
  refused(() => pinCommit(artifact(run5), { root: repo, env: run5, gh, git: (a) => (a[0] === "push" ? "" : gitIn(repo)(...a)) }), /pins\/auto reads .* after the push, not the pin commit/, "pins/auto not the pin commit after the push: refused");
  ok(!mutations().includes("enablePullRequestAutoMerge"), "...and not queued");

  // pins of this source with other bytes: never committed over
  git("reset", "-q", "--hard", gitIn(remote)("rev-parse", "master"));
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(old, sourceOf(repo)));
  git("commit", "-qam", "pins of this source edited by hand");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const edited = git("rev-parse", "HEAD");
  refused(() => pinCommit(artifact({ ...run, GITHUB_SHA: edited }), { root: repo, env: { ...run, GITHUB_SHA: edited }, gh }), /records this source with other bytes/, "pins of this source with other bytes: refused, not committed over");
  ok(git("rev-parse", "HEAD") === edited, "...and nothing committed");
  // a checkout with another change: refused before writing
  writeFileSync(join(repo, "engine", "lib.rs"), "fn f() { 5; }\n");
  refused(() => pinCommit(artifact({ ...run, GITHUB_SHA: edited }), { root: repo, env: { ...run, GITHUB_SHA: edited }, gh }), /uncommitted changes/, "a checkout with another change: refused before writing");

  // (#5763: each master push's run is its own, so an older run's wasm-pins can overlap a newer one's)
  writeFileSync(join(repo, "engine", "lib.rs"), "fn f() { 35; }\n");
  git("commit", "-qam", "an engine change, run 5");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const shaL = git("rev-parse", "HEAD"), NEWER = "9".repeat(40);
  const runL = { ...run, GITHUB_SHA: shaL, GITHUB_RUN_ID: "45" };
  // (its commit no longer master's head at the start: superseded, nothing committed, called or pushed)
  hub.calls = [];
  hub.enableFails = false;
  const branchBefore = gitIn(remote)("rev-parse", "refs/heads/pins/auto");
  const s1 = pinCommit(artifact(runL), { root: repo, env: runL, gh, master: () => NEWER });
  ok(s1.action === "superseded" && s1.lines.some((l) => /has another wasm source/.test(l)) && hub.calls.length === 0 && git("rev-parse", "HEAD") === shaL && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === branchBefore, "no longer master's head at the start: superseded, nothing committed, no GitHub call, pins/auto untouched");
  // (a newer run writes pins/auto between this run's lease and its push; this run's commit is then no longer the head:
  // its leased push fails, it stops as superseded, and the newer write stays)
  const moveOnce = (to) => { let moved = false; return (args) => { if (!moved && args[0] === "push" && args.some((a) => a.startsWith("--force-with-lease="))) { moved = true; gitIn(repo)("push", "-q", "--force", "origin", `${to}:refs/heads/pins/auto`); } return gitIn(repo)(...args); }; };
  let heads = 0;
  const s2 = pinCommit(artifact(runL), { root: repo, env: runL, gh, git: moveOnce(sha3), master: () => (heads++ < 2 ? shaL : NEWER) });
  ok(s2.action === "superseded" && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === sha3 && s2.lines.some((l) => /moved and master's head has another wasm source.*superseded/.test(l)), "the lease lost to a newer run: superseded, the newer write stays on pins/auto");
  git("reset", "-q", "--hard", shaL);
  // (an older run moved pins/auto, and this run is still master's head: it reads the branch again and pushes again)
  const s3 = pinCommit(artifact(runL), { root: repo, env: runL, gh, git: moveOnce(pin3), master: () => shaL });
  const pinL = git("rev-parse", "HEAD");
  ok(s3.action === "queued" && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === pinL && hub.prs[0].queued === pinL, "the lease lost to an older run while still the head: pushed again, this run's pin stays and is queued");
  // (the head unreadable: proceeds as master did, its push still leased)
  ok(String(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "master-newest.mjs"), "utf8")).includes("--force-with-lease=refs/heads/${branch}:${lease}"), "the push holds a lease on the branch head read at the check");

  // (Dec 9 2026: newest for the pin is master's head having this commit's wasm source, not only being this commit)
  // (no loop: a pin commit changes only wasm/pins.json, which no SOURCE_PATHS entry covers)
  ok(!SOURCE_PATHS.some((p) => p === "wasm/pins.json" || p === "wasm" || "wasm/pins.json".startsWith(p + "/")), "wasm/pins.json isn't in SOURCE_PATHS: a pin commit has its parent's source");
  // (a merge after this commit that changes no source path: still newest, the pin is pushed and queued)
  const runX = engineChange("fn f() { 61; }\n", "61");
  writeFileSync(join(repo, "README.md"), "a merge outside the source\n");
  git("add", "README.md");
  git("commit", "-qm", "a merge outside the wasm source");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const headX = git("rev-parse", "HEAD");
  git("reset", "-q", "--hard", runX.GITHUB_SHA);
  ok(sameSourceAsHead({ root: repo, sha: runX.GITHUB_SHA, head: headX }) && sameSourceAsHead({ root: repo, sha: headX, head: headX }), "sameSourceAsHead: a head that differs outside SOURCE_PATHS, and the same commit, are the same source");
  hub.calls = [];
  const a1 = pinCommit(artifact(runX), { root: repo, env: runX, gh, master: () => headX });
  const pinX = git("rev-parse", "HEAD");
  ok(a1.action === "queued" && pinX !== runX.GITHUB_SHA && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === pinX && hub.prs[0].queued === pinX, `master moved to a commit with the same source: the pin is still pushed and queued (${a1.action})`);
  // (the same, with the head missing from this checkout: fetched from origin by its sha, then compared)
  const clone = join(dir, "clone");
  execFileSync("git", ["clone", "-q", "--no-local", "--single-branch", "-b", "master", remote, clone]);
  gitIn(clone)("reset", "-q", "--hard", runX.GITHUB_SHA);
  gitIn(clone)("update-ref", "-d", "refs/remotes/origin/master");
  gitIn(clone)("reflog", "expire", "--expire=now", "--all");
  gitIn(clone)("gc", "-q", "--prune=now");
  const missing = sourceOf(clone, headX) === null;
  ok(missing && sameSourceAsHead({ root: clone, sha: runX.GITHUB_SHA, head: headX }) && sourceOf(clone, headX) !== null, "sameSourceAsHead: a head missing here is fetched from origin, then the same source");
  ok(!sameSourceAsHead({ root: clone, sha: runX.GITHUB_SHA, head: NEWER }), "sameSourceAsHead: a head that can't be fetched is never the same source");
  // (a merge after this commit that changes the source: superseded, nothing committed, called or pushed)
  const runY = engineChange("fn f() { 62; }\n", "62");
  const runY2 = engineChange("fn f() { 63; }\n", "63");
  git("reset", "-q", "--hard", runY.GITHUB_SHA);
  hub.calls = [];
  const pinsBefore = gitIn(remote)("rev-parse", "refs/heads/pins/auto");
  ok(!sameSourceAsHead({ root: repo, sha: runY.GITHUB_SHA, head: runY2.GITHUB_SHA }), "sameSourceAsHead: a head with an engine change is another source");
  const b1 = pinCommit(artifact(runY), { root: repo, env: runY, gh, master: () => runY2.GITHUB_SHA });
  ok(b1.action === "superseded" && hub.calls.length === 0 && git("rev-parse", "HEAD") === runY.GITHUB_SHA && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === pinsBefore, "master moved to a commit with another source: superseded, nothing committed, no GitHub call, pins/auto untouched");
  // (the rule is injectable, and asked with this run's commit and the head it read)
  const asked = [];
  const b2 = pinCommit(artifact(runY), { root: repo, env: runY, gh, master: () => NEWER, sameSource: (a) => (asked.push([a.sha, a.head]), false) });
  ok(b2.action === "superseded" && asked.length === 1 && asked[0][0] === runY.GITHUB_SHA && asked[0][1] === NEWER, "the same-source rule is asked with this run's commit and master's head");
  // (master's head, of this source, already records this build (a pin landed since this commit): nothing to commit)
  git("reset", "-q", "--hard", runY2.GITHUB_SHA);
  const built = Object.fromEntries(MODULES.map((n) => [n, { sha256: sha256(mods[n]), bytes: mods[n].length }]));
  writeFileSync(join(repo, "wasm", "pins.json"), formatPins(built, sourceOf(repo)));
  git("commit", "-qam", "master's pin of this source, landed");
  git("push", "-q", "origin", "HEAD:refs/heads/master");
  const landed = git("rev-parse", "HEAD");
  git("reset", "-q", "--hard", runY2.GITHUB_SHA);
  hub.calls = [];
  const c1 = pinCommit(artifact(runY2), { root: repo, env: runY2, gh, master: () => landed });
  ok(c1.action === "current" && hub.calls.length === 0 && git("rev-parse", "HEAD") === runY2.GITHUB_SHA && c1.lines.some((l) => /already records this source's build/.test(l)), "master's head already pins this source's build: nothing to commit, no GitHub call (a pin commit's run never pins again)");
  // (and that pin commit's own run: its pins record its source with its build, nothing to commit)
  git("reset", "-q", "--hard", landed);
  const runP = { ...run, GITHUB_SHA: landed, GITHUB_RUN_ID: "64" };
  const c2 = pinCommit(artifact(runP), { root: repo, env: runP, gh, master: () => landed });
  ok(c2.action === "current" && hub.calls.length === 0 && git("rev-parse", "HEAD") === landed, "a pin commit's own run: nothing to commit");

  // LAND_BASE (the next cut-over, scripts/master-newest.mjs landBase): the pin's pull request into next, which the
  // queue's merger lands, so it is opened but never queued; one still open into master is retargeted to next first;
  // unset or master is every row above; any other value is refused before anything is written
  {
    const runN = { ...engineChange("fn f() { 71; }\n", "71"), LAND_BASE: "next" };
    hub.calls = [];
    refused(() => pinCommit(artifact(runN), { root: repo, env: { ...runN, LAND_BASE: "main" }, gh, master: () => runN.GITHUB_SHA }), /neither master nor next/, "LAND_BASE neither master nor next: refused");
    ok(hub.calls.length === 0 && git("rev-parse", "HEAD") === runN.GITHUB_SHA, "...before any commit or GitHub call");
    ok(hub.prs.length === 1 && (hub.prs[0].base?.ref || "master") === "master", "(the open pin pull request is into master)");
    const n1 = pinCommit(artifact(runN), { root: repo, env: runN, gh, master: () => runN.GITHUB_SHA });
    const pinN = git("rev-parse", "HEAD");
    ok(n1.action === "queued" && hub.prs.length === 1 && hub.prs[0].base.ref === "next" && hub.calls.some((a) => a[2] === "PATCH" && a.includes("base=next")), "LAND_BASE=next: the open pin pull request into master is retargeted to next, not a second one opened");
    ok(gitIn(remote)("rev-parse", "refs/heads/pins/auto") === pinN && gitIn(remote)("rev-parse", "master") === runN.GITHUB_SHA && !mutations().includes("enablePullRequestAutoMerge") && n1.lines.some((l) => /into next, landed by the queue's merger/.test(l)), "...the pin pushed to pins/auto (never master), and never queued (the merger lands it on next)");
    git("reset", "-q", "--hard", runN.GITHUB_SHA);
    hub.calls = [];
    const rerunN = { ...runN, GITHUB_RUN_ID: "72" };
    const n2 = pinCommit(artifact(rerunN), { root: repo, env: rerunN, gh, master: () => runN.GITHUB_SHA });
    ok(n2.action === "current" && mutations().length === 0 && gitIn(remote)("rev-parse", "refs/heads/pins/auto") === pinN && n2.lines.some((l) => /open into next for the queue's merger/.test(l)), "...a re-run with the same pins: nothing pushed, nothing queued");
    hub.prs = [];
    hub.calls = [];
    const runO = { ...engineChange("fn f() { 73; }\n", "73"), LAND_BASE: "next" };
    const n3 = pinCommit(artifact(runO), { root: repo, env: runO, gh, master: () => runO.GITHUB_SHA });
    const posted = hub.calls.filter((a) => a[2] === "POST");
    ok(n3.action === "queued" && posted.length === 1 && posted[0].includes("base=next") && !posted[0].includes("base=master") && hub.prs[0].base.ref === "next" && !mutations().includes("enablePullRequestAutoMerge"), "LAND_BASE=next, no pin pull request open: one opened into next, never queued");
    hub.prs = [];
    hub.calls = [];
    const runM = { ...engineChange("fn f() { 74; }\n", "74"), LAND_BASE: "master" };
    const n4 = pinCommit(artifact(runM), { root: repo, env: runM, gh, master: () => runM.GITHUB_SHA });
    ok(n4.action === "queued" && hub.calls.some((a) => a[2] === "POST" && a.includes("base=master")) && hub.prs[0].queued === git("rev-parse", "HEAD"), "LAND_BASE=master: into master and queued, as unset");
  }

  // master is never pushed: neither this script nor the wasm-pins job has a push to master (C2)
  const here = dirname(fileURLToPath(import.meta.url));
  const script = readFileSync(join(here, "wasm-pin-commit.mjs"), "utf8");
  const job = readFileSync(join(here, "..", ".github", "workflows", "ci.yml"), "utf8").split(/\n  wasm-pins:\n/)[1].split(/\n  [a-z][\w-]*:\n/)[0];
  // (and a pins-only queue group, which runs no engine-wasm, still checks the fresh build against the pins: the
  // wasm-modules job runs check-fresh-wasm.mjs after its build, SEC C1)
  const modulesJob = readFileSync(join(here, "..", ".github", "workflows", "ci.yml"), "utf8").split(/\n  wasm-modules:\n/)[1].split(/\n  [a-z][\w-]*:\n/)[0];
  ok(/LAND_BASE: \$\{\{ vars\.LAND_BASE \|\| 'master' \}\}/.test(job), "the wasm-pins job passes LAND_BASE from the repository variable, master when unset");
  ok(/node scripts\/build-engine\.mjs[\s\S]*node scripts\/check-fresh-wasm\.mjs[\s\S]*wasm-artifact\.mjs policy/.test(modulesJob), "the wasm-modules job checks its fresh build against the pins (check-fresh-wasm.mjs)");
  ok(!/refs\/heads\/master/.test(script.replace(/GITHUB_REF !== "refs\/heads\/master"|GITHUB_REF refs\/heads\/master/g, "")) && !/HEAD:refs\/heads\/master|push origin (HEAD:)?master/.test(job), "no push to master in wasm-pin-commit.mjs or the wasm-pins job");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
