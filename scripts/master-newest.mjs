// Newest-wins for master's bot branches (pins/auto, core-api/auto), with each master push in a run of its own (#5763):
// two runs' writing jobs can now overlap, so each one checks that its commit is still master's head before it touches
// a pull request, and pushes its branch with a lease on the branch head it read at that check.  An older run that loses
// the race fails its push, finds it isn't master's head, and stops as superseded (a success); a newer run whose lease an
// older one moved reads the branch again and pushes again, so the newest commit's write is the one that stays.
//   masterHead(repo) -> master's head sha, or null when it can't be read (then a run proceeds, as master did before)
//   leasedPush({ git, branch, commit, lease, stillHead, tries }) -> "pushed" | "superseded" (throws past its tries)
//   sameSourceAsHead({ root, sha, head, git, source }) -> true | false: master's pin only (below)
//
// Master's pin (wasm-pins, scripts/wasm-pin-commit.mjs) counts as newest on a weaker rule (Dec 9 2026): master's head
// has the same wasm source as this run's commit (sourceOf, scripts/wasm-modules.mjs), not only the same commit.  With
// merges every few minutes and master's CI taking one to two hours, no run was still the head when it finished, so no
// pin was ever pushed and every commit's pins stayed pending (a DEV deploy refuses those).  The same source means the
// same build, so this run's pin is the head's pin too.  A merge that changes the source still supersedes the older run:
// its build is stale, and the newer run pins.  A head this checkout doesn't have is fetched (by its sha); one that
// still can't be read counts as another source (superseded: safe, the newer run pins).  No loop: a pin commit changes
// only wasm/pins.json, which isn't in SOURCE_PATHS, and its own run finds the pins already record its source with its
// build, so it commits nothing.  wasm-publish and the Core API stamp keep the same-commit rule.
//   node scripts/master-newest.mjs same-source <head> <sha>: exit 0 when they have the same source, 1 otherwise (the
//   checkout in the working directory; newest-pins in ci.yml)
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ROOT, sourceOf } from "./wasm-modules.mjs";

const SHA = /^[0-9a-f]{40}$/;

export function masterHead(repo) {
  try {
    const sha = execFileSync("gh", ["api", `repos/${repo}/branches/master`, "--jq", ".commit.sha"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    return SHA.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

// (the branch's head on origin: a sha, or "" when the branch doesn't exist, which is the lease "absent".  The row of exactly
//  this ref: ls-remote also gives refs that only end in the name asked for, as a branch backup/refs/heads/NAME would)
export function remoteHead(git, branch) {
  const ref = `refs/heads/${branch}`;
  const sha = git(["ls-remote", "origin", ref]).split("\n").map((l) => l.split("\t")).find((r) => r[1]?.trim() === ref)?.[0] ?? "";
  return SHA.test(sha) ? sha : "";
}

// stillHead() -> true | false | null (newest, superseded, the head can't be read); null counts as newest, as on master
// before (the pin's stillHead is the same-source rule, header)
export function leasedPush({ git, branch, commit, lease, stillHead, tries = 3 }) {
  for (let i = 1; ; i++) {
    try {
      git(["push", "-q", `--force-with-lease=refs/heads/${branch}:${lease}`, "origin", `${commit}:refs/heads/${branch}`]);
      return "pushed";
    } catch (e) {
      if (stillHead() === false) return "superseded";
      if (i >= tries) throw new Error(`${branch}: the leased push failed ${tries} times while this run is still newest (${String(e.stderr ?? e.message).trim().slice(0, 200)})`);
      lease = remoteHead(git, branch);
    }
  }
}

// (git in `root`: its trimmed output, as wasm-pin-commit.mjs's runner)
const gitIn = (root) => (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// Whether master's head `head` has the same wasm source as this run's commit `sha` (header).  A rev missing here is
// fetched from origin by its sha (--depth=1 only in a shallow checkout, as CI's is: in a full one it would make the
// repository shallow); one that still can't be read is never the same source.  (`git`, `source`: a test's stand-ins)
export function sameSourceAsHead({ root = ROOT, sha, head, git = gitIn(root), source = (rev) => sourceOf(root, rev) }) {
  if (!SHA.test(sha ?? "") || !SHA.test(head ?? "")) return false;
  if (head === sha) return true;
  const of = (rev) => {
    const s = source(rev);
    if (s !== null) return s;
    try {
      const shallow = git(["rev-parse", "--is-shallow-repository"]) === "true";
      git(["fetch", "-q", "--no-tags", ...(shallow ? ["--depth=1"] : []), "origin", rev]);
    } catch {
      return null;
    }
    return source(rev);
  };
  const mine = of(sha);
  if (mine === null) return false;
  const theirs = of(head);
  return theirs !== null && theirs === mine;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, head, sha] = process.argv.slice(2);
  if (cmd !== "same-source" || !SHA.test(head ?? "") || !SHA.test(sha ?? "")) {
    console.error("usage: node scripts/master-newest.mjs same-source <head sha> <this run's sha>");
    process.exit(2);
  }
  process.exit(sameSourceAsHead({ root: process.cwd(), sha, head }) ? 0 : 1);
}
