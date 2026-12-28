#!/usr/bin/env node
// Master's Core API stamp (William, Dec 1 2026: generated records out of pull requests): after a push to master whose
// generated surface has additions or widenings core-api-surface.json doesn't record yet, CI's core-api-stamp job
// records them at the next level (core-api-surface.mjs --stamp: the surface and src/pkgset.ts's CORE_API_LEVEL) and
// sends that commit through the merge queue as a pull request from core-api/auto, as scripts/wasm-pin-commit.mjs
// sends the wasm pins: master moves only through the queue.  Pull requests no longer record levels, so two of them
// never claim the same one.
//
//   node scripts/core-api-stamp.mjs --from DIR    (in the job, with the stamping App's token in GH_TOKEN)
//   node scripts/core-api-stamp.mjs --pr-check    on every pull request and queue group (its merge commit checked
//                                                 out): core-api-surface.json and CORE_API_LEVEL are the base's, or
//                                                 the change is exactly a stamp's (the two files, the one level line,
//                                                 the base's level + 1), whatever its branch, or it is a master sync
//                                                 (masterSync: new master history, and both files byte-identical to
//                                                 master's at the merge base); the checks job then
//                                                 recomputes such a surface on its own build (core-api-surface.mjs
//                                                 --verify-stamp), so nothing rests on who pushed core-api/auto
//
// DIR holds the two files as the core-api-surface job's --stamp wrote them, on this commit, from a build of the CLI:
// that job builds and runs this tree's code with the workflow's read-only token; this one runs nothing of the build,
// only this script and git, with the App's (as wasm-modules builds and wasm-pins commits).
//
// Checks, in order, each a refusal naming what failed:
//   - this is a push to master, and the checkout is that commit, clean;
//   - --stamp records something (else: nothing to commit, and no pull request is opened or touched);
//   - the change is exactly core-api-surface.json and the one CORE_API_LEVEL line of src/pkgset.ts;
//   - origin/master doesn't already hold exactly these two files (else: current, as when nothing is recorded, #5675);
//   - the commit's parent is this run's commit.
// Then, on the one branch the stamp uses and at most one pull request from it, as the pin does: an open stamp pull
// request with exactly this stamp, queued or pending, is left alone (or queued, if it isn't); an older one is dequeued,
// its auto-merge turned off, the branch force-updated to this commit and read back, the pull request's text updated,
// and auto-merge turned on with expectedHeadOid = this commit.  Any other failure fails the job; the next push to
// master stamps again (a stamp is everything still unrecorded, so a later one includes an earlier one's).
import { execFileSync } from "node:child_process";
import { leasedPush, masterHead, remoteHead } from "./master-newest.mjs";
import { copyFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const STAMP_BRANCH = "core-api/auto";
const FILES = ["core-api-surface.json", "src/pkgset.ts"];
const ROOT = fileURLToPath(new URL("..", import.meta.url));

const realGit = (root) => (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const realGh = (args) => JSON.parse(execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) || "null");
// (the enqueue retry on a just-pushed head GitHub hasn't caught up with: 3 tries, 15 s apart)
export const ENQUEUE_TRIES = 3, ENQUEUE_BACKOFF_S = 15;
export const HEAD_LAG = /expected head oid does not match/i;
const realSleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// (the stamp the build job made: exactly its two files, copied over this checkout's)
export const fromDir = (root, dir) => () => {
  const names = existsSync(dir) ? readdirSync(dir).sort() : [];
  if (names.join(",") !== "core-api-surface.json,pkgset.ts") throw new Error(`core-api-stamp: ${dir} holds ${names.join(", ") || "nothing"}, not exactly core-api-surface.json and pkgset.ts`);
  copyFileSync(join(dir, "core-api-surface.json"), join(root, "core-api-surface.json"));
  copyFileSync(join(dir, "pkgset.ts"), join(root, "src", "pkgset.ts"));
  return `the stamp from ${dir}`;
};

const blobOf = (git) => (rev, f) => {
  try {
    return git(["rev-parse", `${rev}:${f}`]);
  } catch {
    return null;
  }
};

// Whether HEAD only carries master's own Core API record into a track: a master sync (rlead's case, #6198, Dec 8 2026).
// True only when HEAD isn't itself in master's history, brings new master history (its merge base with master is a
// strict descendant of its first parent's), both files, the whole of src/pkgset.ts with core-api-surface.json, are
// byte-identical to master's at HEAD's merge base, and the first parent's two files were master's at its own merge base
// (the track never recorded levels of its own).  So a rollback that brings nothing new from master (Codex #6215 r1, 2) and a pkgset.ts change
// beyond master's, CORE_API's major included (3), are no sync.  A missing master ref or an unreadable merge base (a
// shallow checkout) is no sync: fail closed.  (masterRef: "origin/master" in CI)
// (files: the record a sync must carry byte for byte; the Core API's pair by default, wasm/pins.json for
//  wasm-pins.mjs --pr-check, rlead's #6198 after #6215, Dec 8 2026)
// (history: the first parent's file need only be one master held on its own first-parent line, not exactly the one at its merge base:
//  pins a track kept from an older master are stale, not its own; #6198's track/r kept master's Nov 26 pins through its
//  Nov 30 sync.  Never for the Core API, whose record a track may make itself)
export function masterSync(git, masterRef = "origin/master", files = FILES, { history = false } = {}) {
  const blob = blobOf(git);
  const mb = (rev) => {
    try {
      return git(["merge-base", rev, masterRef]);
    } catch {
      return null;
    }
  };
  const head = mb("HEAD"), base = mb("HEAD^1");
  if (!head || !base || head === base) return false;
  // (HEAD already in master's history, a push to master: its stamp is master's own and is recomputed, never a sync;
  //  Codex #6215 final round, 2)
  let self = null;
  try { self = git(["rev-parse", "HEAD"]); } catch { return false; }
  if (head === self) return false;
  try {
    git(["merge-base", "--is-ancestor", base, head]);
  } catch {
    return false;
  }
  // (the first parent carried only master's record too, its files master's at its own merge base: a track that
  //  recorded levels of its own is never rolled back to master's by a sync; Codex #6215 final round, 1)
  const masters = (f) => {
    try {
      // (master's own snapshots only: its first-parent history, each commit, merges included, diffed against its first
      //  parent, both sides; a topic branch's commits merged in are never walked, and a merge's own resolution is seen.
      //  Codex #6523 r1, 1 and 2)
      // (walked from master's own ref, never from the first parent's merge base, which can be a topic commit both
      //  master and the track merged: Codex #6523 r2)
      const raw = git(["log", "--first-parent", "--diff-merges=first-parent", "--format=", "--raw", "--no-abbrev", masterRef, "--", f]);
      return new Set(raw.split("\n").flatMap((l) => l.split(/\s+/).slice(2, 4)).filter((b) => /^[0-9a-f]{40}$/.test(b) && !/^0+$/.test(b)));
    } catch {
      return new Set();
    }
  };
  // (with history, only master's own line decides: the first parent's merge base can be a topic commit, whose file
  //  equal to the track's proves nothing; Codex #6523 r2)
  const prior = (f) => history ? blob("HEAD^1", f) !== null && masters(f).has(blob("HEAD^1", f)) : blob(base, f) === blob("HEAD^1", f);
  return files.every((f) => blob(head, f) !== null && blob(head, f) === blob("HEAD", f) && prior(f));
}

// A pull request's merge commit (HEAD) against its base (HEAD^1): the problems, if it records the Core API other than
// exactly as a stamp does, or as a master sync carries it (masterSync; core-api-surface.mjs --verify-stamp passes the
// same sync, so the two checks agree, Codex #6215 r1, 1).
export function prProblems(git, masterRef = "origin/master") {
  const blob = blobOf(git);
  const level = (rev) => /^export const CORE_API_LEVEL = (\d+);$/m.exec(git(["show", `${rev}:src/pkgset.ts`]))?.[1] ?? null;
  const surface = blob("HEAD^1", "core-api-surface.json") !== blob("HEAD", "core-api-surface.json");
  const lb = level("HEAD^1"), lh = level("HEAD");
  if (!surface && lb === lh) return [];
  if (masterSync(git, masterRef)) return [];
  const out = [];
  const files = git(["diff", "--name-only", "HEAD^1", "HEAD"]);
  if (files !== FILES.join("\n")) out.push(`core-api-surface.json or CORE_API_LEVEL changed with other files (${files.split("\n").join(", ")}): pull requests don't record the Core API; master's core-api-stamp job does after the merge (a removal or an incompatible change is a core-api-changes.json entry)`);
  const pkg = git(["diff", "-U0", "HEAD^1", "HEAD", "--", "src/pkgset.ts"]).split("\n").filter((l) => /^[-+](?![-+])/.test(l));
  if (pkg.length !== 2 || !pkg.every((l) => /^[-+]export const CORE_API_LEVEL = \d+;$/.test(l))) out.push(`src/pkgset.ts changes more than its CORE_API_LEVEL line: ${pkg.join(" | ")}`);
  if (!surface || lb === null || lh === null || Number(lh) !== Number(lb) + 1) out.push(`not a stamp: the surface ${surface ? "changed" : "is unchanged"}, CORE_API_LEVEL ${lb} -> ${lh} (a stamp records the surface at the base's level + 1)`);
  return out;
}

// Returns { action: "current" | "queued" | "superseded", lines }; throws on any refusal.  (`git`, `gh`, `stamp`: a test's stand-ins)
export function stampCommit({ root = ROOT, env = process.env, git = realGit(root), gh = realGh, master = gh === realGh ? masterHead : () => null, stamp, sleep = realSleep, log = (m) => console.error(m) }) {
  if (env.GITHUB_EVENT_NAME !== "push" || env.GITHUB_REF !== "refs/heads/master") throw new Error(`core-api-stamp: only on a push to master (this run: ${env.GITHUB_EVENT_NAME ?? "?"} ${env.GITHUB_REF ?? "?"})`);
  const sha = env.GITHUB_SHA ?? "";
  if (!/^[0-9a-f]{40}$/.test(sha) || git(["rev-parse", "HEAD"]) !== sha) throw new Error(`core-api-stamp: the checkout isn't this run's commit ${sha}`);
  const repo = env.GITHUB_REPOSITORY ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`core-api-stamp: GITHUB_REPOSITORY isn't owner/name (${repo})`);
  if (git(["status", "--porcelain", "--untracked-files=no"])) throw new Error("core-api-stamp: the checkout has uncommitted changes");
  // (still master's head? An older run, its commit no longer the head, touches nothing: the newer run's job does it.
  // The branch head read now is the lease its push holds (scripts/master-newest.mjs, #5763))
  const stillHead = () => { const h = master(repo); return h === null ? null : h === sha; };
  if (stillHead() === false) return { action: "superseded", lines: [`${sha.slice(0, 12)} is no longer master's head: the newer push's run writes ${STAMP_BRANCH}, superseded`] };
  const lease = remoteHead(git, STAMP_BRANCH);
  const out = stamp();
  const changed = git(["diff", "--name-only"]);
  if (!changed) return { action: "current", lines: [`core-api-surface.json already records this commit's surface: nothing to stamp (${out.trim().split("\n").pop()})`] };
  if (changed !== FILES.join("\n")) throw new Error(`core-api-stamp: the change isn't exactly ${FILES.join(" and ")}: ${changed.split("\n").join(", ")}`);
  const pkg = git(["diff", "-U0", "--", "src/pkgset.ts"]).split("\n").filter((l) => /^[-+](?![-+])/.test(l));
  if (pkg.length !== 2 || !pkg.every((l) => /^[-+]export const CORE_API_LEVEL = \d+;$/.test(l))) throw new Error(`core-api-stamp: src/pkgset.ts changes more than its CORE_API_LEVEL line: ${pkg.join(" | ")}`);
  const level = /^\+export const CORE_API_LEVEL = (\d+);$/m.exec(pkg.join("\n"))[1];
  // (master already holds exactly this stamp, both files byte for byte: an older commit's artifact replayed after master
  //  merged the identical stamp, with master's head unreadable so stillHead() failed open.  Nothing to commit, push or
  //  open, #5675.  Master's files are fetched by their branch; a fetch that fails reads as not held: on as before)
  const held = (() => {
    try {
      git(["fetch", "-q", "--no-tags", ...(git(["rev-parse", "--is-shallow-repository"]) === "true" ? ["--depth=1"] : []), "origin", "+refs/heads/master:refs/remotes/origin/master"]);
      return FILES.every((f) => blobOf(git)("refs/remotes/origin/master", f) === git(["hash-object", "--", f]));
    } catch {
      return false;
    }
  })();
  if (held) return { action: "current", lines: [`master already holds this stamp (core-api-surface.json and src/pkgset.ts at Core API level ${level}, byte for byte): nothing to stamp`] };
  const title = `Core API level ${level}: the stamp of ${sha.slice(0, 12)} (CI run ${env.GITHUB_RUN_ID ?? "?"})`;
  git(["commit", "-q", "-m", title, "--", ...FILES]);
  if (git(["rev-parse", "HEAD^"]) !== sha) throw new Error("core-api-stamp: the stamp commit's parent isn't this run's commit");
  const files = git(["diff", "--name-only", "HEAD^", "HEAD"]);
  if (files !== FILES.join("\n")) throw new Error(`core-api-stamp: the stamp commit changes ${files.split("\n").join(", ")}`);
  const commit = git(["rev-parse", "HEAD"]);
  const blobs = FILES.map((f) => git(["rev-parse", `HEAD:${f}`]));
  const lines = [`stamp commit ${commit} on ${sha}: Core API level ${level}`];

  // (GitHub can answer "expected head oid does not match the current head oid" for a head it was just pushed and hasn't
  //  caught up with: master went red on it at d17f2510 and 5707fa21 on Dec 20 with the pull request already at that head.
  //  On that error alone: read the branch's head from git; if it is still this commit, wait and try again, ENQUEUE_TRIES
  //  in all; if it moved, stop (a newer run owns it).  From git, not the API's pull request: that one lags too, and named
  //  the head before the push as a newer one at f8ea90c9 on Dec 28.  Each retry is logged; any other error fails at once)
  const enqueue = (pr, oid) => {
    for (let attempt = 1; ; attempt++) {
      try {
        gh(["api", "graphql", "-f", "query=mutation($id: ID!, $oid: GitObjectID!) { enablePullRequestAutoMerge(input: {pullRequestId: $id, expectedHeadOid: $oid}) { clientMutationId } }", "-f", `id=${pr.node_id}`, "-f", `oid=${oid}`]);
        return;
      } catch (e) {
        const why = String(e.stderr ?? e.message).trim().slice(0, 300);
        if (!HEAD_LAG.test(why) || attempt >= ENQUEUE_TRIES) throw new Error(`core-api-stamp: pull request #${pr.number} at ${oid} couldn't be queued: ${why}`);
        const now = git(["ls-remote", "origin", `refs/heads/${STAMP_BRANCH}`]).split(/\s/)[0];
        if (now !== oid) throw new Error(`core-api-stamp: pull request #${pr.number} moved to ${now || "no head"} while queuing ${oid}: not retried (${why})`);
        log(`core-api-stamp: #${pr.number} at ${oid.slice(0, 12)}: GitHub hasn't caught up with the head yet; retry ${attempt + 1}/${ENQUEUE_TRIES} in ${ENQUEUE_BACKOFF_S} s`);
        sleep(ENQUEUE_BACKOFF_S * 1000);
      }
    }
  };
  const queuedOrPending = (pr) => {
    const r = gh(["api", "graphql", "-f", "query=query($id: ID!) { node(id: $id) { ... on PullRequest { autoMergeRequest { enabledAt } mergeQueueEntry { state } } } }", "-f", `id=${pr.node_id}`]);
    const n = r?.data?.node;
    if (n === undefined || n === null || typeof n !== "object") throw new Error(`core-api-stamp: pull request #${pr.number}'s queue state can't be read`);
    return n.autoMergeRequest != null || n.mergeQueueEntry != null;
  };
  const owner = repo.split("/")[0];
  const open = gh(["api", `repos/${repo}/pulls?state=open&base=master&head=${owner}:${STAMP_BRANCH}&per_page=10`]);
  if (!Array.isArray(open)) throw new Error("core-api-stamp: the stamp pull request list can't be read");
  if (open.length > 1) throw new Error(`core-api-stamp: ${open.length} open pull requests from ${STAMP_BRANCH} (at most one: look)`);
  let pr = open[0] ?? null;
  if (pr !== null) {
    const head = pr.head?.sha;
    if (!/^[0-9a-f]{40}$/.test(head ?? "")) throw new Error("core-api-stamp: the stamp pull request's head can't be read");
    git(["fetch", "-q", ...(git(["rev-parse", "--is-shallow-repository"]) === "true" ? ["--depth=1"] : []), "origin", head]);
    const pfiles = gh(["api", `repos/${repo}/pulls/${pr.number}/files?per_page=100`]);
    const only = Array.isArray(pfiles) && pfiles.length === FILES.length && FILES.every((f) => pfiles.some((x) => x?.filename === f && x?.status === "modified"));
    if (only && FILES.every((f, i) => git(["rev-parse", `${head}:${f}`]) === blobs[i])) {
      if (queuedOrPending(pr)) return { action: "current", lines: [`pull request #${pr.number} already has this stamp (${head.slice(0, 12)}), queued: nothing to do`] };
      enqueue(pr, head);
      return { action: "queued", lines: [`pull request #${pr.number} had this stamp (${head.slice(0, 12)}) but wasn't queued: queued now`] };
    }
    if (stillHead() === false) return { action: "superseded", lines: [...lines, `${sha.slice(0, 12)} is no longer master's head: the newer push's run replaces the pull request, superseded`] };
    try {
      gh(["api", "graphql", "-f", "query=mutation($id: ID!) { dequeuePullRequest(input: {id: $id}) { clientMutationId } }", "-f", `id=${pr.node_id}`]);
      lines.push(`dequeued #${pr.number}'s older stamp`);
    } catch (e) {
      lines.push(`#${pr.number}'s older stamp not dequeued (${String(e.stderr ?? e.message).trim().slice(0, 200)}): the force-update drops it`);
    }
    try {
      gh(["api", "graphql", "-f", "query=mutation($id: ID!) { disablePullRequestAutoMerge(input: {pullRequestId: $id}) { clientMutationId } }", "-f", `id=${pr.node_id}`]);
    } catch {
      // (not enabled: nothing to turn off)
    }
  }
  if (leasedPush({ git, branch: STAMP_BRANCH, commit: commit, lease, stillHead }) === "superseded") return { action: "superseded", lines: [...lines, `${STAMP_BRANCH} moved and ${sha.slice(0, 12)} is no longer master's head: the newer run's write stays, superseded`] };
  const remote = git(["ls-remote", "origin", `refs/heads/${STAMP_BRANCH}`]).split(/\s/)[0];
  if (remote !== commit) throw new Error(`core-api-stamp: ${STAMP_BRANCH} reads ${remote || "nothing"} after the push, not the stamp commit ${commit}`);
  const body = `${title}\n\nThe core-api-stamp job's stamp: exactly core-api-surface.json and CORE_API_LEVEL in src/pkgset.ts, recording the Core API additions and widenings merged up to ${sha} at level ${level} (scripts/core-api-surface.mjs --stamp).`;
  pr = pr === null
    ? gh(["api", "-X", "POST", `repos/${repo}/pulls`, "-f", `head=${STAMP_BRANCH}`, "-f", "base=master", "-f", `title=${title}`, "-f", `body=${body}`])
    : gh(["api", "-X", "PATCH", `repos/${repo}/pulls/${pr.number}`, "-f", `title=${title}`, "-f", `body=${body}`]);
  if (!pr || typeof pr.node_id !== "string" || typeof pr.number !== "number") throw new Error("core-api-stamp: the stamp pull request can't be opened");
  enqueue(pr, commit);
  lines.push(`pull request #${pr.number}: ${STAMP_BRANCH} at ${commit}, queued when its checks pass`);
  return { action: "queued", lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [flag, dir] = process.argv.slice(2);
  if (flag === "--pr-check" && process.argv.length === 3) {
    const problems = prProblems(realGit(ROOT));
    if (problems.length) {
      console.error(problems.join("\n"));
      process.exit(1);
    }
    console.log("core-api-surface.json and CORE_API_LEVEL: the base's, or exactly a stamp's (the checks job recomputes its surface)");
    process.exit(0);
  }
  if (flag !== "--from" || !dir || process.argv.length !== 4) {
    console.error("usage: node scripts/core-api-stamp.mjs --from DIR | --pr-check");
    process.exit(2);
  }
  try {
    for (const l of stampCommit({ stamp: fromDir(ROOT, dir) }).lines) console.log(l);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
