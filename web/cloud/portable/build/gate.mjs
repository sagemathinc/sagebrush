// Whether cloud-selfhost.yml builds a commit (its gate job, before the two builds): the release build
// (web/cloud/deploy/build-release.sh) refuses a commit whose wasm pins are pending, and a commit off master's
// first-parent line (no release n), and both are ordinary states, not breakage: under batch merging a master commit's
// pins land in the pin commit after it, and a pull request's branch may carry master as a second parent.  Those two
// exact refusals skip the builds with a notice; every other state builds, so any other failure stays red.  A push of
// master's pin commit (its first-parent diff only wasm/pins.json) builds when the packaging changed since the last
// pin-current commit before it: a packaging push whose pins were pending was skipped, so this is the first
// pin-current commit of that change (a stale pin in between, itself pending, doesn't count).
//   node web/cloud/portable/build/gate.mjs <checkout> <event> <out.json>   -> writes { build: bool, reason }
// (the checkout: a full clone, at the commit; event: push or pull_request; a dispatch never asks.  The answer goes to
// a file, never stdout, so nothing else a module prints can be read as it)
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { derive as deriveN } from "../../deploy/release-id.mjs";
import { gitOps } from "../../auto-dev/git.mjs";
import { pinsStateAt } from "../../auto-dev/pins.mjs";

// the paths whose change makes a push build (cloud-selfhost.yml's push paths, less wasm/pins.json itself)
export const PACKAGING = ["web/cloud/portable", "web/cloud/deploy/build-release.sh", ".github/workflows/cloud-selfhost.yml"];
// (release-id.mjs derive's own message for a commit off master's first-parent line, whole: any other wording builds)
export const OFF_LINE = /^[0-9a-f]{12} isn't on [0-9a-f]{12}'s first-parent line: not a master commit after the move$/;
// (how far back a pin commit looks for the last pin-current commit; none found: it builds)
export const LOOKBACK = 200;

export async function gate(repo, event, { pinsState, derive = deriveN, stateAt = pinsStateAt } = {}) {
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
  const sha = git("rev-parse", "HEAD");
  try {
    derive(repo, sha);
  } catch (e) {
    if (OFF_LINE.test(e.message)) return { build: false, reason: `no release n: ${e.message} (a merge of master into the branch doesn't put it on master's line: rebase it onto master, or wait for it to land)` };
    return { build: true, reason: `the release n can't be read (${e.message}): the build says why` };
  }
  let state;
  try {
    pinsState ??= (await import(pathToFileURL(join(repo, "scripts", "wasm-modules.mjs")).href)).pinsState;
    state = pinsState(repo);
  } catch (e) {
    return { build: true, reason: `the pins' state can't be read (${e.message}): the build says why` };
  }
  if (state === "pending") return { build: false, reason: `the wasm pins at ${sha.slice(0, 8)} are pending (another source's build): its pin commit builds it` };
  if (state !== "current") return { build: true, reason: `the pins' state is ${JSON.stringify(state)}: the build says why` };
  // (a pin commit: its first-parent diff, so a merge commit reads the same as a squash)
  let parent = "";
  try { parent = git("rev-parse", "--verify", "--quiet", `${sha}^1`); } catch {}
  if (event === "push" && parent && git("diff", "--name-only", parent, sha) === "wasm/pins.json") {
    const ops = gitOps(repo);
    const prior = ops.firstParents(parent, LOOKBACK).find((c) => stateAt(ops, c).state === "current");
    if (!prior) return { build: true, reason: `a pin commit with no pin-current commit in the ${LOOKBACK} before it` };
    const changed = git("diff", "--name-only", prior, sha, "--", ...PACKAGING);
    return changed
      ? { build: true, reason: `the first pin-current commit after a packaging change (${changed.split("\n").slice(0, 3).join(", ")})` }
      : { build: false, reason: `a pin commit, and the packaging is unchanged since ${prior.slice(0, 8)}, the last pin-current commit` };
  }
  return { build: true, reason: "the pins are this commit's own build" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [repo, event, out] = process.argv.slice(2);
  if (!repo || !event || !out) {
    console.error("usage: gate.mjs <checkout> <event> <out.json>");
    process.exit(2);
  }
  writeFileSync(out, JSON.stringify(await gate(repo, event)) + "\n");
}
