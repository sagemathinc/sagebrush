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

// (the branch's head on origin: a sha, or "" when the branch doesn't exist, which is the lease "absent")
export function remoteHead(git, branch) {
  const sha = git(["ls-remote", "origin", `refs/heads/${branch}`]).split(/\s/)[0] ?? "";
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

// The base the bot branches' pull requests target (the `next` landing model, Dec 13 2026): LAND_BASE, which ci.yml
// sets from the repository variable (`vars.LAND_BASE || 'master'`).  Unset or "master": master, exactly as before, the
// pull request queued through the merge queue.  "next": the pull request goes to next, where the queue's merger lands
// it (next has no merge queue and no required checks, so it is opened but never queued), and master gets it only in a
// fast-forward to a green next snapshot.  The cut-over is setting the variable to next; the rollback is unsetting it.
// Any other value fails the job (a typo never opens a pull request into some other branch).
export function landBase(env = process.env) {
  const b = env.LAND_BASE ?? "";
  if (b === "" || b === "master") return "master";
  if (b === "next") return "next";
  throw new Error(`LAND_BASE is neither master nor next (${JSON.stringify(b)})`);
}

// The open pull requests from the bot branch `head` into `base` (gh's JSON list).  On next, when none is open there but
// exactly one from the branch is still open into master (opened before the cut-over), that one is retargeted to next
// (PATCH base) and returned, so the branch never has two pull requests.  On master: the one list read, as before.
export function openBotPulls({ gh, repo, head, base }) {
  const owner = repo.split("/")[0];
  const list = (b) => gh(["api", `repos/${repo}/pulls?state=open&base=${b}&head=${owner}:${head}&per_page=10`]);
  const open = list(base);
  if (base === "master" || !Array.isArray(open) || open.length > 0) return open;
  const old = list("master");
  if (!Array.isArray(old) || old.length !== 1) return open;
  const moved = gh(["api", "-X", "PATCH", `repos/${repo}/pulls/${old[0].number}`, "-f", `base=${base}`]);
  if (!moved || moved.base?.ref !== base) throw new Error(`${head}: pull request #${old[0].number} into master couldn't be retargeted to ${base}`);
  return [moved];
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
