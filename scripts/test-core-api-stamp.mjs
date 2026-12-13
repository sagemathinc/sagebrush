// ci: checks.6 order=38
// scripts/core-api-stamp.mjs, master's Core API stamp, on a scratch repository whose origin is a local bare
// repository: on an already-stamped master it does nothing (no commit, no branch, no pull request); otherwise it commits
// exactly core-api-surface.json and CORE_API_LEVEL on core-api/auto, opens one pull request and queues it as exactly
// that commit, never pushing master; leaves a pull request that already has the stamp alone, and does nothing when
// master already holds exactly the stamp (#5675); and refuses another
// event, a change beyond the two files or beyond the level line, and two stamp pull requests.
//   node scripts/test-core-api-stamp.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STAMP_BRANCH, fromDir, masterSync, prProblems, stampCommit } from "./core-api-stamp.mjs";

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
const dir = mkdtempSync(join(tmpdir(), "core-api-stamp-"));
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const gitIn = (cwd) => (args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: gitEnv }).trim();
try {
  const remote = join(dir, "origin.git"), repo = join(dir, "repo");
  execFileSync("git", ["init", "-q", "--bare", "-b", "master", remote]);
  mkdirSync(join(repo, "src"), { recursive: true });
  const git = gitIn(repo);
  git(["init", "-q", "-b", "master"]);
  writeFileSync(join(repo, "core-api-surface.json"), '{"level":7}\n');
  writeFileSync(join(repo, "src", "pkgset.ts"), "export const CORE_API = 1;\nexport const CORE_API_LEVEL = 7;\n");
  writeFileSync(join(repo, "other.txt"), "x\n");
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "base"]);
  git(["remote", "add", "origin", remote]);
  git(["push", "-q", "origin", "master"]);
  const sha = git(["rev-parse", "HEAD"]);
  const env = { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/master", GITHUB_SHA: sha, GITHUB_REPOSITORY: "o/r", GITHUB_RUN_ID: "1" };
  // (the stamp's stand-ins: none records anything; one records level 8; ones that change too much)
  const none = () => "core-api-surface.json is current (level 7)\n";
  const level8 = () => {
    writeFileSync(join(repo, "core-api-surface.json"), '{"level":8}\n');
    writeFileSync(join(repo, "src", "pkgset.ts"), "export const CORE_API = 1;\nexport const CORE_API_LEVEL = 8;\n");
    return "level 8\n";
  };
  const reset = () => git(["checkout", "-q", "-f", sha]);
  // (GitHub's API: a log of the calls, open pull requests as given)
  const ghWith = (open, files = [], queued = false) => {
    const calls = [];
    const gh = (args) => {
      calls.push(args.join(" "));
      const a = args.join(" ");
      if (a.includes("/pulls?state=open")) return open;
      if (a.includes("/files")) return files;
      if (a.includes("autoMergeRequest")) return { data: { node: { autoMergeRequest: queued ? {} : null, mergeQueueEntry: null } } };
      if (a.startsWith("api -X POST")) return { number: 5, node_id: "N5" };
      if (a.startsWith("api -X PATCH")) return { number: open[0].number, node_id: open[0].node_id };
      return {};
    };
    return { gh, calls };
  };
  const branch = () => {
    try {
      return gitIn(remote)(["rev-parse", `refs/heads/${STAMP_BRANCH}`]);
    } catch {
      return null;
    }
  };

  // 1. an already-stamped master: a no-op, no pull request
  {
    const { gh, calls } = ghWith([]);
    const r = stampCommit({ root: repo, env, git, gh, stamp: none });
    ok(r.action === "current" && calls.length === 0, "already stamped: nothing to do, GitHub not called");
    ok(git(["rev-parse", "HEAD"]) === sha && branch() === null, "already stamped: no commit, no branch");
  }
  // 2. a stamp: exactly the two files on core-api/auto, one pull request, queued as that commit; master untouched
  {
    reset();
    const { gh, calls } = ghWith([]);
    const r = stampCommit({ root: repo, env, git, gh, stamp: level8 });
    const commit = git(["rev-parse", "HEAD"]);
    ok(r.action === "queued" && branch() === commit, "a stamp: core-api/auto is the stamp commit");
    ok(git(["diff", "--name-only", "HEAD^", "HEAD"]) === "core-api-surface.json\nsrc/pkgset.ts", "a stamp: exactly the two files");
    ok(gitIn(remote)(["rev-parse", "refs/heads/master"]) === sha, "a stamp: master not pushed");
    ok(calls.some((c) => c.startsWith("api -X POST repos/o/r/pulls")) && calls.some((c) => c.includes("enablePullRequestAutoMerge") && c.includes(`oid=${commit}`)), "a stamp: a pull request opened and queued as exactly the commit");
    ok(/Core API level 8/.test(git(["log", "-1", "--format=%s"])), "a stamp: its title names the level");
  }
  // 3. the open pull request already has this stamp and is queued: left alone
  {
    const head = git(["rev-parse", "HEAD"]);
    reset();
    const pr = { number: 5, node_id: "N5", head: { sha: head } };
    const files = [{ filename: "core-api-surface.json", status: "modified" }, { filename: "src/pkgset.ts", status: "modified" }];
    const { gh, calls } = ghWith([pr], files, true);
    const r = stampCommit({ root: repo, env, git, gh, stamp: level8 });
    ok(r.action === "current" && !calls.some((c) => c.includes("enablePullRequestAutoMerge") || c.includes("dequeue")), "the same stamp already queued: nothing to do");
  }
  // 4. the build job's stamp, from its directory: exactly its two files, or a refusal
  {
    reset();
    const d = join(dir, "from");
    mkdirSync(d);
    writeFileSync(join(d, "core-api-surface.json"), '{"level":9}\n');
    writeFileSync(join(d, "pkgset.ts"), "export const CORE_API = 1;\nexport const CORE_API_LEVEL = 9;\n");
    fromDir(repo, d)();
    ok(readFileSync(join(repo, "src", "pkgset.ts"), "utf8").includes("= 9;") && readFileSync(join(repo, "core-api-surface.json"), "utf8").includes("9"), "--from: the two files copied over the checkout");
    writeFileSync(join(d, "extra.js"), "x");
    refused(fromDir(repo, d), /not exactly/, "--from: a directory with anything more is refused");
    reset();
  }
  // 5. a pull request records no level: its merge commit against the base
  {
    reset();
        git(["checkout", "-q", "-b", "pr", sha]);
    writeFileSync(join(repo, "other.txt"), "z\n");
    git(["commit", "-q", "-am", "an ordinary change"]);
    ok(prProblems(git).length === 0, "--pr-check: an ordinary change passes");
    // (exactly a stamp's change, from any branch: passes here; the checks job recomputes the surface)
    git(["checkout", "-q", "-b", "stamp", sha]);
    level8();
    git(["commit", "-q", "-am", "a stamp"]);
    ok(prProblems(git).length === 0, "--pr-check: exactly a stamp (two files, the level line, level + 1) passes");
    // (a third file with it)
    writeFileSync(join(repo, "other.txt"), "w\n");
    git(["commit", "-q", "-am", "and more"]);
    git(["reset", "-q", "--soft", "HEAD~2"]);
    git(["commit", "-q", "-m", "a stamp and a third file"]);
    ok(prProblems(git).some((x) => /with other files/.test(x)), "--pr-check: a stamp with a third file fails");
    // (a level jump of 2)
    git(["checkout", "-q", "-f", "-B", "jump", sha]);
    writeFileSync(join(repo, "core-api-surface.json"), '{"level":9}\n');
    writeFileSync(join(repo, "src", "pkgset.ts"), "export const CORE_API = 1;\nexport const CORE_API_LEVEL = 9;\n");
    git(["commit", "-q", "-am", "jumps"]);
    ok(prProblems(git).some((x) => /not a stamp/.test(x)), "--pr-check: a level jump of 2 fails");
    // (the level alone, or the surface alone)
    git(["checkout", "-q", "-f", "-B", "lvl", sha]);
    writeFileSync(join(repo, "src", "pkgset.ts"), "export const CORE_API = 1;\nexport const CORE_API_LEVEL = 8;\n");
    git(["commit", "-q", "-am", "level only"]);
    ok(prProblems(git).length > 0, "--pr-check: the level without the surface fails");
    git(["checkout", "-q", "-f", "-B", "srf", sha]);
    writeFileSync(join(repo, "core-api-surface.json"), '{"level":8}\n');
    git(["commit", "-q", "-am", "surface only"]);
    ok(prProblems(git).length > 0, "--pr-check: the surface without the level fails");
    // (a track's master sync, #6198: master moved on with a stamp and other changes; the track merges master in.  Its
    // two files are master's at the merge base, so it passes; the same merge with its own change to them fails)
    git(["checkout", "-q", "-f", "-B", "track", sha]);
    writeFileSync(join(repo, "track.txt"), "t\n");
    git(["add", "track.txt"]);
    git(["commit", "-q", "-m", "track work"]);
    git(["checkout", "-q", "-f", "-B", "mainline", sha]);
    level8();
    git(["commit", "-q", "-am", "master's stamp"]);
    writeFileSync(join(repo, "other.txt"), "m\n");
    git(["commit", "-q", "-am", "master's next change"]);
    git(["checkout", "-q", "-f", "-B", "sync", "track"]);
    git(["merge", "-q", "--no-ff", "--no-edit", "mainline"]);
    ok(prProblems(git, "mainline").length === 0, "--pr-check: a master sync carrying master's stamp, byte for byte, passes");
    ok(prProblems(git, "no-such-ref").some((x) => /with other files/.test(x)), "--pr-check: the sync without master's ref fails closed");
    writeFileSync(join(repo, "core-api-surface.json"), '{"level":8,"x":1}\n');
    git(["commit", "-q", "-am", "the sync edits the surface"]);
    git(["reset", "-q", "--soft", "HEAD~1"]);
    git(["commit", "-q", "--amend", "--no-edit"]);
    ok(prProblems(git, "mainline").some((x) => /with other files/.test(x)), "--pr-check: a sync whose surface isn't master's fails");
    // (the shared predicate itself: the clean sync is one, its master ref missing is none)
    git(["checkout", "-q", "-f", "-B", "sync", "track"]);
    git(["merge", "-q", "--no-ff", "--no-edit", "mainline"]);
    ok(masterSync(git, "mainline") === true && masterSync(git, "no-such-ref") === false, "masterSync: the clean sync is one; no master ref, none (fail closed)");
    // (Codex #6215 r1, 3: the sync also changes pkgset.ts beyond master's, CORE_API's major here: no sync, refused)
    writeFileSync(join(repo, "src", "pkgset.ts"), "export const CORE_API = 2;\nexport const CORE_API_LEVEL = 8;\n");
    git(["commit", "-q", "-am", "the sync bumps CORE_API"]);
    git(["reset", "-q", "--soft", "HEAD~1"]);
    git(["commit", "-q", "--amend", "--no-edit"]);
    ok(masterSync(git, "mainline") === false && prProblems(git, "mainline").length > 0, "--pr-check: a sync whose pkgset.ts isn't master's (CORE_API 1 -> 2) fails");
    // (Codex #6215 r1, 2: the track stamped level 8 on its own; a later change rolls it back to master's 7 and brings
    //  nothing new from master: no sync, refused)
    git(["checkout", "-q", "-f", "-B", "track2", sha]);
    level8();
    git(["commit", "-q", "-am", "the track's own stamp"]);
    git(["checkout", "-q", "-f", "-B", "rollback", "track2"]);
    git(["checkout", "-q", sha, "--", "core-api-surface.json", "src/pkgset.ts"]);
    git(["commit", "-q", "-am", "back to level 7"]);
    ok(masterSync(git, "mainline") === false && prProblems(git, "mainline").some((x) => /not a stamp/.test(x)), "--pr-check: a rollback bringing no master history fails, though its files are master's at the merge base");
    // (Codex #6215 final round, 1: the track stamped a level of its own, then merges new master history whose files are
    //  master's: taking them would roll the track's record back, so no sync)
    git(["checkout", "-q", "-f", "-B", "owntrack", sha]);
    level8();
    git(["commit", "-q", "-am", "the track stamps level 8 itself"]);
    git(["checkout", "-q", "-f", "-B", "master2", sha]);
    writeFileSync(join(repo, "other.txt"), "m2\n");
    git(["commit", "-q", "-am", "master moves on at level 7"]);
    git(["checkout", "-q", "-f", "-B", "owntrack-sync", "owntrack"]);
    git(["merge", "-q", "--no-ff", "--no-edit", "-X", "theirs", "master2"]);
    git(["checkout", "-q", "master2", "--", "core-api-surface.json", "src/pkgset.ts"]);
    git(["commit", "-q", "--amend", "--no-edit", "-a"]);
    ok(masterSync(git, "master2") === false && prProblems(git, "master2").length > 0, "--pr-check: a sync that takes master's files over the track's own stamp fails");
    // (a track that kept master's older record through an earlier sync, then syncs again: for the Core API that's no sync
    //  (a track may make its own record); only wasm-pins.mjs reads master's earlier files as stale, with history)
    git(["checkout", "-q", "-f", "-B", "staletrack", sha]);
    git(["merge", "-q", "--no-ff", "--no-edit", "mainline~1"]);
    git(["checkout", "-q", sha, "--", "core-api-surface.json", "src/pkgset.ts"]);
    git(["commit", "-q", "--amend", "--no-edit", "-a"]);
    git(["merge", "-q", "--no-ff", "--no-edit", "-X", "theirs", "mainline"]);
    git(["checkout", "-q", "mainline", "--", "core-api-surface.json", "src/pkgset.ts"]);
    git(["commit", "-q", "--amend", "--no-edit", "-a"]);
    ok(masterSync(git, "mainline") === false && masterSync(git, "mainline", undefined, { history: true }) === true, "masterSync: a track's earlier master record is no sync for the Core API, a stale one with history");
    // (Codex #6215 final round, 2: HEAD is master itself, a push to master with a stamp: never a sync, so --verify-stamp
    //  recomputes it)
    git(["checkout", "-q", "-f", "mainline"]);
    ok(masterSync(git, "mainline") === false, "masterSync: HEAD in master's own history is never a sync");
    git(["checkout", "-q", "-f", "master"]);
    reset();
  }
  // 5b. newest-wins (#5763): an older run touches nothing; a lease lost to a newer run stops as superseded; a lease lost
  // to an older run, while still the head, pushes again
  {
    reset();
    const NEWER = "9".repeat(40);
    const { gh, calls } = ghWith([]);
    const before = branch();
    const r = stampCommit({ root: repo, env, git, gh, stamp: level8, master: () => NEWER });
    ok(r.action === "superseded" && calls.length === 0 && branch() === before && git(["rev-parse", "HEAD"]) === sha, "no longer master's head: superseded, nothing stamped, called or pushed");
    const moveOnce = (to) => { let moved = false; return (args) => { if (!moved && args[0] === "push" && args.some((a) => a.startsWith("--force-with-lease="))) { moved = true; git(["push", "-q", "--force", "origin", `${to}:refs/heads/${STAMP_BRANCH}`]); } return git(args); }; };
    reset();
    let n = 0;
    const r2 = stampCommit({ root: repo, env, git: moveOnce(sha), gh: ghWith([]).gh, stamp: level8, master: () => (n++ < 1 ? sha : NEWER) });
    ok(r2.action === "superseded" && branch() === sha, "the lease lost to a newer run: superseded, the newer write stays");
    reset();
    const r3 = stampCommit({ root: repo, env, git: moveOnce(sha), gh: ghWith([]).gh, stamp: level8, master: () => sha });
    const mine = git(["rev-parse", "HEAD"]);
    ok(r3.action === "queued" && branch() === mine, "the lease lost to an older run while still the head: pushed again, this run's stamp stays");
  }
  // 5c. a replayed older artifact (#5675): master already merged the identical stamp, its head can't be read (stillHead
  // fails open) and no stamp pull request is open: current, nothing committed, pushed or opened.  A master holding only
  // one of the two files, or another surface at the same level, still gets the stamp
  {
    reset();
    level8();
    git(["commit", "-q", "-am", "master's merged stamp"]);
    git(["push", "-q", "origin", "HEAD:refs/heads/master"]);
    // (the push from this clone moved its origin/master too: make it stale, then absent, so only stampCommit's own fetch
    //  can find master's stamp; Codex #10362 r1, 1)
    for (const local of ["stale", "absent"]) {
      reset();
      if (local === "stale") git(["update-ref", "refs/remotes/origin/master", sha]);
      else git(["update-ref", "-d", "refs/remotes/origin/master"]);
      const before = branch();
      const { gh, calls } = ghWith([]);
      const r = stampCommit({ root: repo, env, git, gh, stamp: level8 });
      ok(r.action === "current" && calls.length === 0, `master already holds this stamp, its head unreadable, origin/master here ${local}: current, GitHub not called`);
      ok(git(["rev-parse", "HEAD"]) === sha && branch() === before, `master already holds this stamp (origin/master here ${local}): no commit, no push`);
    }
    reset();
    const r2 = stampCommit({ root: repo, env, git, gh: ghWith([]).gh, stamp: level8, master: () => sha });
    ok(r2.action === "current", "master already holds this stamp, the head read as this commit (a race): current");
    reset();
    git(["checkout", "-q", "-b", "other-stamp", sha]);
    writeFileSync(join(repo, "core-api-surface.json"), '{"level":8,"other":1}\n');
    writeFileSync(join(repo, "src", "pkgset.ts"), "export const CORE_API = 1;\nexport const CORE_API_LEVEL = 8;\n");
    git(["commit", "-q", "-am", "another level-8 surface"]);
    git(["push", "-q", "--force", "origin", "HEAD:refs/heads/master"]);
    git(["checkout", "-q", "-f", "master"]);
    reset();
    const { gh: gh3, calls: calls3 } = ghWith([]);
    const r3 = stampCommit({ root: repo, env, git, gh: gh3, stamp: level8 });
    ok(r3.action === "queued" && calls3.some((c) => c.startsWith("api -X POST")), "master holds only the level line (another surface): stamped and queued");
    // (the same surface and level line, but src/pkgset.ts differs elsewhere (CORE_API 2): the whole file isn't master's,
    //  so the stamp goes ahead; Codex #10362 r1, 2)
    git(["checkout", "-q", "-f", "-B", "other-pkgset", sha]);
    level8();
    writeFileSync(join(repo, "src", "pkgset.ts"), "export const CORE_API = 2;\nexport const CORE_API_LEVEL = 8;\n");
    git(["commit", "-q", "-am", "the same surface, another pkgset.ts"]);
    git(["push", "-q", "--force", "origin", "HEAD:refs/heads/master"]);
    git(["checkout", "-q", "-f", "master"]);
    reset();
    const { gh: gh5, calls: calls5 } = ghWith([]);
    const r5 = stampCommit({ root: repo, env, git, gh: gh5, stamp: level8 });
    ok(r5.action === "queued" && calls5.some((c) => c.startsWith("api -X POST")), "master holds the same surface but another pkgset.ts: stamped and queued");
    git(["push", "-q", "--force", "origin", `${sha}:refs/heads/master`]);
    reset();
    const { gh: gh4, calls: calls4 } = ghWith([]);
    const r4 = stampCommit({ root: repo, env, git, gh: gh4, stamp: level8 });
    ok(r4.action === "queued" && calls4.some((c) => c.includes("enablePullRequestAutoMerge")), "master without the stamp: stamped and queued");
    // (master's fetch fails: read as not held, the stamp goes ahead as before, no error; Codex #10362 r1, 3)
    reset();
    const noFetch = (args) => { if (args[0] === "fetch") throw new Error("fetch: network down"); return git(args); };
    const { gh: gh6, calls: calls6 } = ghWith([]);
    let r6 = null;
    try { r6 = stampCommit({ root: repo, env, git: noFetch, gh: gh6, stamp: level8 }); } catch (e) { console.log(`  (threw: ${e.message})`); }
    const mine6 = git(["rev-parse", "HEAD"]);
    ok(r6?.action === "queued" && branch() === mine6 && calls6.some((c) => c.includes(`oid=${mine6}`)), "master's fetch fails: not held, stamped, pushed and queued");
  }
  // 6. refusals
  reset();
  refused(() => stampCommit({ root: repo, env: { ...env, GITHUB_EVENT_NAME: "pull_request" }, git, gh: ghWith([]).gh, stamp: level8 }), /only on a push to master/, "another event is refused");
  reset();
  refused(() => stampCommit({ root: repo, env, git, gh: ghWith([]).gh, stamp: () => (level8(), writeFileSync(join(repo, "other.txt"), "y\n"), "") }), /isn't exactly/, "a change beyond the two files is refused");
  reset();
  refused(() => stampCommit({ root: repo, env, git, gh: ghWith([]).gh, stamp: () => (level8(), writeFileSync(join(repo, "src", "pkgset.ts"), "export const CORE_API = 2;\nexport const CORE_API_LEVEL = 8;\n"), "") }), /more than its CORE_API_LEVEL line/, "a pkgset.ts change beyond the level line is refused");
  reset();
  refused(() => stampCommit({ root: repo, env, git, gh: ghWith([{ number: 1 }, { number: 2 }]).gh, stamp: level8 }), /at most one/, "two stamp pull requests are refused");
  // 7. LAND_BASE (the next cut-over, scripts/master-newest.mjs landBase): the stamp's pull request into next, which the
  // queue's merger lands, so it is opened but never queued; one still open into master is retargeted to next first;
  // master or unset is every row above; any other value is refused before anything is written
  {
    // (GitHub: the open pull requests per base, a retarget moving one)
    const ghBases = (byBase, files = [], queued = false) => {
      const calls = [];
      const gh = (args) => {
        calls.push(args.join(" "));
        const a = args.join(" ");
        const listed = /\/pulls\?state=open&base=(\w+)&/.exec(a);
        if (listed) return byBase[listed[1]] ?? [];
        if (a.includes("/files")) return files;
        if (a.includes("autoMergeRequest")) return { data: { node: { autoMergeRequest: queued ? {} : null, mergeQueueEntry: null } } };
        if (a.startsWith("api -X POST")) return { number: 5, node_id: "N5", base: { ref: /-f base=(\w+)/.exec(a)[1] } };
        if (a.startsWith("api -X PATCH") && / -f base=/.test(a)) {
          const pr = byBase.master.shift();
          pr.base = { ref: /-f base=(\w+)/.exec(a)[1] };
          (byBase[pr.base.ref] ??= []).push(pr);
          return pr;
        }
        if (a.startsWith("api -X PATCH")) return { number: 6, node_id: "N6" };
        return {};
      };
      return { gh, calls };
    };
    reset();
    const bad = ghBases({});
    refused(() => stampCommit({ root: repo, env: { ...env, LAND_BASE: "main" }, git, gh: bad.gh, stamp: level8 }), /neither master nor next/, "LAND_BASE neither master nor next: refused");
    ok(bad.calls.length === 0 && git(["rev-parse", "HEAD"]) === sha, "...before any commit or GitHub call");
    const next = { ...env, LAND_BASE: "next" };
    reset();
    const fresh = ghBases({});
    const r1 = stampCommit({ root: repo, env: next, git, gh: fresh.gh, stamp: level8 });
    const c1 = git(["rev-parse", "HEAD"]);
    ok(r1.action === "queued" && branch() === c1 && gitIn(remote)(["rev-parse", "refs/heads/master"]) === sha, "LAND_BASE=next: the stamp pushed to core-api/auto, master untouched");
    ok(fresh.calls.some((c) => c.startsWith("api -X POST repos/o/r/pulls") && c.includes("-f base=next")) && !fresh.calls.some((c) => c.includes("base=master") && c.startsWith("api -X POST")) && !fresh.calls.some((c) => c.includes("enablePullRequestAutoMerge")), "...one pull request opened into next, never queued (the merger lands it)");
    reset();
    // (an older stamp's pull request, at the branch's head: another stamp than this one)
    const old = { number: 6, node_id: "N6", head: { sha: sha } };
    const moved = ghBases({ master: [old] });
    const r2 = stampCommit({ root: repo, env: next, git, gh: moved.gh, stamp: level8 });
    ok(r2.action === "queued" && old.base?.ref === "next" && moved.calls.some((c) => c === "api -X PATCH repos/o/r/pulls/6 -f base=next") && !moved.calls.some((c) => c.startsWith("api -X POST")) && !moved.calls.some((c) => c.includes("enablePullRequestAutoMerge")), "LAND_BASE=next, the stamp pull request still into master: retargeted to next and updated, not a second one, never queued");
    const head = git(["rev-parse", "HEAD"]);
    reset();
    const files = [{ filename: "core-api-surface.json", status: "modified" }, { filename: "src/pkgset.ts", status: "modified" }];
    const same = ghBases({ next: [{ number: 5, node_id: "N5", head: { sha: head }, base: { ref: "next" } }] }, files, false);
    const r3 = stampCommit({ root: repo, env: next, git, gh: same.gh, stamp: level8 });
    ok(r3.action === "current" && r3.lines.some((l) => /open into next for the queue's merger/.test(l)) && !same.calls.some((c) => c.includes("enablePullRequestAutoMerge")), "LAND_BASE=next, the open pull request already has this stamp: nothing to do, not queued");
    reset();
    const m = ghBases({});
    const r4 = stampCommit({ root: repo, env: { ...env, LAND_BASE: "master" }, git, gh: m.gh, stamp: level8 });
    ok(r4.action === "queued" && m.calls.some((c) => c.startsWith("api -X POST") && c.includes("-f base=master")) && m.calls.some((c) => c.includes("enablePullRequestAutoMerge")), "LAND_BASE=master: into master and queued, as unset");
    const job = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8").split(/\n  core-api-stamp:\n/)[1].split(/\n  [a-z][\w-]*:\n/)[0];
    ok(/LAND_BASE: \$\{\{ vars\.LAND_BASE \|\| 'master' \}\}/.test(job) && job.includes("node scripts/core-api-stamp.mjs --from"), "the core-api-stamp job passes LAND_BASE from the repository variable, master when unset");
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `test-core-api-stamp: ${failures} failed` : "test-core-api-stamp: all passed");
process.exit(failures ? 1 : 0);
