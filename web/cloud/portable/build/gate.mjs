// Whether cloud-selfhost.yml builds a commit (its gate job, before the two builds): the release build
// (web/cloud/deploy/build-release.sh) refuses a commit whose wasm pins are pending, and a commit off master's
// first-parent line (no release n), and both are ordinary states, not breakage: under batch merging a master commit's
// pins land in the pin commit after it, and a pull request's branch may carry master as a second parent.  Those two
// exact refusals skip the builds with a notice; every other state builds, so any other failure stays red.  A push of
// master's pin commit (its diff only wasm/pins.json) builds when the packaging changed since the pin commit before it:
// the push that changed it was skipped, its pins pending, so this is the first pin-current commit of that change.
//   node web/cloud/portable/build/gate.mjs <checkout> <event>   -> one line of JSON: { build: bool, reason }
// (the checkout: a full clone, at the commit; event: push or pull_request; a dispatch never asks)
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { derive as deriveN } from "../../deploy/release-id.mjs";

// the paths whose change makes a push build (cloud-selfhost.yml's push paths, less wasm/pins.json itself)
export const PACKAGING = ["web/cloud/portable", "web/cloud/deploy/build-release.sh", ".github/workflows/cloud-selfhost.yml"];
export const OFF_LINE = /isn't on [0-9a-f]+'s first-parent line: not a master commit after the move$/;

export async function gate(repo, event, { pinsState, derive = deriveN } = {}) {
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
  const sha = git("rev-parse", "HEAD");
  try {
    derive(repo, sha);
  } catch (e) {
    if (OFF_LINE.test(e.message)) return { build: false, reason: `no release n: ${e.message} (merge master into the branch, or wait for it to land)` };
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
  if (event === "push" && git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", sha) === "wasm/pins.json") {
    const pins = git("log", "--format=%H", "-2", sha, "--", "wasm/pins.json").split("\n");
    if (pins.length < 2) return { build: true, reason: "a pin commit with no pin commit before it" };
    const changed = git("diff", "--name-only", pins[1], sha, "--", ...PACKAGING);
    return changed ? { build: true, reason: `the pin commit after a packaging change (${changed.split("\n").slice(0, 3).join(", ")})` } : { build: false, reason: "a pin commit, and the packaging is unchanged since the pin commit before it" };
  }
  return { build: true, reason: "the pins are this commit's own build" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [repo, event] = process.argv.slice(2);
  console.log(JSON.stringify(await gate(repo, event)));
}
