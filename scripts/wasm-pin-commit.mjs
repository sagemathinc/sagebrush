#!/usr/bin/env node
// Master's pin (design/wasm-artifacts.md section 13): after a push to master whose pins are pending (they record
// another source than this commit's), CI's wasm-pins job commits wasm/pins.json for this run's build and sends it
// through the merge queue as a pull request, so that master's pins are again its own source's build.  Master moves only
// through the queue: a direct push would reset every queued group (Nov 29 2026: one pin threw away 76 min of the head
// group's CI).  A pull request never carries a pin otherwise.
//
//   node scripts/wasm-pin-commit.mjs <artifact dir>
//
// Checks, in order, each a refusal naming what failed:
//   - this is a push to master (GITHUB_EVENT_NAME push, GITHUB_REF refs/heads/master), and the checkout is that commit;
//   - master's head has this commit's wasm source (scripts/master-newest.mjs sameSourceAsHead, Dec 9 2026: not only
//     this very commit, as before, when no run was still the head after master's one to two hours of CI); else
//     superseded (a success: the head's source is another build, and its run pins), as again before the older pin is
//     dequeued and when the leased push of pins/auto fails.  A head that can't be read proceeds, as master did;
//   - the artifact is this run's (wasm-artifact.mjs's readArtifact: this run id and commit, five modules matching it);
//   - the pins don't already record this source with this build (then there is nothing to commit);
//   - the pins don't record this source with other bytes (the build isn't reproducible: a person must look);
//   - master's head doesn't already record this source with this build (then a pin landed since this commit: nothing
//     to commit, so a run of an older commit with the same source doesn't open a second pin pull request);
//   - the commit changes exactly wasm/pins.json, and its parent is this run's commit.
// Then, on the one branch the pin uses (PIN_BRANCH, written only by the pins App) and at most one pull request from it:
//   - the open pin pull request already has this commit's pins, proposes exactly wasm/pins.json (its file list), and
//     its base has this commit's wasm/pins.json: nothing to do (or, if it isn't queued, queued as that head); one
//     proposing anything more, or cut before master's pins last changed (it conflicts with master), is replaced as an
//     older pin is;
//   - an older pin (other pins), proposing exactly wasm/pins.json, on master's current wasm/pins.json, that is in the
//     merge queue and not reported UNMERGEABLE there: left there to land.  It
//     is pending once it lands, not wrong (below); the run after its landing pins this source.  Dequeuing it would
//     rebuild every group behind it, and its replacement would wait out its checks at the back of the queue: about a
//     quarter of merges change the source, so a pin replaced at each one rarely landed (#4603);
//   - otherwise, in this order: an older pin's entry is dequeued (a refusal because it is already in a group is fine:
//     the next step drops it from the queue anyway), its auto-merge is turned off, the branch is force-updated to this
//     pin commit and read back, the pull request opened (or its text updated), and auto-merge turned on with
//     expectedHeadOid = this pin commit, so the queue takes exactly the commit checked here, once its checks pass.
// Any other failure fails the job, and nothing is queued unchecked.  A pin that lands after master's source moved on is
// pending, not wrong (the queue's own run builds and checks it, scripts/ci-paths.mjs pin_group); the next push to
// master pins again.  wasm-publish published these modules first (the job needs it), so the pin never names
// unpublished bytes.
import { execFileSync } from "node:child_process";
import { leasedPush, masterHead, remoteHead, sameSourceAsHead } from "./master-newest.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readArtifact } from "./wasm-artifact.mjs";
import { MODULES, ROOT, formatPins, parsePins, pinsPath, sourceOf, readPins } from "./wasm-modules.mjs";

export const PIN_BRANCH = "pins/auto";

const realGit = (root) => (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
// (gh, with the App's token in GH_TOKEN: its JSON answer)
const realGh = (args) => JSON.parse(execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) || "null");
const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// (GitHub reads a just-pushed branch's old head for a few seconds: auto-merge with the new head's oid is refused meanwhile)
export const STALE_HEAD = /expected head oid does not match/i;
export const ENQUEUE_TRIES = 6, ENQUEUE_WAIT_MS = 5000;

// Returns { action: "queued" | "current" | "waiting" | "superseded", lines }; throws on any refusal.  (`git`, `gh`,
// `master`, `sameSource`: the runners, a test's stand-ins)
export function pinCommit(dir, { root = ROOT, env = process.env, git = realGit(root), gh = realGh, master = gh === realGh ? masterHead : () => null, sameSource = sameSourceAsHead, sleep = sleepMs } = {}) {
  if (env.GITHUB_EVENT_NAME !== "push" || env.GITHUB_REF !== "refs/heads/master") throw new Error(`wasm-pin-commit: only on a push to master (this run: ${env.GITHUB_EVENT_NAME ?? "?"} ${env.GITHUB_REF ?? "?"})`);
  const sha = env.GITHUB_SHA ?? "";
  if (!/^[0-9a-f]{40}$/.test(sha) || git(["rev-parse", "HEAD"]) !== sha) throw new Error(`wasm-pin-commit: the checkout isn't this run's commit ${sha}`);
  const repo = env.GITHUB_REPOSITORY ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`wasm-pin-commit: GITHUB_REPOSITORY isn't owner/name (${repo})`);
  if (git(["status", "--porcelain", "--untracked-files=no"])) throw new Error("wasm-pin-commit: the checkout has uncommitted changes");
  // (master's head still this commit's wasm source? An older run whose source the head no longer has touches nothing:
  // the newer run's job pins.  The same source is the same build, so a head that differs only outside SOURCE_PATHS
  // (any other merge, or a pin commit: wasm/pins.json isn't in SOURCE_PATHS) keeps this run newest (scripts/master-newest.mjs,
  // Dec 9 2026).  null: the head can't be read, which counts as newest.  The branch head read now is the lease its push
  // holds (#5763))
  const sameAsHead = (h) => sameSource({ root, git, sha, head: h });
  const stillHead = () => { const h = master(repo); return h === null ? null : sameAsHead(h); };
  const head0 = master(repo);
  if (head0 !== null && !sameAsHead(head0)) return { action: "superseded", lines: [`master's head ${head0.slice(0, 12)} has another wasm source than ${sha.slice(0, 12)}: the newer push's run writes ${PIN_BRANCH}, superseded`] };
  const lease = remoteHead(git, PIN_BRANCH);
  const { manifest } = readArtifact(dir, { env });
  const source = sourceOf(root);
  if (!source) throw new Error("wasm-pin-commit: this commit's source can't be read");
  // (pending pins may omit a module new in MODULES, readPins: then they aren't this build, and the commit writes every one)
  const { pins, recorded } = readPins(root, { source });
  const same = MODULES.every((n) => pins[n] !== undefined && pins[n].sha256 === manifest.modules[n].sha256 && pins[n].bytes === manifest.modules[n].bytes);
  const complete = MODULES.every((n) => pins[n] !== undefined);
  if (recorded === source && same) return { action: "current", lines: ["wasm/pins.json already records this source's build: nothing to commit"] };
  // (pins of this source that omit a module just added: the ones they have are still held to this build (a
  // review of #16163); only the omitted ones are new)
  const differ = MODULES.filter((n) => pins[n] !== undefined && (pins[n].sha256 !== manifest.modules[n].sha256 || pins[n].bytes !== manifest.modules[n].bytes));
  if (recorded === source && !complete && differ.length) throw new Error(`wasm-pin-commit: wasm/pins.json records this source with other bytes than this run's build for ${differ.join(", ")} (it omits ${MODULES.filter((n) => pins[n] === undefined).join(", ")}): the build isn't reproducible, or the pins were edited by hand (not committed over; look)`);
  if (recorded === source && complete) throw new Error("wasm-pin-commit: wasm/pins.json records this source with other bytes than this run's build: the build isn't reproducible, or the pins were edited by hand (not committed over; look)");
  // (master's head, of this source (above), already pins this build: a pin landed after this commit, and another one
  // would be a second pull request proposing nothing new.  Its pins as committed there, read only when they parse)
  if (head0 !== null && head0 !== sha) {
    let headPins = null, headSource = null;
    try {
      const text = git(["show", `${head0}:wasm/pins.json`]);
      headPins = parsePins(text);
      headSource = JSON.parse(text).source ?? null;
    } catch {
      // (unreadable there: go on, the pull request checks below decide)
    }
    if (headPins !== null && headSource === source && MODULES.every((n) => headPins[n] !== undefined && headPins[n].sha256 === manifest.modules[n].sha256 && headPins[n].bytes === manifest.modules[n].bytes)) return { action: "current", lines: [`master's head ${head0.slice(0, 12)} already records this source's build: nothing to commit`] };
  }
  writeFileSync(pinsPath(root), formatPins(manifest.modules, source));
  const changed = git(["diff", "--name-only"]);
  if (changed !== "wasm/pins.json") throw new Error(`wasm-pin-commit: the change isn't exactly wasm/pins.json: ${changed.split("\n").join(", ")}`);
  const title = `wasm/pins.json: the build of ${sha.slice(0, 12)} (CI run ${env.GITHUB_RUN_ID ?? "?"})`;
  git(["commit", "-q", "-m", title, "--", "wasm/pins.json"]);
  if (git(["rev-parse", "HEAD^"]) !== sha) throw new Error("wasm-pin-commit: the pin commit's parent isn't this run's commit");
  const files = git(["diff", "--name-only", "HEAD^", "HEAD"]);
  if (files !== "wasm/pins.json") throw new Error(`wasm-pin-commit: the pin commit changes ${files.split("\n").join(", ")}, not only wasm/pins.json`);
  const pin = git(["rev-parse", "HEAD"]);
  const pinsBlob = git(["rev-parse", "HEAD:wasm/pins.json"]);
  const lines = [`pin commit ${pin} on ${sha}:`, readFileSync(pinsPath(root), "utf8").trimEnd()];

  // (queued once its checks pass, as exactly `oid` (fails closed: an error fails the job))
  // (a refusal because GitHub still reads the branch's old head is tried again, ENQUEUE_TRIES times in all, ENQUEUE_WAIT_MS
  // apart; any other refusal, or the last, fails the job: on Dec 6 one such refusal right after the force-update failed it)
  const enqueue = (pr, oid) => {
    for (let k = 1; ; k++) {
      try {
        gh(["api", "graphql", "-f", "query=mutation($id: ID!, $oid: GitObjectID!) { enablePullRequestAutoMerge(input: {pullRequestId: $id, expectedHeadOid: $oid}) { clientMutationId } }", "-f", `id=${pr.node_id}`, "-f", `oid=${oid}`]);
        return;
      } catch (e) {
        const why = String(e.stderr ?? e.message).trim();
        if (k < ENQUEUE_TRIES && STALE_HEAD.test(why)) {
          sleep(ENQUEUE_WAIT_MS);
          continue;
        }
        throw new Error(`wasm-pin-commit: pull request #${pr.number} at ${oid} couldn't be queued: ${why.slice(0, 300)}`);
      }
    }
  };
  // (the pull request's queue state: whether it is in the queue, and whether auto-merge is on; one GraphQL read, which
  // must answer)
  const queueState = (pr) => {
    const r = gh(["api", "graphql", "-f", "query=query($id: ID!) { node(id: $id) { ... on PullRequest { autoMergeRequest { enabledAt } mergeQueueEntry { state } } } }", "-f", `id=${pr.node_id}`]);
    const n = r?.data?.node;
    if (n === undefined || n === null || typeof n !== "object") throw new Error(`wasm-pin-commit: pull request #${pr.number}'s queue state can't be read`);
    return { inQueue: n.mergeQueueEntry != null, state: n.mergeQueueEntry?.state ?? null, autoMerge: n.autoMergeRequest != null };
  };
  const queuedOrPending = (pr) => {
    const q = queueState(pr);
    return q.inQueue || q.autoMerge;
  };
  // the open pin pull request, if any: at most one
  const owner = repo.split("/")[0];
  const open = gh(["api", `repos/${repo}/pulls?state=open&base=master&head=${owner}:${PIN_BRANCH}&per_page=10`]);
  if (!Array.isArray(open)) throw new Error("wasm-pin-commit: the pin pull request list can't be read");
  if (open.length > 1) throw new Error(`wasm-pin-commit: ${open.length} open pull requests from ${PIN_BRANCH} (at most one: look)`);
  let pr = open[0] ?? null;
  if (pr !== null) {
    const head = pr.head?.sha;
    if (!/^[0-9a-f]{40}$/.test(head ?? "")) throw new Error("wasm-pin-commit: the pin pull request's head can't be read");
    // (--depth=1 only in a shallow checkout, as CI's is: in a full one it would make the repository shallow)
    // (depth 2: its parent too, the base whose wasm/pins.json is compared below)
    git(["fetch", "-q", ...(git(["rev-parse", "--is-shallow-repository"]) === "true" ? ["--depth=2"] : []), "origin", head]);
    // (these pins already, and what the pull request proposes, its whole diff from its merge base as GitHub lists it,
    // is exactly wasm/pins.json: anything more there, a writer's push to the branch, even under a pins-only last
    // commit, is replaced by this pin commit below, never queued as the pin)
    const files = gh(["api", `repos/${repo}/pulls/${pr.number}/files?per_page=100`]);
    const pinsOnly = Array.isArray(files) && files.length === 1 && files[0]?.filename === "wasm/pins.json" && files[0]?.status === "modified";
    // (and its base has this commit's wasm/pins.json: else master's pins moved since it was cut, as when an older pin
    // lands after it, so it conflicts with master, gets no checks and is never queued; then it is replaced as an older
    // pin is, never left as "already has this build's pins" while master's source stays the same, #3596)
    // (a parent without wasm/pins.json, or no parent, reads as a different base: replaced, never a job that fails at every
    // run on that branch: Codex on #4604)
    const blobAt = (rev) => { try { return git(["rev-parse", `${rev}:wasm/pins.json`]); } catch { return null; } };
    // (and only for a pull request of one commit: then that commit's parent is its merge base with master; a longer
    // branch can end on a parent with master's pins and still conflict with master (A to B to C there, A to B on
    // master): Codex on #4604.  The count is GitHub's, so a shallow checkout needs no more history)
    const one = gh(["api", `repos/${repo}/pulls/${pr.number}`])?.commits === 1;
    const baseSame = one && blobAt(`${head}^`) !== null && blobAt(`${head}^`) === blobAt(sha);
    if (pinsOnly && baseSame && git(["rev-parse", `${head}:wasm/pins.json`]) === pinsBlob) {
      // (these pins already: queued, or waiting for their checks with auto-merge on; else queued now, as that head,
      // so a run whose queueing failed is completed by the next one)
      if (queuedOrPending(pr)) return { action: "current", lines: [`pull request #${pr.number} already has this build's pins (${head.slice(0, 12)}), queued: nothing to do`] };
      enqueue(pr, head);
      return { action: "queued", lines: [`pull request #${pr.number} had this build's pins (${head.slice(0, 12)}) but wasn't queued: queued now`] };
    }
    // (an older pin, exactly wasm/pins.json, already in the merge queue: left to land (header, #4603); not one cut before
    // master's pins last changed, which conflicts with master, nor one the queue already calls UNMERGEABLE: those are
    // replaced (Codex on #4604))
    const q = pinsOnly && baseSame ? queueState(pr) : null;
    if (q?.inQueue && q.state !== "UNMERGEABLE") return { action: "waiting", lines: [`pull request #${pr.number}'s older pin (${head.slice(0, 12)}) is in the merge queue: left to land; the run after it lands pins this source`] };
    // (an older pin: out of the queue first; already in a group, the force-update below drops it)
    if (stillHead() === false) return { action: "superseded", lines: [...lines, `master's head has another wasm source than ${sha.slice(0, 12)}: the newer push's run replaces the pull request, superseded`] };
    try {
      gh(["api", "graphql", "-f", "query=mutation($id: ID!) { dequeuePullRequest(input: {id: $id}) { clientMutationId } }", "-f", `id=${pr.node_id}`]);
      lines.push(`dequeued #${pr.number}'s older pin`);
    } catch (e) {
      lines.push(`#${pr.number}'s older pin not dequeued (${String(e.stderr ?? e.message).trim().slice(0, 200)}): the force-update drops it`);
    }
    try {
      gh(["api", "graphql", "-f", "query=mutation($id: ID!) { disablePullRequestAutoMerge(input: {pullRequestId: $id}) { clientMutationId } }", "-f", `id=${pr.node_id}`]);
    } catch {
      // (not enabled: nothing to turn off)
    }
  }
  // the branch: this pin commit, read back
  if (leasedPush({ git, branch: PIN_BRANCH, commit: pin, lease, stillHead }) === "superseded") return { action: "superseded", lines: [...lines, `${PIN_BRANCH} moved and master's head has another wasm source than ${sha.slice(0, 12)}: the newer run's write stays, superseded`] };
  const remote = git(["ls-remote", "origin", `refs/heads/${PIN_BRANCH}`]).split(/\s/)[0];
  if (remote !== pin) throw new Error(`wasm-pin-commit: ${PIN_BRANCH} reads ${remote || "nothing"} after the push, not the pin commit ${pin}`);
  const body = `${title}\n\nThe wasm-pins job's pin: exactly wasm/pins.json, recording source ${source} and this run's published build (design/wasm-artifacts.md section 13). The merge queue's run builds the modules again and checks them against these pins.`;
  pr = pr === null
    ? gh(["api", "-X", "POST", `repos/${repo}/pulls`, "-f", `head=${PIN_BRANCH}`, "-f", "base=master", "-f", `title=${title}`, "-f", `body=${body}`])
    : gh(["api", "-X", "PATCH", `repos/${repo}/pulls/${pr.number}`, "-f", `title=${title}`, "-f", `body=${body}`]);
  if (!pr || typeof pr.node_id !== "string" || typeof pr.number !== "number") throw new Error("wasm-pin-commit: the pin pull request can't be opened");
  enqueue(pr, pin);
  lines.push(`pull request #${pr.number}: ${PIN_BRANCH} at ${pin}, queued when its checks pass`);
  return { action: "queued", lines };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("usage: node scripts/wasm-pin-commit.mjs <artifact dir>");
    process.exit(2);
  }
  try {
    const r = pinCommit(dir);
    for (const l of r.lines) console.log(l);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
