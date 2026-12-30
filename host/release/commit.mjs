// The commit a dev release is built from, checked before anything is built (host-release.yml's commit job; plain Node,
// nothing installed, no secret):
//   node host/release/commit.mjs --commit SHA --repo OWNER/NAME --published URL [--older]
// (URL: dev's release folder; GH_TOKEN: only reads the repository and its runs)
// run in a checkout of master with its history. SHA is said in full, 40 characters: never a branch or a tag, which could
// move between the check and the build. Refused unless
// - it's on master's first-parent line: a state master itself has had, not a commit inside a branch that was merged;
// - master's own ci run for it (the push's, .github/workflows/ci.yml) is over and succeeded, all of it;
// - its release keys (host/src/release/key.ts) are master's, with which it's signed: its programs trust no other;
// - it isn't older than the commit the release dev has was built from, which would bring back what was repaired since
//   under a newer version. --older: the person says that this is meant.
// Then prints the commit, and gives it to the jobs after it as the output `sha`, and as `over` the version of the release
// dev has ("none": none yet), which this was checked against: publish.mjs refuses if dev has another one by then.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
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

/** The line of key.ts that has the release keys. */
const keysLine = (text) => /^export const PRODUCTION = .*$/m.exec(text)?.[0] ?? null;

export async function checkCommit({ commit, repo, line, keys, published, older = false, token = "", api = "https://api.github.com", fetcher = fetch }) {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`the commit must be said in full, 40 characters of 0-9 and a-f: ${JSON.stringify(commit)}`);
  const behind = line.findIndex((l) => l.startsWith(`${commit} `));
  if (behind < 0) throw new Error(`${commit} isn't on master's first-parent line`);
  const get = async (what, url, headers = {}) => {
    let res;
    try { res = await fetcher(url, { headers, signal: AbortSignal.timeout(60_000), redirect: "error" }); }
    catch (e) { throw new Error(`couldn't read ${what}: ${e?.message ?? e}`); }
    if (!res.ok && res.status !== 404) throw new Error(`couldn't read ${what}: HTTP ${res.status}`);
    return res;
  };
  const github = (what, path, accept) => get(what, `${api}/repos/${repo}/${path}`, { accept, ...(token ? { authorization: `Bearer ${token}` } : {}) });
  const res = await github(`${commit}'s ci run`, `actions/workflows/ci.yml/runs?head_sha=${commit}&branch=master&event=push&per_page=100`, "application/vnd.github+json");
  if (!res.ok) throw new Error(`couldn't read ${commit}'s ci run: HTTP ${res.status}`);
  // (each condition again on what came back: an answer to another question isn't taken for this one)
  const runs = ((await res.json()).workflow_runs ?? []).filter((r) => r.head_sha === commit && r.head_branch === "master" && r.event === "push" && r.path === CI);
  if (!runs.length) throw new Error(`master has no ci run for ${commit}`);
  // (a run started again keeps its place, and has its newest attempt's result)
  const bad = runs.find((r) => r.status !== "completed" || r.conclusion !== "success");
  if (bad) throw new Error(`master's ci run for ${commit} ${bad.status === "completed" ? `ended with ${bad.conclusion}` : `isn't over (${bad.status})`}: ${bad.html_url}`);
  const file = await github(`${commit}'s release keys`, `contents/host/src/release/key.ts?ref=${commit}`, "application/vnd.github.raw+json");
  const its = file.ok ? keysLine(await file.text()) : null, ours = keysLine(keys);
  if (!its || !ours) throw new Error(`couldn't read ${its ? "master" : commit}'s release keys (host/src/release/key.ts PRODUCTION)`);
  if (its !== ours) throw new Error(`${commit} has other release keys than master: its programs wouldn't trust what's signed now`);
  // (its signature isn't checked: as in manifest.ts, this is only about the order)
  const there = await get("the release dev has", `${published.replace(/\/+$/, "")}/manifest.json`);
  let last = null;
  if (there.ok) {
    const m = await there.json().catch(() => null);
    if (m?.format !== "sagebrush-host-release" || m.channel !== "dev" || !/^\d{1,6}\.\d{1,6}\.\d{1,15}$/.test(m.version)) throw new Error("couldn't read the release dev has: its manifest.json isn't one of dev's");
    last = { version: m.version, commit: m.commit ?? null };
    const at = last.commit === null ? -1 : line.findIndex((l) => l.startsWith(`${last.commit} `));
    // (one from before manifests named their commit can't be compared)
    if (last.commit !== null && !older && (at < 0 || behind > at)) throw new Error(at < 0 ? `the release dev has, ${last.version}, was built from ${last.commit}, which isn't on master's first-parent line: say "older" if this one may be built all the same` : `${commit} is older than ${last.commit}, which the release dev has, ${last.version}, was built from: what was repaired since would come back. Say "older" if that's meant`);
  }
  return { sha: commit, title: line[behind].slice(41), behind, run: runs[0].html_url, last };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { values: v } = parseArgs({ options: { commit: { type: "string", default: "" }, repo: { type: "string", default: "" }, published: { type: "string", default: "" }, older: { type: "boolean", default: false } } });
    if (!/^[\w.-]+\/[\w.-]+$/.test(v.repo)) throw new Error("--repo OWNER/NAME");
    if (!/^https:\/\/\S+$/.test(v.published)) throw new Error("--published: dev's release folder, https://... (the repository variable HOST_RELEASE_BASE, and /dev)");
    const c = await checkCommit({ commit: v.commit, repo: v.repo, line: firstParents(), keys: readFileSync("host/src/release/key.ts", "utf8"), published: v.published, older: v.older, token: process.env.GH_TOKEN });
    const said = `builds ${c.sha} (${c.title}), ${c.behind ? `${c.behind} behind master's newest` : "master's newest"}; its ci run succeeded: ${c.run}. Dev has ${c.last ? `${c.last.version}, built from ${c.last.commit ?? "a commit its manifest doesn't name"}` : "no release yet"}${v.older ? "; an older commit was said to be meant" : ""}`;
    console.log(said);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${said}\n`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `sha=${c.sha}\nover=${c.last?.version ?? "none"}\n`);
  } catch (e) { console.error(`FAILED: ${e?.message ?? e}`); process.exit(1); }
}
