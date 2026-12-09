// Newest-wins for master's bot branches (pins/auto, core-api/auto), with each master push in a run of its own (#5763):
// two runs' writing jobs can now overlap, so each one checks that its commit is still master's head before it touches
// a pull request, and pushes its branch with a lease on the branch head it read at that check.  An older run that loses
// the race fails its push, finds it isn't master's head, and stops as superseded (a success); a newer run whose lease an
// older one moved reads the branch again and pushes again, so the newest commit's write is the one that stays.
//   masterHead(repo) -> master's head sha, or null when it can't be read (then a run proceeds, as master did before)
//   leasedPush({ git, branch, commit, lease, stillHead, tries }) -> "pushed" | "superseded" (throws past its tries)
import { execFileSync } from "node:child_process";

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

// stillHead() -> true | false | null; null (can't be read) counts as still the head, as on master before
export function leasedPush({ git, branch, commit, lease, stillHead, tries = 3 }) {
  for (let i = 1; ; i++) {
    try {
      git(["push", "-q", `--force-with-lease=refs/heads/${branch}:${lease}`, "origin", `${commit}:refs/heads/${branch}`]);
      return "pushed";
    } catch (e) {
      if (stillHead() === false) return "superseded";
      if (i >= tries) throw new Error(`${branch}: the leased push failed ${tries} times while this run's commit is still master's head (${String(e.stderr ?? e.message).trim().slice(0, 200)})`);
      lease = remoteHead(git, branch);
    }
  }
}
