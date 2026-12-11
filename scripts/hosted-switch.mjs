#!/usr/bin/env node
// The hosted-runner switch: pull request CI runs on GitHub's hosted runners by default, and moves to our own spot pool
// only while hosted is down or stalled, then back.  It flips ONE repository variable, SB_CI_RUNNER_PR, between
// HOSTED ("ubuntu-24.04") and SPOT ("sagebrush-spot-pr"); ci.yml and app.yml read it for the repository's own pull
// requests only (a fork's pull request never reads it).  Design: ci/hosted-switch.md.
//
//   node scripts/hosted-switch.mjs [--live] [--state FILE] [--log FILE]
//       one tick: read githubstatus.com and our hosted jobs, decide, and (with --live only) write the variable.
//       Without --live it logs what it would do and writes nothing (the default: a dry run).
//
// To SPOT on any one trigger:
//   status   githubstatus.com reports the Actions component as anything but operational;
//   wait     the median wait of our hosted jobs (created to started, or created to now while still queued) is over
//            30 min, continuously for 15 min;
//   stall    more than 60 of our hosted jobs are queued and none of them started in the last 10 min.
// Back to HOSTED after 60 min with no trigger (hysteresis: a trigger during those 60 min restarts the clock).
// A tick whose status page or job read fails changes nothing, and neither starts nor ends a clean period.
// Never written: any other variable (CI_RUNNER above all: a fork's pull request reads that one), or a value other than
// the two above.  A value set by hand that is neither is left alone; one of the two set by hand is adopted.
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const VAR = "SB_CI_RUNNER_PR";
export const HOSTED = "ubuntu-24.04";
export const SPOT = "sagebrush-spot-pr";
export const CFG = {
  waitMin: 30, // the median wait over which the wait trigger arms
  waitHoldMin: 15, // ... for this long
  stallQueued: 60, // more queued than this
  stallQuietMin: 10, // ... with no start in this long
  cleanMin: 60, // back to hosted after this long without a trigger
};
const MIN = 60_000;

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// The pure decision.  now: ms.  status: {actions: "operational" | "degraded_performance" | "partial_outage" |
// "major_outage" | ...} or null when the page couldn't be read.  jobs: our hosted jobs, [{created, started}] in ms
// (started null while queued), or null when they couldn't be read.  state: the previous tick's ({mode, waitSince,
// cleanSince}), or {} the first time.  Returns {state, change: null | HOSTED | SPOT, reason, triggers}.
export function decide({ now, status, jobs, state = {}, cfg = CFG }) {
  const prev = { mode: state.mode === "spot" ? "spot" : "hosted", waitSince: state.waitSince ?? null, cleanSince: state.cleanSince ?? null };
  if (!status || !Array.isArray(jobs)) {
    return { state: prev, change: null, reason: `no change: ${!status ? "status page" : "job list"} unreadable`, triggers: [] };
  }
  const triggers = [];
  if (status.actions !== "operational") triggers.push(`status: Actions ${status.actions}`);
  // (a job still queued waits at least its age so far: a backlog that starts nothing still counts)
  const waits = jobs.map((j) => ((j.started ?? now) - j.created) / MIN);
  const med = median(waits);
  let waitSince = med > cfg.waitMin ? prev.waitSince ?? now : null;
  if (waitSince !== null && now - waitSince >= cfg.waitHoldMin * MIN) triggers.push(`wait: median ${med.toFixed(0)} min > ${cfg.waitMin} for ${((now - waitSince) / MIN).toFixed(0)} min`);
  const queued = jobs.filter((j) => j.started == null).length;
  const recent = jobs.filter((j) => j.started != null && now - j.started < cfg.stallQuietMin * MIN).length;
  if (queued > cfg.stallQueued && recent === 0) triggers.push(`stall: ${queued} queued, none started in ${cfg.stallQuietMin} min`);
  const next = { mode: prev.mode, waitSince, cleanSince: prev.cleanSince };
  if (prev.mode === "hosted") {
    next.cleanSince = null;
    if (triggers.length) {
      next.mode = "spot";
      return { state: next, change: SPOT, reason: `to spot: ${triggers.join("; ")}`, triggers };
    }
    return { state: next, change: null, reason: "hosted, no trigger", triggers };
  }
  if (triggers.length) {
    next.cleanSince = null;
    return { state: next, change: null, reason: `spot, still triggered: ${triggers.join("; ")}`, triggers };
  }
  next.cleanSince = prev.cleanSince ?? now;
  const clean = (now - next.cleanSince) / MIN;
  if (clean >= cfg.cleanMin) {
    next.mode = "hosted";
    next.cleanSince = null;
    next.waitSince = null;
    return { state: next, change: HOSTED, reason: `to hosted: ${clean.toFixed(0)} min without a trigger`, triggers };
  }
  return { state: next, change: null, reason: `spot, clean for ${clean.toFixed(0)} of ${cfg.cleanMin} min`, triggers };
}

// ---- I/O (not unit-tested; every write goes through setVariable's checks)
const REPO = process.env.HOSTED_SWITCH_REPO || "sagemathinc/sagebrush";
const API = "https://api.github.com";
const headers = () => ({
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  ...(process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {}),
});
async function api(path, init = {}) {
  const r = await fetch(`${API}${path}`, { ...init, headers: { ...headers(), ...(init.headers || {}) }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${init.method || "GET"} ${path}: HTTP ${r.status}`);
  return r.status === 204 ? null : r.json();
}
async function readStatus() {
  try {
    const r = await fetch("https://www.githubstatus.com/api/v2/components.json", { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return null;
    const c = (await r.json()).components?.find((x) => x.name === "Actions");
    return c ? { actions: c.status } : null;
  } catch {
    return null;
  }
}
const hostedLabel = (labels) => labels.some((l) => /^ubuntu-/.test(l));
async function readJobs() {
  try {
    const out = [];
    for (const status of ["queued", "in_progress"]) {
      const runs = (await api(`/repos/${REPO}/actions/runs?status=${status}&per_page=50`)).workflow_runs || [];
      for (const run of runs) {
        const jobs = (await api(`/repos/${REPO}/actions/runs/${run.id}/jobs?per_page=100`)).jobs || [];
        for (const j of jobs) {
          if (j.status === "completed" || !hostedLabel(j.labels || [])) continue;
          out.push({ created: Date.parse(j.created_at), started: j.status === "queued" ? null : Date.parse(j.started_at) });
        }
      }
    }
    return out;
  } catch {
    return null;
  }
}
async function readVariable() {
  return (await api(`/repos/${REPO}/actions/variables/${VAR}`)).value;
}
async function setVariable(value) {
  if (value !== HOSTED && value !== SPOT) throw new Error(`refusing to write ${VAR}=${value}`);
  await api(`/repos/${REPO}/actions/variables/${VAR}`, { method: "PATCH", body: JSON.stringify({ name: VAR, value }) });
}

async function main(argv) {
  const live = argv.includes("--live");
  const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const base = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  const stateFile = opt("--state", join(base, "hosted-switch", "state.json"));
  const logFile = opt("--log", join(base, "hosted-switch", "log.jsonl"));
  mkdirSync(dirname(stateFile), { recursive: true });
  mkdirSync(dirname(logFile), { recursive: true });
  let state = {};
  try { state = JSON.parse(readFileSync(stateFile, "utf8")); } catch {}
  const now = Date.now();
  const entry = { t: new Date(now).toISOString(), live };
  // (the variable as it stands: one of the two values set by hand is adopted as the mode; anything else is hands-off)
  let current = null;
  try { current = await readVariable(); } catch (e) { entry.error = String(e.message || e); }
  if (current === null) {
    Object.assign(entry, { reason: "no change: variable unreadable" });
  } else if (current !== HOSTED && current !== SPOT) {
    Object.assign(entry, { current, reason: `no change: ${VAR} is ${JSON.stringify(current)}, set by hand; left alone` });
  } else {
    const mode = current === SPOT ? "spot" : "hosted";
    if (state.mode && state.mode !== mode) entry.adopted = `${VAR} was set to ${current} by hand; adopting it`;
    if (state.mode !== mode) state = { mode, waitSince: null, cleanSince: null };
    const [status, jobs] = await Promise.all([readStatus(), readJobs()]);
    const d = decide({ now, status, jobs, state });
    Object.assign(entry, { current, change: d.change, reason: d.reason, status: status?.actions ?? null, jobs: jobs?.length ?? null });
    if (d.change && live) {
      try {
        await setVariable(d.change);
        entry.wrote = `${VAR}=${d.change}`;
        state = d.state;
      } catch (e) {
        entry.error = String(e.message || e); // (the state keeps the old mode: the next tick decides again)
      }
    } else if (!d.change) {
      state = d.state;
    } // (a dry run's change isn't applied to the state either: the variable is still what it was)
  }
  writeFileSync(stateFile + ".tmp", JSON.stringify(state));
  renameSync(stateFile + ".tmp", stateFile);
  appendFileSync(logFile, JSON.stringify(entry) + "\n");
  console.log(JSON.stringify(entry));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
