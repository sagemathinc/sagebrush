// The commit a dev release is built from, checked before anything is built (host-release.yml's commit job; plain Node,
// nothing installed, no secret):
//   node host/release/commit.mjs --commit SHA --repo OWNER/NAME     (GH_TOKEN: only reads the repository's runs)
// run in a checkout of master with its history. SHA is said in full, 40 characters: never a branch or a tag, which could
// move between the check and the build. Refused unless
// - it's on master's first-parent line: a state master itself has had, not a commit inside a branch that was merged;
// - master's own ci run for it (the push's, .github/workflows/ci.yml) is over and succeeded, all of it.
// Then prints the commit, and gives it to the jobs after it as the output `sha`.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const CI = ".github/workflows/ci.yml";

/** HEAD's first-parent line, newest first, as "sha title" lines. */
export function firstParents(cwd = ".") {
  const r = spawnSync("git", ["log", "--first-parent", "--format=%H %s", "HEAD"], { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`couldn't read master's history: ${r.stderr || r.error?.message}`);
  const shallow = spawnSync("git", ["rev-parse", "--is-shallow-repository"], { cwd, encoding: "utf8" });
  if (shallow.stdout?.trim() !== "false") throw new Error("this checkout doesn't have master's whole history");
  return r.stdout.trim().split("\n");
}

export async function checkCommit({ commit, repo, line, token = "", api = "https://api.github.com", fetcher = fetch }) {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`the commit must be said in full, 40 characters of 0-9 and a-f: ${JSON.stringify(commit)}`);
  const behind = line.findIndex((l) => l.startsWith(`${commit} `));
  if (behind < 0) throw new Error(`${commit} isn't on master's first-parent line`);
  const url = `${api}/repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${commit}&branch=master&event=push&per_page=100`;
  let res;
  try { res = await fetcher(url, { headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(60_000), redirect: "error" }); }
  catch (e) { throw new Error(`couldn't ask GitHub about ${commit}'s ci run: ${e?.message ?? e}`); }
  if (!res.ok) throw new Error(`couldn't ask GitHub about ${commit}'s ci run: HTTP ${res.status}`);
  // (each condition again on what came back: an answer to another question isn't taken for this one)
  const runs = ((await res.json()).workflow_runs ?? []).filter((r) => r.head_sha === commit && r.head_branch === "master" && r.event === "push" && r.path === CI);
  if (!runs.length) throw new Error(`master has no ci run for ${commit}`);
  // (a run started again keeps its place, and has its newest attempt's result)
  const bad = runs.find((r) => r.status !== "completed" || r.conclusion !== "success");
  if (bad) throw new Error(`master's ci run for ${commit} ${bad.status === "completed" ? `ended with ${bad.conclusion}` : `isn't over (${bad.status})`}: ${bad.html_url}`);
  return { sha: commit, title: line[behind].slice(41), behind, run: runs[0].html_url };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { values: v } = parseArgs({ options: { commit: { type: "string", default: "" }, repo: { type: "string", default: "" } } });
    if (!/^[\w.-]+\/[\w.-]+$/.test(v.repo)) throw new Error("--repo OWNER/NAME");
    const c = await checkCommit({ commit: v.commit, repo: v.repo, line: firstParents(), token: process.env.GH_TOKEN });
    const said = `builds ${c.sha} (${c.title}), ${c.behind ? `${c.behind} behind master's newest` : "master's newest"}; its ci run succeeded: ${c.run}`;
    console.log(said);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${said}\n`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `sha=${c.sha}\n`);
  } catch (e) { console.error(`FAILED: ${e?.message ?? e}`); process.exit(1); }
}
