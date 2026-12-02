#!/usr/bin/env node
// The nightly full run failed (ci.yml's nightly-report job): say so in one issue per night, so a failure the merge
// queue's affected-only runs can't see (they run only what each group's changes select, since Dec 1 2026) is seen the
// next morning.  The issue is named by the run's own UTC creation date, so a rerun after midnight still finds it (Codex
// on #3313); when one by that name is open already (a rerun failed again), it gets a comment instead.  The body lists the run and its failed or cancelled jobs, by name only.
//   report({ env, fetch, today }) -> { action: "opened" | "commented", number }   (today: the run's date, read when unset)
//   node scripts/ci-nightly-issue.mjs   (env GH_TOKEN; GitHub's own GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_SERVER_URL, GITHUB_API_URL)
import { pathToFileURL } from "node:url";

export const titleFor = (day) => `Nightly full CI failed on master, ${day}`;
export const MAX_PAGES = 30;

export async function report({ env = process.env, fetch = globalThis.fetch, today } = {}) {
  const repo = env.GITHUB_REPOSITORY ?? "", run = env.GITHUB_RUN_ID ?? "";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error("no repository");
  if (!/^[0-9]+$/.test(run)) throw new Error("no run id");
  if (!env.GH_TOKEN) throw new Error("no token");
  const api = env.GITHUB_API_URL || "https://api.github.com", web = env.GITHUB_SERVER_URL || "https://github.com";
  const call = async (method, path, body) => {
    const r = await fetch(`${api}${path}`, {
      method,
      headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status < 200 || r.status > 299) throw new Error(`${method} ${path.split("?")[0]} answered ${r.status}`);
    return r.json();
  };
  if (today === undefined) {
    const r = await call("GET", `/repos/${repo}/actions/runs/${run}`);
    today = String(r?.created_at ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error("the run's date can't be read");
  }
  const jobs = [];
  for (let page = 1; page <= 10; page++) {
    const b = await call("GET", `/repos/${repo}/actions/runs/${run}/jobs?filter=latest&per_page=100&page=${page}`);
    const list = Array.isArray(b?.jobs) ? b.jobs : [];
    jobs.push(...list);
    if (list.length < 100) break;
  }
  const failed = jobs.filter((j) => j?.conclusion === "failure" || j?.conclusion === "cancelled" || j?.conclusion === "timed_out")
    .map((j) => `- ${String(j.name).replace(/[\r\n`]/g, " ").slice(0, 120)}: ${j.conclusion}`);
  const title = titleFor(today);
  const lines = [`The nightly full CI run on master failed: ${web}/${repo}/actions/runs/${run}`, "",
    failed.length ? "Failed or cancelled jobs:" : "No job reads failed; the run's summary check did not pass.", ...failed, "",
    "(windows-smoke doesn't gate a merge, by decision; it is reported here when it fails.)",
    "The merge queue runs only the jobs each group's changes select, so this run is the one that runs everything."];
  // (every page of open issues and pull requests, newest first, until the night's issue or the last page: a busy day
  // has more than 100 open; past MAX_PAGES the job fails rather than open a second issue)
  let same;
  for (let page = 1; ; page++) {
    if (page > MAX_PAGES) throw new Error(`more than ${MAX_PAGES * 100} open issues and pull requests: the night's issue wasn't looked for in all`);
    const open = await call("GET", `/repos/${repo}/issues?state=open&per_page=100&sort=created&direction=desc&page=${page}`);
    const list = Array.isArray(open) ? open : [];
    same = list.find((i) => i?.title === title && !i?.pull_request);
    if (same || list.length < 100) break;
  }
  if (same) {
    await call("POST", `/repos/${repo}/issues/${same.number}/comments`, { body: lines.join("\n") });
    return { action: "commented", number: same.number };
  }
  const made = await call("POST", `/repos/${repo}/issues`, { title, body: lines.join("\n") });
  return { action: "opened", number: made.number };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const r = await report();
  console.log(`nightly failure issue ${r.action}: #${r.number}`);
}
