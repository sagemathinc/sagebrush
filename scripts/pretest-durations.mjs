#!/usr/bin/env node
// GitHub's own job durations for the pretest shard plan (ci/pretest/controller.mjs planShards): the median minutes of
// each ci.yml job's runs (one per matrix combination) and the slowest of them (slowest_seconds), from the last WINDOW successful ci.yml runs on any event, written
// to ci/pretest/durations.json with the window it came from, and each job's timeout its samples ran under (the smallest
// in the ci.yml of the window's runs, for each tier: timeout_minutes the short's, timeout_minutes_long the long's), so
// planShards can tell a job whose timeout a later PR raised.  Refreshed by running this, never edited by hand (Dec 8).  Needs gh, signed in (the Actions API's job lists).
//
//   node scripts/pretest-durations.mjs [--window 40] [--out ci/pretest/durations.json]
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
// timeouts: {job: minutes} the medians were recorded under (planTimeouts), the short tier's; timeoutsLong the long's.
// parts: {head_sha: {job: its matrix combinations in that run's ci.yml}} (windowTimeouts).  A job's slowest run is taken
// from the runs that had it in as many parts as the newest one: an undivided job's time says nothing of a part's (checks,
// one job of up to 2,991 s until Dec 26 2026, hid a raise of its five parts' timeout from 35 to 60 minutes).  With no
// parts known for a job, every run counts.
export function durations(runs, { window = WINDOW, now = () => new Date(), timeouts = {}, timeoutsLong = {}, parts = {} } = {}) {
  const by = new Map(), slowest = new Map();
  const partsOf = (r, n) => { const p = Object.hasOwn(parts, r.head_sha) ? parts[r.head_sha] : null; return p && Object.hasOwn(p, n) ? p[n] : null; };
  // (the newest run whose ci.yml has the job, by its time)
  const newest = new Map();
  for (const r of [...runs].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))) {
    for (const n of Object.keys(Object.hasOwn(parts, r.head_sha) ? parts[r.head_sha] : {})) if (!newest.has(n)) newest.set(n, partsOf(r, n));
  }
  for (const r of runs) {
    for (const j of r.jobs ?? []) {
      if (j.conclusion !== "success" || !j.started_at || !j.completed_at) continue;
      const s = (Date.parse(j.completed_at) - Date.parse(j.started_at)) / 1000;
      if (!Number.isFinite(s) || s < 0) continue;
      const n = baseName(j.name);
      if (!by.has(n)) by.set(n, []);
      by.get(n).push(s);
      if (!newest.has(n) || partsOf(r, n) === newest.get(n)) slowest.set(n, Math.max(slowest.get(n) ?? 0, s));
    }
  }
  // (the slowest in whole seconds, as GitHub gives them: the plan compares a timeout with it, where a rounded minute
  //  could put a raise on either side)
  const minutes = {}, slowest_seconds = {}, samples = {};
  for (const n of [...by.keys()].sort()) {
    minutes[n] = Math.round((median(by.get(n)) / 60) * 10) / 10;
    // (none in the newest number of parts yet: none recorded, so a raised timeout gets no room)
    if (slowest.has(n)) slowest_seconds[n] = slowest.get(n);
    samples[n] = by.get(n).length;
  }
  const created = runs.map((r) => r.created_at).filter(Boolean).sort();
  return {
    v: 1,
    generated_at: now().toISOString(),
    source: `the last ${window} successful ci.yml runs of ${REPO}, any event: each job's median minutes per run (matrix combination)`,
    window: { runs: runs.length, first: created[0] ?? null, last: created.at(-1) ?? null, run_ids: runs.map((r) => r.id) },
    minutes, slowest_seconds, samples,
    timeout_minutes: Object.fromEntries(Object.keys(timeouts).sort().map((n) => [n, timeouts[n]])),
    timeout_minutes_long: Object.fromEntries(Object.keys(timeoutsLong).sort().map((n) => [n, timeoutsLong[n]])),
  };
}

// Each job's timeout in the given ci-local.py --list-json plans (one tier's): the smallest, for a job in more than one
// (the window's samples may have run under any of them: an older ci.yml's shorter one), so a timeout raised past any of
// them is seen.  -> {job: minutes} (no prototype: a job may be named "constructor")
export function planTimeouts(plans) {
  const t = Object.create(null);
  for (const p of plans) for (const j of p.jobs ?? []) if (Number.isFinite(j.timeout_minutes)) t[j.name] = Math.min(t[j.name] ?? Infinity, j.timeout_minutes);
  return t;
}

// The timeouts the window's samples ran under, for each tier: every ci.yml its runs ran (each distinct head_sha's,
// workflowAt(sha) -> the file's text), planned by plan(text, long).  A run without its sha, or a ci.yml that can't be
// read or planned (an older one this ci-local.py doesn't model), is passed over and named in untimed: leaving one out
// can only record a timeout as large or larger, so never a raise the samples didn't see; a job no planned ci.yml has
// records none, and weighs its median, as before.  -> {short, long, untimed: [sha or null], parts: {sha: {job: combinations}}}
export function windowTimeouts(runs, { workflowAt, plan }) {
  const shas = [...new Set(runs.map((r) => r.head_sha))];
  const short = [], long = [], untimed = [], parts = Object.create(null);
  for (const sha of shas) {
    if (typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha)) { untimed.push(null); continue; }
    try {
      const text = workflowAt(sha);
      const p = [plan(text, false), plan(text, true)];
      short.push(p[0]);
      long.push(p[1]);
      parts[sha] = Object.assign(Object.create(null), Object.fromEntries((p[0].jobs ?? []).filter((j) => Number.isInteger(j.runs)).map((j) => [j.name, j.runs])));
    } catch {
      untimed.push(sha);
    }
  }
  return { short: planTimeouts(short), long: planTimeouts(long), untimed, parts };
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
      if (js) runs.push({ id: w.id, created_at: w.created_at, head_sha: w.head_sha, jobs: js });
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
  // (paths from fileURLToPath: a checkout's path may hold a space, which a URL's pathname keeps as %20)
  const root = fileURLToPath(new URL("..", import.meta.url));
  let window = WINDOW, out = join(root, "ci", "pretest", "durations.json");
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--window") window = Number(argv[++i]);
    else if (argv[i] === "--out") out = argv[++i];
    else { console.error(`unknown argument ${argv[i]}`); process.exit(2); }
  }
  if (!Number.isInteger(window) || window < 1 || window > 100) { console.error("--window is 1 to 100"); process.exit(2); }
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
  // (the timeouts the samples ran under: each run's own ci.yml, from this clone, else from GitHub; planned by this
  //  checkout's ci-local.py)
  // (each distinct ci.yml is planned once: a plan takes seconds, and most runs of a window share theirs)
  const tmp = mkdtempSync(join(tmpdir(), "pretest-durations-"));
  const planned = new Map();
  let timeouts;
  try {
    timeouts = windowTimeouts(runs, {
      workflowAt: (sha) => {
        const g = spawnSync("git", ["show", `${sha}:.github/workflows/ci.yml`], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 });
        if (g.status === 0) return g.stdout;
        const r = spawnSync("gh", ["api", "-H", "Accept: application/vnd.github.raw", `repos/${REPO}/contents/.github/workflows/ci.yml?ref=${sha}`], { encoding: "utf8", maxBuffer: 64 << 20 });
        if (r.status !== 0) throw new Error(`ci.yml at ${sha} couldn't be read: ${String(r.stderr ?? r.error).trim().split("\n").pop()}`);
        return r.stdout;
      },
      plan: (text, long) => {
        const key = `${long} ${text}`;
        if (planned.has(key)) return planned.get(key);
        const wf = join(tmp, "ci.yml");
        writeFileSync(wf, text);
        const r = spawnSync("python3", ["scripts/ci-local.py", "--list-json", ...(long ? ["--long"] : [])], { cwd: root, encoding: "utf8", env: { ...process.env, CI_LOCAL_WORKFLOW: wf } });
        if (r.status !== 0) throw new Error(`ci-local.py --list-json${long ? " --long" : ""} failed: ${String(r.stderr ?? r.error).trim().split("\n").pop()}`);
        planned.set(key, JSON.parse(r.stdout));
        return planned.get(key);
      },
    });
  } catch (e) {
    timeouts = e;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (timeouts instanceof Error) { console.error(`${timeouts.message}: durations.json left as it was`); process.exit(1); }
  if (timeouts.untimed.length) console.error(`${timeouts.untimed.length} ci.yml of the window couldn't be read or planned: their timeouts not recorded (${timeouts.untimed.join(" ")})`);
  const d = durations(runs, { window, timeouts: timeouts.short, timeoutsLong: timeouts.long, parts: timeouts.parts });
  d.window.unread = unread;
  d.window.untimed = timeouts.untimed;
  writeFileSync(out, JSON.stringify(d, null, 1) + "\n");
  console.log(`${out}: ${runs.length} runs, ${runs.at(-1)?.created_at} .. ${runs[0]?.created_at}`);
}
