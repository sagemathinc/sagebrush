#!/usr/bin/env node
// GitHub's own job durations for the pretest shard plan (ci/pretest/controller.mjs planShards): the median minutes of
// each ci.yml job's runs (one per matrix combination), from the last WINDOW successful ci.yml runs on any event, written
// to ci/pretest/durations.json with the window it came from, and each job's timeout in this checkout's ci.yml (the
// largest of the short and long tiers' plans), so planShards can tell a job whose timeout a later PR raised.  Refreshed
// by running this from an up-to-date master, never edited by hand (@sagebrush, Dec 8).  Needs gh, signed in (the Actions API's job lists).
//
//   node scripts/pretest-durations.mjs [--window 40] [--out ci/pretest/durations.json]
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const REPO = "sagemathinc/sagebrush";
export const WINDOW = 40;

// A job's name without its matrix suffix: "node-tests (3)" -> "node-tests"
export const baseName = (name) => String(name).replace(/ \(.*\)$/, "");
const median = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// From the window's runs ([{id, created_at, jobs: [{name, conclusion, started_at, completed_at}]}]) -> durations.json's
// object.  Only a job that succeeded, with both times, counts (a skipped job takes no time and says nothing).
// timeouts: {job: minutes} the medians were recorded under (planTimeouts).
export function durations(runs, { window = WINDOW, now = () => new Date(), timeouts = {} } = {}) {
  const by = new Map();
  for (const r of runs) {
    for (const j of r.jobs ?? []) {
      if (j.conclusion !== "success" || !j.started_at || !j.completed_at) continue;
      const s = (Date.parse(j.completed_at) - Date.parse(j.started_at)) / 1000;
      if (!Number.isFinite(s) || s < 0) continue;
      const n = baseName(j.name);
      if (!by.has(n)) by.set(n, []);
      by.get(n).push(s);
    }
  }
  const minutes = {}, samples = {};
  for (const n of [...by.keys()].sort()) {
    minutes[n] = Math.round((median(by.get(n)) / 60) * 10) / 10;
    samples[n] = by.get(n).length;
  }
  const created = runs.map((r) => r.created_at).filter(Boolean).sort();
  return {
    v: 1,
    generated_at: now().toISOString(),
    source: `the last ${window} successful ci.yml runs of ${REPO}, any event: each job's median minutes per run (matrix combination)`,
    window: { runs: runs.length, first: created[0] ?? null, last: created.at(-1) ?? null, run_ids: runs.map((r) => r.id) },
    minutes, samples,
    timeout_minutes: Object.fromEntries(Object.keys(timeouts).sort().map((n) => [n, timeouts[n]])),
  };
}

// Each job's timeout in the given ci-local.py --list-json plans: the largest, for a job in more than one (a tier may give
// it a longer one).  -> {job: minutes}
export function planTimeouts(plans) {
  const t = {};
  for (const p of plans) for (const j of p.jobs ?? []) if (Number.isFinite(j.timeout_minutes)) t[j.name] = Math.max(t[j.name] ?? 0, j.timeout_minutes);
  return t;
}

// The window: the newest `window` successful runs whose job lists GitHub serves, read page by page (list(page) -> runs,
// newest first) for as many pages as it takes (at most 10); a run whose job list fails three times (a 502) is passed
// over for the next one and named in unread.  -> {runs, unread}
export function readWindow({ list, jobs, retry = () => {}, window = WINDOW }) {
  const runs = [], unread = [], seen = new Set();
  for (let page = 1; runs.length < window && page <= 10; page++) {
    const got = list(page);
    if (!got.length) break;
    for (const w of got) {
      if (runs.length >= window) break;
      // (a run a later page repeats, when a new success shifted the list between reads, is counted once)
      if (seen.has(w.id)) continue;
      seen.add(w.id);
      let js = null;
      for (let t = 0; t < 3 && !js; t++) { try { js = jobs(w.id); } catch { if (t < 2) retry(); } }
      if (js) runs.push({ id: w.id, created_at: w.created_at, jobs: js });
      else unread.push(w.id);
    }
  }
  return { runs, unread };
}

const gh = (path) => {
  const r = spawnSync("gh", ["api", "--paginate", path], { encoding: "utf8", maxBuffer: 256 << 20 });
  if (r.status !== 0) throw new Error(`gh api ${path}: ${r.stderr.trim()}`);
  // (--paginate concatenates pages: one JSON document each)
  return r.stdout.trim().split(/\n(?=\{)/).map((t) => JSON.parse(t));
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let window = WINDOW, out = new URL("../ci/pretest/durations.json", import.meta.url).pathname;
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--window") window = Number(argv[++i]);
    else if (argv[i] === "--out") out = argv[++i];
    else { console.error(`unknown argument ${argv[i]}`); process.exit(2); }
  }
  if (!Number.isInteger(window) || window < 1 || window > 100) { console.error("--window is 1 to 100"); process.exit(2); }
  // (the timeouts the medians are recorded under: this checkout's ci.yml plans, short and long)
  const plans = [[], ["--long"]].map((extra) => {
    const r = spawnSync("python3", ["scripts/ci-local.py", "--list-json", ...extra], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" });
    if (r.status !== 0) { console.error(`ci-local.py --list-json ${extra.join(" ")} failed: ${r.stderr.trim().split("\n").pop()}`); process.exit(1); }
    return JSON.parse(r.stdout);
  });
  // (a run whose job list GitHub keeps failing to serve (a 502, three tries a few seconds apart) is passed over for the
  //  next one, and named in the file: the window is still the last WINDOW runs that could be read)
  const { runs, unread } = readWindow({
    list: (page) => JSON.parse(spawnSync("gh", ["api", `repos/${REPO}/actions/workflows/ci.yml/runs?status=success&per_page=100&page=${page}`], { encoding: "utf8", maxBuffer: 64 << 20 }).stdout).workflow_runs ?? [],
    jobs: (id) => gh(`repos/${REPO}/actions/runs/${id}/jobs?per_page=100&filter=latest`).flatMap((p) => p.jobs),
    retry: () => spawnSync("sleep", ["5"]),
    window,
  });
  // (a window GitHub couldn't fill is no window: nothing is written)
  if (runs.length < window) { console.error(`only ${runs.length} of ${window} runs could be read (${unread.length} unreadable): durations.json left as it was`); process.exit(1); }
  const d = durations(runs, { window, timeouts: planTimeouts(plans) });
  d.window.unread = unread;
  writeFileSync(out, JSON.stringify(d, null, 1) + "\n");
  console.log(`${out}: ${runs.length} runs, ${runs.at(-1)?.created_at} .. ${runs[0]?.created_at}`);
}
