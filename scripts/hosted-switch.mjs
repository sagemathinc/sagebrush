#!/usr/bin/env node
// The hosted-runner switch: pull request CI runs on GitHub's hosted runners by default, and moves to our own spot pool
// only while hosted is down or stalled, then back.  It flips ONE repository variable, SB_CI_RUNNER_PR, between
// HOSTED ("ubuntu-24.04") and SPOT ("sagebrush-spot-pr"); ci.yml and app.yml read it for the repository's own pull
// requests only (a fork's pull request never reads it).  Design, the GitHub App and the systemd units:
// ci/hosted-switch.md.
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
// Back to HOSTED after 60 min with no trigger (a trigger during those 60 min restarts the clock).
// Brakes: at least 30 min in a state before the next switch, and at most 6 switches in any 24 h (the 7th is an alert,
// not a write).  A tick whose status page or job read fails or is malformed is no signal: it changes nothing, and
// neither starts nor ends a clean period.
// Never written: any other variable (CI_RUNNER above all: a fork's pull request reads that one), or a value other than
// the two above.  A value set by hand that is neither is a manual override: no write, an alert.  One of the two set by
// hand is adopted as the current mode.
//
// Auth: a dedicated GitHub App (Actions: read, Variables: read and write, Issues: write for the alert issue; installed
// on this repository only).  Each tick signs a JWT with the App's private key and mints a 1-h installation token, and
// drops it at exit.  Neither the key nor a token is ever logged or written.  Configuration (environment):
//   HOSTED_SWITCH_APP_ID, HOSTED_SWITCH_INSTALLATION_ID   the App and its installation
//   HOSTED_SWITCH_KEY        the private key file (default: $CREDENTIALS_DIRECTORY/hosted-switch-key, systemd's
//                            LoadCredential)
//   HOSTED_SWITCH_ISSUE      optional: an issue number; each write and each alert is posted there as a comment
//   HOSTED_SWITCH_REPO       default sagemathinc/sagebrush
import { createPrivateKey, sign } from "node:crypto";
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
  dwellMin: 30, // at least this long in a state before the next switch
  flipsPerDay: 6, // at most this many switches in any 24 h
};
const MIN = 60_000, DAY = 1440 * MIN;
// githubstatus.com's component statuses (statuspage.io)
export const STATUSES = new Set(["operational", "degraded_performance", "partial_outage", "major_outage", "under_maintenance"]);

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// The pure decision.  now: ms.  status: {actions: one of STATUSES} or null (unreadable or malformed: no signal).
// jobs: our hosted jobs, [{created, started}] in ms (started null while queued), or null.  state: the previous
// tick's ({mode, since, waitSince, cleanSince, flips}), or {} the first time.  Returns {state, change: null | HOSTED |
// SPOT, reason, triggers, alert}: alert is set when a switch was due but the daily cap held it.
export function decide({ now, status, jobs, state = {}, cfg = CFG }) {
  const flips = (Array.isArray(state.flips) ? state.flips : []).filter((t) => now - t < DAY);
  const prev = {
    mode: state.mode === "spot" ? "spot" : "hosted",
    since: state.since ?? null,
    waitSince: state.waitSince ?? null,
    cleanSince: state.cleanSince ?? null,
    flips,
  };
  if (!status || !Array.isArray(jobs)) {
    return { state: prev, change: null, reason: `no change: ${!status ? "status page" : "job list"} unreadable or malformed`, triggers: [], alert: null };
  }
  const triggers = [];
  if (status.actions !== "operational") triggers.push(`status: Actions ${status.actions}`);
  // (a job still queued waits at least its age so far: a backlog that starts nothing still counts)
  const med = median(jobs.map((j) => ((j.started ?? now) - j.created) / MIN));
  const waitSince = med > cfg.waitMin ? prev.waitSince ?? now : null;
  if (waitSince !== null && now - waitSince >= cfg.waitHoldMin * MIN) triggers.push(`wait: median ${med.toFixed(0)} min > ${cfg.waitMin} for ${((now - waitSince) / MIN).toFixed(0)} min`);
  const queued = jobs.filter((j) => j.started == null).length;
  const recent = jobs.filter((j) => j.started != null && now - j.started < cfg.stallQuietMin * MIN).length;
  if (queued > cfg.stallQueued && recent === 0) triggers.push(`stall: ${queued} queued, none started in ${cfg.stallQuietMin} min`);
  const next = { ...prev, waitSince };
  // (a switch that is due goes through the brakes: the dwell, then the daily cap)
  const flip = (to, reason) => {
    if (prev.since !== null && now - prev.since < cfg.dwellMin * MIN) {
      return { state: next, change: null, reason: `held by the ${cfg.dwellMin}-min dwell (${((now - prev.since) / MIN).toFixed(0)} min in ${prev.mode}): ${reason}`, triggers, alert: null };
    }
    if (flips.length >= cfg.flipsPerDay) {
      return { state: next, change: null, reason: `held by the daily cap (${flips.length} switches in 24 h): ${reason}`, triggers, alert: `daily switch cap reached (${flips.length} in 24 h); a switch is due and was not made: ${reason}` };
    }
    const mode = to === SPOT ? "spot" : "hosted";
    return { state: { mode, since: now, waitSince: mode === "hosted" ? null : waitSince, cleanSince: null, flips: [...flips, now] }, change: to, reason, triggers, alert: null };
  };
  if (prev.mode === "hosted") {
    next.cleanSince = null;
    if (triggers.length) return flip(SPOT, `to spot: ${triggers.join("; ")}`);
    return { state: next, change: null, reason: "hosted, no trigger", triggers, alert: null };
  }
  if (triggers.length) {
    next.cleanSince = null;
    return { state: next, change: null, reason: `spot, still triggered: ${triggers.join("; ")}`, triggers, alert: null };
  }
  next.cleanSince = prev.cleanSince ?? now;
  const clean = (now - next.cleanSince) / MIN;
  if (clean >= cfg.cleanMin) return flip(HOSTED, `to hosted: ${clean.toFixed(0)} min without a trigger`);
  return { state: next, change: null, reason: `spot, clean for ${clean.toFixed(0)} of ${cfg.cleanMin} min`, triggers, alert: null };
}

// The variable as it stands, before deciding: one of the two values is the mode (one set by hand is adopted, and
// counts as a switch for the dwell); anything else is a manual override, left alone with an alert.  Pure, for the tests.
export function readMode(value, state = {}, now = Date.now()) {
  if (value !== HOSTED && value !== SPOT) {
    return { mode: null, state, alert: `${VAR} is ${JSON.stringify(value)}, not one of the switch's two values: a manual override; no write` };
  }
  const mode = value === SPOT ? "spot" : "hosted";
  if (state.mode === mode) return { mode, state, alert: null };
  if (!state.mode) return { mode, state: { ...state, mode }, alert: null }; // (the first tick: the variable is the mode)
  return { mode, state: { ...state, mode, since: now, waitSince: null, cleanSince: null }, alert: `${VAR} was set to ${value} by hand; adopted` };
}

// ---- input: https only, a timeout, a size cap, a strict shape; anything else is no signal (null)
export async function fetchJson(url, { headers = {}, method = "GET", body, timeoutMs = 20_000, maxBytes = 2 << 20 } = {}) {
  if (!String(url).startsWith("https://")) throw new Error("refusing a non-https URL");
  const r = await fetch(url, { method, headers, body, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
  const chunks = [];
  let n = 0;
  if (r.body) {
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > maxBytes) { await reader.cancel(); throw new Error(`${method} ${new URL(url).pathname}: response over ${maxBytes} bytes`); }
      chunks.push(value);
    }
  }
  if (!r.ok) throw new Error(`${method} ${new URL(url).pathname}: HTTP ${r.status}`);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : null;
}
export function parseStatus(doc) {
  if (!doc || !Array.isArray(doc.components)) return null;
  const c = doc.components.filter((x) => x && x.name === "Actions");
  if (c.length !== 1 || !STATUSES.has(c[0].status)) return null;
  return { actions: c[0].status };
}
const iso = (s) => (typeof s === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(s) ? Date.parse(s) : NaN);
// one run's jobs: [{created, started}] for our hosted jobs not yet completed, or null on any malformed entry
export function parseJobs(doc) {
  if (!doc || !Array.isArray(doc.jobs)) return null;
  const out = [];
  for (const j of doc.jobs) {
    if (!j || typeof j.status !== "string" || !Array.isArray(j.labels) || !j.labels.every((l) => typeof l === "string")) return null;
    if (j.status === "completed" || !j.labels.some((l) => /^ubuntu-/.test(l))) continue;
    const created = iso(j.created_at), started = j.status === "queued" ? null : iso(j.started_at);
    if (Number.isNaN(created) || Number.isNaN(started)) return null;
    out.push({ created, started });
  }
  return out;
}

// ---- auth: the App's JWT, then a 1-h installation token, held in memory for this tick only
const b64url = (b) => Buffer.from(b).toString("base64url");
export function appJwt(appId, pem, nowS = Math.floor(Date.now() / 1000)) {
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iat: nowS - 60, exp: nowS + 540, iss: String(appId) }));
  const sig = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), createPrivateKey(pem));
  return `${head}.${body}.${b64url(sig)}`;
}
const API = "https://api.github.com";
const REPO = process.env.HOSTED_SWITCH_REPO || "sagemathinc/sagebrush";
const ghHeaders = (token) => ({ Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", Authorization: `Bearer ${token}` });
async function installationToken() {
  const appId = process.env.HOSTED_SWITCH_APP_ID, inst = process.env.HOSTED_SWITCH_INSTALLATION_ID;
  const keyPath = process.env.HOSTED_SWITCH_KEY || (process.env.CREDENTIALS_DIRECTORY && join(process.env.CREDENTIALS_DIRECTORY, "hosted-switch-key"));
  if (!/^\d+$/.test(appId || "") || !/^\d+$/.test(inst || "") || !keyPath) throw new Error("the GitHub App isn't configured (HOSTED_SWITCH_APP_ID, HOSTED_SWITCH_INSTALLATION_ID, key)");
  const jwt = appJwt(appId, readFileSync(keyPath, "utf8"));
  // (the token asks for no more than the tick needs, and for this one repository)
  const permissions = { actions: "read", variables: "write", ...(process.env.HOSTED_SWITCH_ISSUE ? { issues: "write" } : {}) };
  const r = await fetchJson(`${API}/app/installations/${inst}/access_tokens`, {
    method: "POST", headers: { ...ghHeaders(jwt), "Content-Type": "application/json" },
    body: JSON.stringify({ repositories: [REPO.split("/")[1]], permissions }),
  });
  if (!r || typeof r.token !== "string") throw new Error("no installation token in the response");
  return r.token;
}

// ---- I/O
async function readStatus() {
  try { return parseStatus(await fetchJson("https://www.githubstatus.com/api/v2/components.json", { maxBytes: 512 << 10 })); } catch { return null; }
}
async function readJobs(token) {
  try {
    const out = [];
    for (const status of ["queued", "in_progress"]) {
      const runs = (await fetchJson(`${API}/repos/${REPO}/actions/runs?status=${status}&per_page=50`, { headers: ghHeaders(token) }))?.workflow_runs;
      if (!Array.isArray(runs)) return null;
      for (const run of runs) {
        if (!Number.isSafeInteger(run?.id)) return null;
        const jobs = parseJobs(await fetchJson(`${API}/repos/${REPO}/actions/runs/${run.id}/jobs?per_page=100`, { headers: ghHeaders(token) }));
        if (!jobs) return null;
        out.push(...jobs);
      }
    }
    return out;
  } catch {
    return null;
  }
}
async function readVariable(token) {
  const v = await fetchJson(`${API}/repos/${REPO}/actions/variables/${VAR}`, { headers: ghHeaders(token), maxBytes: 64 << 10 });
  if (!v || typeof v.value !== "string") throw new Error(`${VAR}: malformed response`);
  return v.value;
}
async function setVariable(token, value) {
  if (value !== HOSTED && value !== SPOT) throw new Error(`refusing to write ${VAR}=${value}`);
  await fetchJson(`${API}/repos/${REPO}/actions/variables/${VAR}`, {
    method: "PATCH", headers: { ...ghHeaders(token), "Content-Type": "application/json" }, body: JSON.stringify({ name: VAR, value }),
  });
}
async function post(token, text) {
  const n = process.env.HOSTED_SWITCH_ISSUE;
  if (!n || !/^\d+$/.test(n) || !token) return false;
  await fetchJson(`${API}/repos/${REPO}/issues/${n}/comments`, {
    method: "POST", headers: { ...ghHeaders(token), "Content-Type": "application/json" }, body: JSON.stringify({ body: text }),
  });
  return true;
}

async function main(argv) {
  const live = argv.includes("--live");
  const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const base = process.env.STATE_DIRECTORY || join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "hosted-switch");
  const stateFile = opt("--state", join(base, "state.json"));
  const logFile = opt("--log", join(base, "log.jsonl"));
  mkdirSync(dirname(stateFile), { recursive: true });
  mkdirSync(dirname(logFile), { recursive: true });
  let state = {};
  try { state = JSON.parse(readFileSync(stateFile, "utf8")) || {}; } catch {}
  const now = Date.now();
  const entry = { t: new Date(now).toISOString(), live };
  let token = null, alert = null;
  try {
    token = await installationToken();
    const current = await readVariable(token);
    const m = readMode(current, state, now);
    entry.current = current;
    if (m.alert) alert = m.alert;
    if (m.mode === null) {
      entry.reason = "no change: manual override";
    } else {
      state = m.state;
      const [status, jobs] = await Promise.all([readStatus(), readJobs(token)]);
      const d = decide({ now, status, jobs, state });
      Object.assign(entry, { change: d.change, reason: d.reason, status: status?.actions ?? null, jobs: jobs?.length ?? null });
      if (d.alert) alert = d.alert;
      if (d.change && live) {
        await setVariable(token, d.change);
        entry.wrote = { variable: VAR, old: current, new: d.change };
        state = d.state;
      } else if (!d.change) {
        state = d.state;
      } // (a dry run's switch isn't applied to the state: the variable is still what it was)
    }
  } catch (e) {
    entry.error = String(e?.message || e).slice(0, 300); // (messages name paths and HTTP statuses only, never a key or token)
  }
  if (alert) entry.alert = alert;
  // (each write and each alert is posted; an alert once per 6 h per text, so a standing override doesn't post every tick)
  const posts = [];
  if (entry.wrote) posts.push(`${VAR}: ${entry.wrote.old} -> ${entry.wrote.new} at ${entry.t}. ${entry.reason}.`);
  if (alert && (state.alerted?.text !== alert || now - (state.alerted?.t ?? 0) > 6 * 60 * MIN)) {
    posts.push(`Hosted switch alert at ${entry.t}: ${alert}.`);
    state = { ...state, alerted: { text: alert, t: now } };
  }
  for (const p of posts) {
    try { if (await post(token, p)) entry.posted = (entry.posted || 0) + 1; } catch (e) { entry.post_error = String(e?.message || e).slice(0, 200); }
  }
  token = null;
  writeFileSync(stateFile + ".tmp", JSON.stringify(state));
  renameSync(stateFile + ".tmp", stateFile);
  appendFileSync(logFile, JSON.stringify(entry) + "\n");
  console.log(JSON.stringify(entry));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(String(e?.message || e).slice(0, 300));
    process.exit(1);
  });
}
