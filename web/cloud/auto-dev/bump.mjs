// The one PR action a cycle decided (plan-auto-dev-deploy r2 §1.2-1.3, r3), done with the bump App's token.  It
// re-plans first, with the App's token and fresh reads, and acts only if the decision is still the one the plan job
// made (the same action, PR, head and target); anything else does nothing this cycle.  No PR code is checked out or
// run: PRs are read through the API, and the bump commit is made through the git data API.
//   applyDecision({ gh, planned, fresh, repo, runUrl, log }) -> what was done
//   node web/cloud/auto-dev/bump.mjs <decision.json> <core-clone> <cloud-clone>
//     (env BUMP_APP_ID, BUMP_APP_KEY, REPO, BUMP_APP_LOGIN, RUN_URL; the key only here, the token minted in-process)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "./github.mjs";
import { appToken } from "./app-token.mjs";
import { planBumpCycle, gitOps } from "./bump-plan.mjs";
import { BLOCKED } from "./merge-predicate.mjs";
import { RELEASES } from "./releases.mjs";

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const prKey = (p) => p && { number: p.number, head: p.head, action: p.action };
const bumpKey = (b) => b && { target: b.target, base: b.base, branch: b.branch, n: b.n, releases: b.releases };
// (a label's name is at most 50 characters, or GitHub answers 422: the slug fits after BLOCKED's prefix.  #212's
// "auto-blocked:no-valid-selection-to-merge-against-ci-a", 53, failed every cycle, Nov 23 2026)
export const LABEL_MAX = 50;
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, LABEL_MAX - BLOCKED.length).replace(/^-+|-+$/g, "") || "refused";

export async function applyDecision({ gh, planned, fresh, repo, runUrl = "", log = console.log }) {
  if (!same(prKey(planned.pr), prKey(fresh.pr)) || !same(bumpKey(planned.bump), bumpKey(fresh.bump))) {
    log("the decision changed since the plan job: nothing done this cycle");
    return "changed";
  }
  const done = [];
  const must = async (method, path, body, want) => {
    const r = await gh.send(method, path, body);
    if (!want.includes(r.status)) throw new Error(`${method} ${path.split("?")[0]}: ${r.status}`);
    return r.data;
  };
  const comment = (n, text) => must("POST", `/repos/${repo}/issues/${n}/comments`, { body: `${text}\n\n(automatic: ${runUrl})` }, [201]);
  const p = fresh.pr;
  if (p) {
    if (p.action === "merge") {
      await comment(p.number, ["Every condition holds and the automatic merge is on (scripts/auto-dev.config.json), so this merges:", "- opened by the bump App; this repository; branch auto/core-<core8>-<main8>, matching main and core.lock", "- exactly core.lock and web/cloud/sync/releases.json changed: core.lock is the selected commit, and the registry is main's with exactly its one entry appended; base main; the bump commit's only parent is main's head now", "- the selected commit descends from main's core.lock, and no protected path changed (web/cloud/site, files, sync, lti, share)", "- EVERY ci run at the head: completed, success, attempt 1; their attempt-1 jobs cloud and cloud-lti success", "- no hold or auto-blocked label"].join("\n"));
      const title = `Merge PR #${p.number}: core.lock -> core ${p.lockAtHead.slice(0, 8)} (automatic)`;
      await must("PUT", `/repos/${repo}/pulls/${p.number}/merge`, { sha: p.head, merge_method: "merge", commit_title: title, commit_message: "" }, [200]);
      done.push(`merged #${p.number}`);
    } else if (p.action === "close" || p.action === "supersede") {
      await comment(p.number, `Closed: ${p.reasons.join("; ")}. A fresh bump follows.`);
      await must("PATCH", `/repos/${repo}/pulls/${p.number}`, { state: "closed" }, [200]);
      await must("DELETE", `/repos/${repo}/git/refs/heads/${p.branch}`, undefined, [204, 422]);
      done.push(`closed #${p.number}`);
    } else if (p.action === "block") {
      const label = p.label ?? BLOCKED + slug(p.reasons[0]);
      await must("POST", `/repos/${repo}/issues/${p.number}/labels`, { labels: [label] }, [200]);
      await comment(p.number, `Not merged, and left for a person:\n${p.reasons.map((r) => `- ${r}`).join("\n")}`);
      done.push(`blocked #${p.number}`);
    }
  }
  const b = fresh.bump;
  if (b) {
    // (exactly two files: core.lock, and web/cloud/sync/releases.json with its one entry appended, as the plan made it)
    if (!Number.isSafeInteger(b.n) || typeof b.releases !== "string") throw new Error("the bump has no release entry");
    const lockBlob = await must("POST", `/repos/${repo}/git/blobs`, { content: `${b.target}\n`, encoding: "utf-8" }, [201]);
    const regBlob = await must("POST", `/repos/${repo}/git/blobs`, { content: b.releases, encoding: "utf-8" }, [201]);
    const baseCommit = await must("GET", `/repos/${repo}/git/commits/${b.base}`, undefined, [200]);
    const tree = await must("POST", `/repos/${repo}/git/trees`, { base_tree: baseCommit.tree.sha, tree: [{ path: "core.lock", mode: "100644", type: "blob", sha: lockBlob.sha }, { path: RELEASES, mode: "100644", type: "blob", sha: regBlob.sha }] }, [201]);
    const title = `core.lock -> core ${b.target.slice(0, 8)}, release n${b.n} (automatic)`;
    const commit = await must("POST", `/repos/${repo}/git/commits`, { message: title, tree: tree.sha, parents: [b.base] }, [201]);
    await must("POST", `/repos/${repo}/git/refs`, { ref: `refs/heads/${b.branch}`, sha: commit.sha }, [201]);
    const pr = await must("POST", `/repos/${repo}/pulls`, { title, head: b.branch, base: "main", body: b.body, draft: false }, [201]);
    done.push(`opened #${pr.number} for core ${b.target.slice(0, 8)}`);
  }
  log(done.length ? done.join("; ") : "nothing to do");
  return done.join("; ");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [decisionFile, coreDir, cloudDir] = process.argv.slice(2);
  const e = process.env;
  try {
    for (const k of ["BUMP_APP_ID", "BUMP_APP_KEY", "REPO", "BUMP_APP_LOGIN"]) if (!e[k]) throw new Error(`${k} isn't set`);
    const planned = JSON.parse(readFileSync(decisionFile, "utf8"));
    const [owner, name] = e.REPO.split("/");
    const token = await appToken({ appId: e.BUMP_APP_ID, key: e.BUMP_APP_KEY, owner, repo: name });
    // (masked at once: GitHub then hides the token in this job's log, should anything ever print it)
    if (e.GITHUB_ACTIONS === "true") process.stdout.write(`::add-mask::${token}\n`);
    const gh = makeGitHub({ token });
    // (no deploy part: the App's token reads no deployments, and bump compares and acts on the pr and bump parts only)
    const fresh = await planBumpCycle({ gh, core: gitOps(coreDir), cloud: gitOps(cloudDir), repo: e.REPO, app: e.BUMP_APP_LOGIN });
    await applyDecision({ gh, planned, fresh, repo: e.REPO, runUrl: e.RUN_URL ?? "" });
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}
