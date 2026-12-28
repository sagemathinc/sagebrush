// The pretest service (own CI, step 1, row 3; the shadow): passes over the repository's open PRs, measuring each new
// head with the controller and posting its neutral `pretest` check.
//
//   node ci/pretest/controller.mjs      (no arguments: the controller VM's unit, as installed) passes forever, one at a
//       time, PASS_GAP_MS apart, in /var/lib/pretest-ctl ($PRETEST_CTL_STATE instead, for a trial run); it posts only
//       when ci/pretest/app.json names the App
//   node ci/pretest/service.mjs --bare DIR --master-checkout DIR --out runs.jsonl [--max N] [the controller's other
//       arguments: --shards K, --post --app-id N, --ledger FILE, ...]      one pass, by hand
//
// A PR is measured only when it is open, not a draft, against master, and its head is in this repository: a fork's
// head never reaches our VMs (GitHub serves fork commits by SHA through refs/pull, so this is checked here, from the
// PR, never from the commit).  Each head is checked again just before its run, since an earlier PR's run can take an
// hour, and the controller measures it only if the PR still points at it.
//
// Which heads are done comes from the controller's own lines (--out): a head with a green, red or conflict line is
// done; one whose lines are all infra or error is run again, at most MAX_TRIES times in all.
//
// While a PR or a train request is measured, the state directory holds `busy` (the controller's pid): ctl-1's deploy
// (the GCP setup script's pretest-deploy) restarts the controller onto a new master only when it isn't marked, or
// once the run is past its own budget (controller.mjs RUN_BUDGET_MIN, from its start in `busy-since`), so master
// moving every few minutes doesn't cut every run short.  And at each start, before
// its first pass, the service deletes the worker VMs an earlier process left: pretest-w-* VMs labeled as a worker of a
// run this process doesn't own, created before it started (reapOrphans).
//
// Each pass first measures the merge train's open requests, the train/* branches (ci/pretest/train.mjs), each only
// while GitHub's rules restrict who can push it; a request that can't be run as asked (its trailers, its base, a job
// name) is done with its one infra line.  The PR list is read
// anonymously from the public API (the repository is public); nothing here holds a GitHub credential.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as C from "./controller.mjs";
import * as G from "./github.mjs";
import * as T from "./train.mjs";
import { NAME, RUN_ID, SHARD, SPOT_USD_PER_HOUR } from "./vm.mjs";

export const SAME_REPO = "sagemathinc/sagebrush";
export const API = `https://api.github.com/repos/${SAME_REPO}`;
export const MAX_TRIES = 2;
const SHA = /^[0-9a-f]{40}$/;
const FINAL = ["green", "red", "conflict"];

// A PR the service may measure, from the API's own fields
export function eligible(p) {
  return Boolean(p) && p.state === "open" && p.draft === false && Number.isInteger(p.number) && p.number > 0 &&
    p.base?.ref === "master" && p.base?.repo?.full_name === SAME_REPO && p.head?.repo?.full_name === SAME_REPO &&
    SHA.test(String(p.head?.sha ?? ""));
}

// "pr:head" (a train's: "train:id:head") -> { final, tries }, from the controller's lines
export function measured(text) {
  const m = new Map();
  for (const l of text.split("\n")) {
    let r;
    try { r = JSON.parse(l); } catch { continue; }
    if (!r || !SHA.test(String(r.head ?? ""))) continue;
    // (a record-only line, a replay's or a non-master base's, never stands for the live measurement of a head: Codex on #9917)
    if (r.replay || r.base_ref) continue;
    const train = typeof r.train === "string" && T.ID.test(r.train);
    if (!train && !Number.isInteger(r.pr)) continue;
    const k = train ? `train:${r.train}:${r.head}` : `${r.pr}:${r.head}`;
    const e = m.get(k) ?? { final: false, tries: 0 };
    // (a train's request that can't be run as asked won't run on a second try either)
    // (a train whose check run GitHub never took isn't done: it's measured again, to complete one)
    if (train && r.posted === false) e.tries++;
    else if (FINAL.includes(r.outcome) || (train && String(r.why ?? "").startsWith("request: "))) e.final = true;
    else e.tries++;
    m.set(k, e);
  }
  return m;
}

// This pass's PRs: eligible, with a head not yet done, the LEAST recently updated first (first come, first served), at
// most max. (Newest first starved an older head whenever newer PRs kept arriving: #6652's head waited 11 h on Dec 9 and
// was never measured. A new push moves its PR's updated_at forward, so a fresh head joins the end of the line.)
export function pick(pulls, done, max, now = Date.now()) {
  const cool = (p) => (cooling(p, now) ? 1 : 0);
  return pulls.filter(eligible)
    .filter((p) => { const e = done.get(`${p.number}:${p.head.sha}`); return !e || (!e.final && e.tries < MAX_TRIES); })
    .sort((x, y) => cool(x) - cool(y) || String(x.updated_at ?? "").localeCompare(String(y.updated_at ?? "")) || x.number - y.number)
    .slice(0, max);
}

const readDone = (a) => measured(existsSync(a.out) ? readFileSync(a.out, "utf8") : "");

// (a failure that should stop the service longest wins: a refusal of rights (RIGHTS_GAP_MS) over any other: Codex #6)
const RIGHTS = /refused a right/;
const worse = (had, e) => (had == null || (RIGHTS.test(String(e?.message ?? e)) && !RIGHTS.test(String(had?.message ?? had))) ? e : had);
// (a lane beyond the first starts only while the day's budget left covers every run in flight and the new one at their
//  worst: more lanes never overrun DAY_USD by more than one lane does: Codex #7.  The worst, in whole cents rounded up: every
//  shard's worker for the whole run budget and DELETE_MIN more to be deleted, at the dearest spot price.  It is computed
//  since Dec 28 2026: written as 1.25 for 8 shards, it was under what 11 can cost, 1.32.  The workers' ledger, which DAY_USD
//  and a replay's usd_cap are read from, counts the machines alone, so the reserve does too.  It is an estimate, not a
//  bound: machines whose deletion is confirmed later than DELETE_MIN after the budget's end cost a few cents more, and a
//  replay can go a few cents over its cap when a machine fails and its deletion fails too, its replacement running beside
//  it; the next read of the spend counts both)
const DELETE_MIN = 3;
export const runReserveUsd = (shards = C.SHARDS) => Math.ceil(shards * ((C.RUN_BUDGET_MIN + DELETE_MIN) / 60) * Math.max(...Object.values(SPOT_USD_PER_HOUR)) * 100 - 1e-6) / 100;
export const RUN_RESERVE_USD = runReserveUsd();
// (dollars left that hold a reserve to the cent do hold it: a cap less a spend is 1.3599999999999999 where 1.36 is meant)
export const holdsUsd = (left, need) => left >= need - 1e-6;
const shardsOf = (a) => (Number.isInteger(a.shards) && a.shards > 0 ? a.shards : C.SHARDS);
export const SKIP_SLACK = 8;
export const SKIP_COOLDOWN_MS = 30 * 60_000;
// (heads skipped at a launch re-check, by PR number: put after the others for SKIP_COOLDOWN_MS)
const skippedAt = new Map();
const now0 = () => Date.now();
export function resetSkips() { skippedAt.clear(); }
export const skipCount = () => skippedAt.size;
// (keyed by PR and head: a new push isn't held back by its old head's skip (Codex's backlog on #7889))
const skipKey = (p) => `${p?.number}:${p?.head?.sha}`;
export function cooling(p, now = Date.now()) { const t = skippedAt.get(skipKey(p)); return t != null && now - t < SKIP_COOLDOWN_MS; }
export async function pass(a, { list, get, measure, trains = null, guard, measureTrain, budget = null, log = console.log, now = Date.now }) {
  // (a deploy waiting for the run before: no new run until it's gone, so it isn't put off run after run)
  const waiting = () => { const w = deployWaiting(dirname(a.out), now); if (w) log("service: a deploy of master is waiting: no new run until it's done"); return w; };
  if (waiting()) return 0;
  const done = readDone(a);
  // (lanes: up to a.lanes PRs measured at once (1, the default: one after another, as before); each lane's run keeps its
  //  own budget and cleanup; a new one starts only in a free lane, and none once a deploy waits or a run failed)
  const lanes = Number.isInteger(a.lanes) && a.lanes >= 1 ? a.lanes : 1;
  const active = new Set();
  let ran = 0, failed = null;
  // (no new train either once a lane failed: Codex #1); the answer is the reason, so the train's skip names the one that
  //  applied (#6542: a lane's failure was logged as if a deploy might be waiting)
  const stop = () => [failed != null && "a run failed", deployWaiting(dirname(a.out), now) && "a deploy is waiting"].filter(Boolean).join(", and ") || null;
  // (a failure looking at the trains is logged, never the end of the PRs' pass)
  const trainsLook = async (d) => { try { await passTrains(d, { trains, guard, measureTrain, log, waiting: stop, beforeTrain: async () => { if (!active.size) return false; await Promise.allSettled([...active]); return true; } }); } catch (e) { if (RIGHTS.test(String(e?.message ?? e))) throw e; log(`service: the trains' look failed: ${String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 200)}`); } };
  const room = async () => {
    if (active.size >= lanes) return false;
    if (active.size === 0 || !budget) return true;
    let left = 0;
    try { left = await budget(); } catch { left = 0; }
    return holdsUsd(left, (active.size + 1) * runReserveUsd(shardsOf(a)));
  };
  // (a free lane, or none in flight: the budget is read while runs may end, so the set is looked at again after the read,
  //  and an empty one never waits (Promise.race of nothing never settles: Codex's final round on #6430))
  const slot = async () => {
    while (!failed && active.size) {
      if (await room()) return;
      if (!active.size) return;
      await Promise.race(active);
    }
  };
  let todo = [];
  // (runs started this pass: a head skipped at its launch re-check (moved, closed, or unreadable) doesn't use one of the
  //  pass's --max runs, so a few stuck older heads can't take every slot from healthy newer ones (Codex on #7873); the
  //  pass re-checks at most --max + SKIP_SLACK heads, each costing one API read. Oldest first; once SKIP_SLACK of them
  //  have been skipped, the rest are taken newest first, so any number of stuck older heads leaves the newer ones the
  //  runs (Codex's final round on #7873); a head skipped is put after the others for SKIP_COOLDOWN_MS)
  let started = 0, checked = 0, skips = 0;
  try {
    if (trains) await trainsLook(done);
    // (one clock reading for the whole pass, taken after the list arrives: a cooldown ending mid-pass can't drop a head
    //  between two looks, and one ending while the list is read is already over (Codex's rounds 1 and 2 on #7889))
    const listed = await list();
    const t0 = now0();
    // (expired cooldowns forgotten, so skips of many heads don't pile up: Codex's round-2 backlog on #7889)
    for (const [k, t] of skippedAt) if (t0 - t >= SKIP_COOLDOWN_MS) skippedAt.delete(k);
    todo = pick(listed, done, Infinity, t0);
    // (the heads cooling after a recent skip come last, after both ends of the others: the newest-first fallback starts
    //  at the newest head NOT recently skipped (the coordinator's follow-up on #7873))
    // (each group walked the same way: oldest first, newest first once SKIP_SLACK heads were skipped, so a recovered
    //  newest head is still reached when every head is cooling (Codex on #7889))
    const groups = [todo.filter((p) => !cooling(p, t0)), todo.filter((p) => cooling(p, t0))];
    let g = 0, lo = 0, hi = groups[0].length - 1;
    const next = () => {
      while (lo > hi && g < groups.length - 1) { g++; lo = 0; hi = groups[g].length - 1; }
      return lo > hi ? null : skips < SKIP_SLACK ? groups[g][lo++] : groups[g][hi--];
    };
    for (let i = 0; ; i++) {
      if (started >= a.max || checked >= a.max + SKIP_SLACK) break;
      const p = next();
      if (!p) break;
      if (failed || (i > 0 && waiting())) break;
      // (a free lane first; then, before each PR after the first, the trains again: a PR's run can take an hour, and a
      //  train shouldn't wait it out. With one lane, as before: the run before has ended)
      await slot();
      if (failed || (i > 0 && waiting())) break;
      if (trains && i > 0) await trainsLook(readDone(a));
      if (failed || (i > 0 && waiting())) break;
      // (the head re-read, then the lane's budget read again; if the budget made it wait for a run to end, the head is
      //  re-read once more, so neither is stale when it starts (Codex on #6431 and on #6537))
      let now = null, counted = false;
      for (;;) {
        now = null;
        // (heads re-checked: counted at a head's first re-read, once, so neither a deploy that stops the pass first nor the
        //  budget wait's re-reads change the count (the coordinator's follow-up; Codex on #7889))
        if (!counted) { checked++; counted = true; }
        try { now = await get(p.number); } catch { /* (unreadable: skipped this pass) */ }
        // (a lane that failed while the head was re-read: nothing new starts: Codex #1)
        if (failed) break;
        if (!active.size || (await room())) break;
        await slot();
        if (failed || waiting()) break;
      }
      // (a lane that failed during the budget read: nothing new starts (Codex on #6537))
      if (failed || waiting()) break;
      if (!eligible(now) || now.head.sha !== p.head.sha) {
        log(`PR ${p.number}: changed since this pass listed it: skipped`);
        skips++;
        skippedAt.set(skipKey(p), now0());
        continue;
      }
      // (and right before it starts: a deploy that began waiting during the head's refresh still goes first)
      if (waiting()) break;
      // (measured: the controller wrote a line for it; a head that moved again before its fetch is skipped there)
      const job = Promise.resolve().then(() => measure(p.number, p.head.sha))
        .then((r) => { if (r) ran++; }, (e) => { failed = worse(failed, e); })
        .finally(() => active.delete(job));
      active.add(job);
      started++;
    }
  } catch (e) {
    failed = worse(failed, e);
  } finally {
    // (every lane's run ends before the pass does, a train's failure included: a pass never leaves a run behind: Codex #2)
    await Promise.allSettled([...active]);
  }
  if (failed) throw failed;
  log(`pass: ${checked} re-checked of ${todo.length} waiting, ${started} started, ${ran} measured`);
  return ran;
}

// The train requests not yet done, in their turn for the rules budget below (turn), then by id; each run only while its
// branch is guarded
// (a train found unguarded isn't asked about again for UNGUARDED_TTL_MS: the anonymous API's 60 calls an hour are
//  shared with the PR list. A guarded one is always asked again, just before it runs)
export const UNGUARDED_TTL_MS = 30 * 60_000;
const unguarded = new Map();
// (when each train branch was first seen: a train's turn for the budget is the time it was last asked about, or first
//  seen if never, oldest first, so new branches never starve an older one and an older one never starves a new one)
const firstSeen = new Map();
// (and the rules API is asked at most RULES_PER_HOUR times in any hour, however many train branches there are: a
//  train over the budget waits for a later look)
export const RULES_PER_HOUR = 10;
const asks = [];
// (the unguarded cache and the budget, emptied: a test's own clock starts fresh)
export function resetRulesState() { unguarded.clear(); firstSeen.clear(); asks.length = 0; }
// (a branch never asked about is a moment ahead of one asked when it was first seen)
const turn = (id) => unguarded.get(id) ?? (firstSeen.get(id) ?? 0) - 1;
// (waiting answers why no train may start now, a reason such as "a deploy is waiting", or nothing: the skip is logged with it)
export async function passTrains(done, { trains, guard, measureTrain, log, now = Date.now, waiting = () => false, beforeTrain = null }) {
  const held = () => { const w = waiting(); if (w) log(`service: no new train now: ${typeof w === "string" ? w : "a deploy is waiting, or a run failed"}`); return !!w; };
  const listed = await trains();
  // (branches gone since are forgotten)
  for (const id of firstSeen.keys()) if (!listed.some((t) => t.id === id)) firstSeen.delete(id);
  const todo = listed.filter((t) => { const e = done.get(`train:${t.id}:${t.head}`); return !e || (!e.final && e.tries < MAX_TRIES); })
    .map((t) => (firstSeen.has(t.id) || firstSeen.set(t.id, now()), t))
    .sort((x, y) => turn(x.id) - turn(y.id) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  for (const t of todo) {
    const seen = unguarded.get(t.id);
    if (seen != null && now() - seen < UNGUARDED_TTL_MS) continue;
    while (asks.length && now() - asks[0] >= 60 * 60_000) asks.shift();
    if (asks.length >= RULES_PER_HOUR) {
      log(`train ${t.id}: the rules API's hourly budget is spent: looked at later`);
      continue;
    }
    asks.push(now());
    let ok = false;
    try { ok = (await guard(t.id)) === true; } catch { /* (unreadable: not guarded) */ }
    if (!ok) {
      unguarded.set(t.id, now());
      log(`train ${t.id}: no active rule restricts who can create and update train/${t.id}: not run`);
      continue;
    }
    unguarded.delete(t.id);
    // (a deploy waiting: no train starts, as no PR does)
    if (held()) break;
    // (with lanes, a train runs alone: the PR runs in flight end first, and none starts while it runs, so it never holds
    //  a lane's shared steps while that lane's budget runs (Codex on #6431))
    // (beforeTrain answers true only when it waited for runs in flight: with none, the first answer is fresh and the
    //  rules API isn't asked twice (Codex's final round on #6537))
    if (beforeTrain && (await beforeTrain()) === true) {
      if (held()) break;
      // (the guard asked again after the wait: a rule removed meanwhile means the train isn't run (Codex on #6537)); the
      //  second ask counts against the same hourly budget, and over it the train waits for a later look, unmarked
      while (asks.length && now() - asks[0] >= 60 * 60_000) asks.shift();
      if (asks.length >= RULES_PER_HOUR) {
        log(`train ${t.id}: the rules API's hourly budget is spent: looked at later`);
        continue;
      }
      asks.push(now());
      let still = false;
      try { still = (await guard(t.id)) === true; } catch { /* (unreadable: not guarded) */ }
      if (!still) {
        unguarded.set(t.id, now());
        log(`train ${t.id}: no active rule restricts who can create and update train/${t.id}: not run`);
        continue;
      }
    }
    if (held()) break;
    await measureTrain(t);
  }
}

// ---- the public API, anonymously
async function getJson(url, f = fetch) {
  const r = await f(url, { headers: { accept: "application/vnd.github+json", "user-agent": "sagebrush-pretest" } });
  if (!r.ok) throw new Error(`GitHub API ${r.status}`);
  return r.json();
}
// (up to LIST_PAGES pages of 100, read only while each is full: with oldest-first picking, a cap at 3 pages left a PR
//  past the 300 newest unlisted for as long as 300 newer stayed open (Codex on #7873); 1,000 open PRs is the bound now,
//  and with today's ~160 it is still 2 reads)
export const LIST_PAGES = 10;
export async function listOpen(f = fetch, pages = LIST_PAGES, log = console.log) {
  const out = [];
  for (let page = 1; page <= pages; page++) {
    // (most recently updated first: past the last page, only the least recently updated are left out; a pass then
    //  picks the oldest of what's listed)
    // (the first page's failure ends the pass; a later page's keeps what was read, the newest PRs (Codex's final round on
    //  #7873: a page-four 503 had thrown away three good pages))
    let got;
    try {
      got = await getJson(`${API}/pulls?state=open&base=master&sort=updated&direction=desc&per_page=100&page=${page}`, f);
      if (!Array.isArray(got)) throw new Error("GitHub API: not a list");
    } catch (e) {
      if (page === 1) throw e;
      // (said, so a short list is seen as one (the coordinator's follow-up on #7873))
      log(`service: PR list page ${page} unreadable (${String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 80)}): using the ${new Set(out.map((p) => p?.number)).size} PRs of pages 1-${page - 1}`);
      break;
    }
    out.push(...got);
    if (got.length < 100) break;
  }
  // (a PR updated between two page reads can be on both: once)
  const seen = new Set();
  return out.filter((p) => !seen.has(p?.number) && seen.add(p?.number));
}
export const getPull = (n, f = fetch) => getJson(`${API}/pulls/${n}`, f);

// ---- the unit's mode: the controller VM's fixed paths, the App's number from ci/pretest/app.json (non-secret, in the
// repository; absent: measured and written, never posted) with, optionally, its installation's number (any other is
// refused), the KMS key's version (1 when absent) and "shadow": true (neutral checks; absent: success or failure, to
// gate), and a pass every PASS_GAP_MS after the last one ended
export const STATE = "/var/lib/pretest-ctl";
export const PASS_GAP_MS = 10 * 60_000;
export const RIGHTS_GAP_MS = 60 * 60_000;
export const APP_FILE = new URL("./app.json", import.meta.url);
// (the most PRs app.json may run at once: with path-aware CI (#11957) a typical PR needs 1 or 2 shards, not all of them, so
//  MAX_WORKERS' 128 VMs hold 64 two-shard PRs; a lane only waits for free workers, never adds VMs, so the ceiling
//  is no spend: app.json's lanes and workers, and the day's budget, still decide)
export const MAX_LANES = 64;
// (the most workers app.json may name: a 512 spot-vCPU quota / 4)
export const MAX_WORKERS = 128;
export function readApp(path = APP_FILE) {
  let text;
  try { text = readFileSync(path, "utf8"); } catch (e) { if (e?.code === "ENOENT") return null; throw e; }
  // (each number judged by its JSON text, not the value it parses to: an array, a string, 0, a sign, an exponent or a
  //  fraction, even one that rounds to an integer such as 1.0000000000000001, is refused: Codex on #4381)
  // (the sources by holder, so a nested object's field can't stand in for a top-level one)
  const sources = new Map();
  let j;
  try {
    j = JSON.parse(text, function (k, v, c) {
      if (!sources.has(this)) sources.set(this, Object.create(null));
      sources.get(this)[k] = c?.source;
      return v;
    });
  } catch { throw new Error("ci/pretest/app.json isn't JSON"); }
  if (j === null || typeof j !== "object" || Array.isArray(j)) throw new Error("ci/pretest/app.json isn't an object");
  const src = sources.get(j) ?? Object.create(null);
  const num = (k, max) => typeof src[k] === "string" && /^[1-9][0-9]*$/.test(src[k]) && Number(src[k]) <= max;
  if (!num("app_id", 999_999_999_999)) throw new Error("ci/pretest/app.json: app_id isn't the App's number");
  if (j.installation_id !== undefined && !num("installation_id", 999_999_999_999)) throw new Error("ci/pretest/app.json: installation_id isn't the installation's number");
  if (j.kms_key_version !== undefined && !num("kms_key_version", 9999)) throw new Error("ci/pretest/app.json: kms_key_version isn't 1 to 9999");
  if (j.shadow !== undefined && typeof j.shadow !== "boolean") throw new Error("ci/pretest/app.json: shadow isn't true or false");
  // (lanes: how many PRs at once, 1 to MAX_LANES; absent: 1. Each takes up to 11 of the workers, its shards waiting for free ones)
  if (j.lanes !== undefined && !(num("lanes", MAX_LANES))) throw new Error(`ci/pretest/app.json: lanes isn't 1 to ${MAX_LANES}`);
  // (workers: the VMs at once, 1 to MAX_WORKERS (the project's spot-vCPU quota / 4 must hold them); absent: vm.mjs's 32)
  if (j.workers !== undefined && !(num("workers", MAX_WORKERS))) throw new Error(`ci/pretest/app.json: workers isn't 1 to ${MAX_WORKERS}`);
  return { appId: src.app_id, installationId: j.installation_id === undefined ? null : src.installation_id, kmsKeyVersion: j.kms_key_version === undefined ? 1 : Number(src.kms_key_version), shadow: j.shadow === true, lanes: j.lanes === undefined ? 1 : Number(src.lanes), ...(j.workers === undefined ? {} : { workers: Number(src.workers) }) };
}
export function unitArgs(app, state = STATE) {
  return { ...unitArgsOnly(app, state), lanes: app?.lanes ?? 1, ...(app?.workers ? { workers: app.workers } : {}) };
}
function unitArgsOnly(app, state) {
  return parseArgs(["--bare", join(state, "bare.git"), "--master-checkout", join(state, "master"), "--out", join(state, "runs.jsonl"),
    "--ledger", join(state, "ledger.jsonl"),
    ...(app ? ["--post", "--app-id", app.appId, "--kms-key-version", String(app.kmsKeyVersion ?? 1), ...(app.installationId ? ["--installation-id", app.installationId] : []), ...(app.shadow === true ? ["--shadow"] : [])] : [])]);
}
// (the bare repository and master's checkout, made empty the first time: the controller fetches into both)
export function ensureRepos(a) {
  for (const [dir, bare] of [[a.bare, true], [a.masterCheckout, false]]) {
    if (existsSync(join(dir, bare ? "HEAD" : ".git"))) continue;
    mkdirSync(dir, { recursive: true });
    const r = spawnSync("git", ["init", "-q", ...(bare ? ["--bare"] : []), dir], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git init ${dir} failed`);
  }
}
// Passes, one at a time: a failed pass is logged and the next one comes as usual, except after GCP refused the
// controller a right (the project isn't as set up), when the next waits RIGHTS_GAP_MS for a person to look
export async function serve(a, deps, { sleep, passes = Infinity, log = console.log }) {
  for (let i = 0; i < passes; i++) {
    let gap = PASS_GAP_MS;
    try {
      await pass(a, { ...deps, log });
    } catch (e) {
      // (500: a refusal of rights carries GCP's own words, clipped at 300 by the controller)
      const why = String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 500);
      log(`service: the pass failed: ${why}`);
      if (/refused a right/.test(why)) gap = RIGHTS_GAP_MS;
    }
    if (i + 1 < passes) await gapWithTrains(a, deps, { sleep, gap, log });
  }
}
// The gap between passes, with the train requests looked at every TRAIN_POLL_MS (git ls-remote; the API only for a
// new request's rules), so a train waits minutes, not a pass
export const TRAIN_POLL_MS = 2 * 60_000;
export async function gapWithTrains(a, deps, { sleep, gap, log }) {
  // (no trains in the rights cooldown: nothing starts until a person has looked)
  if (!deps.trains || gap >= RIGHTS_GAP_MS) return sleep(gap);
  for (let left = gap; left > 0; left -= TRAIN_POLL_MS) {
    await sleep(Math.min(left, TRAIN_POLL_MS));
    if (deployWaiting(dirname(a.out))) continue;
    try {
      await passTrains(readDone(a), { ...deps, log, waiting: () => deployWaiting(dirname(a.out)) && "a deploy is waiting" });
    } catch (e) {
      log(`service: the trains' look failed: ${String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 200)}`);
      if (/refused a right/.test(String(e?.message ?? e))) return sleep(RIGHTS_GAP_MS);
    }
  }
}

// ---- a deploy waiting: pretest-deploy (the GCP setup script, part 9) leaves `deploy-pending` in the state directory
// while it defers to a run, and removes it when it deploys.  While it's there, no new run starts (a PR's or a
// train's), so the deploy goes in the gap after the run in flight (the coordinator, Dec 8: a pending deploy waits for the
// run to end; the deploys pending meanwhile are one, of master's newest commit).  Believed only as a regular file,
// never a link, and only DEPLOY_PENDING_MS from its last change: a deploy that stopped looking can't stop the runs.
export const DEPLOY_PENDING = "deploy-pending";
export const DEPLOY_PENDING_MS = 15 * 60_000;
export function deployWaiting(state, now = Date.now) {
  try {
    const st = lstatSync(join(state, DEPLOY_PENDING));
    // (only one touched in the last DEPLOY_PENDING_MS, a minute of clock skew allowed: a marker dated in the future is
    //  no marker, so it can't hold runs back indefinitely)
    const age = now() - st.mtimeMs;
    return st.isFile() && age < DEPLOY_PENDING_MS && age > -60_000;
  } catch {
    return false;
  }
}

// ---- a run in flight, marked for the deploy: `busy` in the state directory holds this process's pid while f runs
// (pretest-deploy believes it only while that pid is the controller unit's own, so a marker left by a dead process
// defers nothing), and `busy-since` the run's start in Unix seconds: the deploy waits for a run only within the run's
// own budget (controller.mjs RUN_BUDGET_MIN), counted from that start, never from the first deferral (the coordinator,
// Dec 8).  (busy stays the pid alone, so a deploy that reads only it works as before)
export const BUSY = "busy";
export const BUSY_SINCE = "busy-since";
// (f also gets the start on the budget's clock (steady: C.steadyNow), read at the same moment, for the controller's
//  deadline: Codex on #6305)
// (with lanes, several runs at once: busy stays while any is in flight, and busy-since is the NEWEST run's start, so
//  the deploy's wait (140 min from busy-since) covers every run's own 120-minute budget: a deploy never reaps a run
//  within its budget (the coordinator, Dec 8); gone when the last one ends)
const inFlight = new Map();
// (each marker written whole, through a temporary file and a rename, so a reader never sees it empty: Codex #4)
const writeWhole = (f, text) => {
  const t = `${f}.tmp-${process.pid}`;
  writeFileSync(t, text, { mode: 0o644 });
  // (a rename that fails leaves no temporary file behind: Codex's final round on #6430)
  try { renameSync(t, f); } catch (e) { rmSync(t, { force: true }); throw e; }
};
export async function marked(state, f, { pid = process.pid, now = Date.now, steady = C.steadyNow } = {}) {
  const p = join(state, BUSY), q = join(state, BUSY_SINCE);
  const started = now(), budgetStart = steady();
  const runs = inFlight.get(state) ?? new Map();
  const me = Symbol("run");
  const write = () => {
    writeWhole(q, `${Math.floor(Math.max(...runs.values()) / 1000)}\n`);
    writeWhole(p, `${pid}\n`);
  };
  const clear = () => {
    runs.delete(me);
    if (runs.size) { try { write(); } catch { /* (the runs in flight keep the markers they had) */ } return; }
    inFlight.delete(state);
    // (each removed on its own, busy-since first: one that can't be removed (busy made a directory) never keeps the other)
    for (const f of [q, p]) { try { rmSync(f, { force: true }); } catch { /* (left: the deploy reads busy only with the unit's pid) */ } }
  };
  inFlight.set(state, runs);
  runs.set(me, started);
  // (a marker that couldn't be written: this run isn't tracked, and nothing of it stays behind: Codex #5)
  try { write(); } catch (e) { clear(); throw e; }
  try {
    // (f gets the run's start, so the controller's budget counts from the same moment as the deploy's wait)
    return await f(started, budgetStart);
  } finally {
    clear();
  }
}
// (one at a time: the lanes' shared steps (the preflight, a PR's fetch, merge and plan, a whole train) run under it)
export function lock() {
  let tail = Promise.resolve();
  return (fn) => {
    const next = tail.then(() => fn());
    tail = next.then(() => {}, () => {});
    return next;
  };
}

// ---- the workers an earlier process left: a restart (a deploy, a crash) drops the runs in flight, but their VMs run
// on until GCP's lifetime limit.  Deleted here: only a VM vm.live() lists (named pretest-w-*), labeled purpose
// pretest-worker with a run id whose name it carries (pretest-w-<run>-<shard>), of a run not in `own`, and created
// before `started`; never one without a creation time.  Each is logged, and recorded with its reason (record: a line
// for runs.jsonl, which the service's own reading skips, as it has no head); a failed delete is logged and left to the
// lifetime limit.  -> the names deleted
export const REAP_CONFIRM_TRIES = 6;
export const REAP_CONFIRM_MS = 10_000;
export async function reapOrphans(vm, { started, own = new Set(), log = console.log, record = () => {}, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (!Number.isFinite(started)) throw new Error("reapOrphans needs the process's start time");
  const gone = [], deleted = [];
  let candidates = 0;
  for (const v of await vm.live()) {
    const run = String(v.labels?.run ?? "");
    const shard = v.name.startsWith(`pretest-w-${run}-`) ? v.name.slice(`pretest-w-${run}-`.length) : "";
    if (!NAME.test(v.name) || v.labels?.purpose !== "pretest-worker" || !RUN_ID.test(run) || !SHARD.test(shard)) continue;
    if (own.has(run) || !Number.isFinite(v.created) || v.created >= started) continue;
    candidates++;
    try {
      await vm.destroy(v.name);
      deleted.push({ name: v.name, run, created: v.created });
    } catch (e) {
      log(`reap: ${v.name} (run ${run}): the delete failed, left to its lifetime limit: ${String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 200)}`);
    }
  }
  // (a delete is believed only once the VM is gone from the listing: an operation that ended in an error, or a VM still
  //  there, isn't a reap, and gets no record)
  // (a delete may still be running (a PENDING operation): the listing is read again, REAP_CONFIRM_MS apart, until
  //  every deleted VM is gone or REAP_CONFIRM_TRIES readings are done; only a reading that answered counts)
  let still = null;
  for (let i = 0; deleted.length && i < REAP_CONFIRM_TRIES; i++) {
    if (i) await sleep(REAP_CONFIRM_MS);
    try { still = new Set((await vm.live()).map((v) => v.name)); } catch { continue; }
    if (deleted.every((d) => !still.has(d.name))) break;
  }
  for (const d of deleted) {
    if (still == null || still.has(d.name)) {
      log(`reap: ${d.name} (run ${d.run}): the delete returned, but ${still == null ? "the listing couldn't be read to confirm it" : "it's still listed"}: left to its lifetime limit`);
      continue;
    }
    gone.push(d.name);
    log(`reap: ${d.name} (run ${d.run}, created ${new Date(d.created).toISOString()}, before this process): deleted`);
    try { record({ v: 1, event: "reap", vm: d.name, run: d.run, created: new Date(d.created).toISOString(), at: new Date(now()).toISOString(), why: "left by an earlier process" }); } catch { /* (a record never costs the reap) */ }
  }
  // (clean: the listing answered and every earlier process's worker is confirmed gone, so none of its heads can still be
  //  running; a replay starts a cut-off head again only after a clean reap (Codex on #12059))
  gone.clean = gone.length === candidates;
  return gone;
}

// ---- a replay (coordinator's ruling, Dec 10; the security review SEC A with conditions; the replay review's receipts): a frozen list committed in
// the repository at ci/pretest/replay/<name>.jsonl, run once by the deployed service after a re-bake. Its first line is
// the header {"kind": "pretest-replay", "lanes": <=24, "max_runs": <=40, "usd_cap": <=60, "image": "pretest-img-...",
// "ci_local": "<sha>"}; every other line is one head, {"pr", "head", "base", "tree", ...GitHub's run receipts}. Each head
// is measured at its pinned head against its pinned base (controller --pins: GitHub's tested tree or no measurement),
// on exactly the header's image, record only (never posted). A done marker, keyed by the list's sha256, makes it once.
export const REPLAY_LIMITS = { lanes: 24, max_runs: 40, usd_cap: 60 };
export const REPLAY_DONE = (sha) => `replay-done-${sha}`;
export function readReplay(path) {
  const raw = readFileSync(path);
  const sha256 = createHash("sha256").update(raw).digest("hex");
  const lines = raw.toString("utf8").split("\n").filter((l) => l.trim());
  let h;
  try { h = JSON.parse(lines[0] ?? ""); } catch { throw new Error("the replay list's first line isn't JSON"); }
  if (h?.kind !== "pretest-replay") throw new Error("the replay list's first line isn't its header");
  for (const k of ["lanes", "max_runs", "usd_cap"]) {
    if (!(Number.isFinite(h[k]) && h[k] > 0 && h[k] <= REPLAY_LIMITS[k])) throw new Error(`the replay header's ${k} is above its limit (${REPLAY_LIMITS[k]}) or missing`);
  }
  if (!Number.isInteger(h.lanes) || !Number.isInteger(h.max_runs)) throw new Error("the replay header's lanes and max_runs are whole numbers");
  if (!/^pretest-img-[a-z0-9-]+$/.test(String(h.image))) throw new Error("the replay header names no pretest-img image");
  if (!/^[0-9a-f]{40}$/.test(String(h.ci_local))) throw new Error("the replay header's ci_local isn't a full sha");
  const pins = [];
  const seen = new Set();
  for (const [i, l] of lines.slice(1).entries()) {
    let o;
    try { o = JSON.parse(l); } catch { throw new Error(`replay line ${i + 2} isn't JSON`); }
    if (!Number.isInteger(o?.pr) || o.pr < 1 || ![o.head, o.base, o.tree].every((x) => /^[0-9a-f]{40}$/.test(String(x)))) throw new Error(`replay line ${i + 2} isn't {pr, head, base, tree}`);
    if (seen.has(o.pr)) throw new Error(`replay names PR ${o.pr} twice`);
    seen.add(o.pr);
    pins.push({ pr: o.pr, head: o.head, base: o.base, tree: o.tree });
  }
  if (!pins.length) throw new Error("the replay list has no heads");
  if (pins.length > h.max_runs) throw new Error(`the replay list has ${pins.length} heads, more than its max_runs ${h.max_runs}`);
  return { header: h, pins, sha256 };
}
// Runs one list: refused (and not marked done) unless the family's newest image is the header's; at most header.lanes
// at once; no new head once the spend since the start reaches usd_cap (the day's ledger, as the workers' own cap reads
// it). Each head through the controller with its pin; the lines go to runs.jsonl as usual, with replay.pins_sha256.
export async function runReplay(a, d, file, { log = console.log, reapClean = false } = {}) {
  const { header, pins, sha256 } = readReplay(file);
  const done = join(dirname(a.out), REPLAY_DONE(sha256));
  if (existsSync(done)) return { skipped: "done" };
  const newest = await d.newestImage();
  if (newest !== header.image) {
    log(`replay ${sha256.slice(0, 12)}: the newest image is ${newest}, not the list's ${header.image}: not run`);
    return { skipped: "image" };
  }
  // (the image's own sha is the baked runner's revision: the header's ci_local must be it (Codex on #9917))
  if (!header.image.endsWith(`-${header.ci_local.slice(0, 8)}`)) {
    log(`replay ${sha256.slice(0, 12)}: the header's ci_local ${header.ci_local.slice(0, 8)} isn't the image's own sha: not run`);
    return { skipped: "ci_local" };
  }
  // (heads at once: the header's lanes, but never more than the workers hold whole: each head's shards wait for free VMs
  //  inside the head's own run budget, so a head waiting on another head's VMs would end as infra (run_budget), be
  //  counted as started and never run again. The cap: floor(workers / shards per head); without a whole worker count
  //  the list isn't run (nor marked done))
  const perHead = shardsOf(a);
  const fit = Number.isInteger(d.workers) && d.workers > 0 ? Math.floor(d.workers / perHead) : 0;
  if (fit < 1) {
    log(`replay ${sha256.slice(0, 12)}: ${d.workers ?? "no"} workers can't hold one head's ${perHead} shards: not run`);
    return { skipped: "workers" };
  }
  const width = Math.min(header.lanes, fit);
  log(`replay ${sha256.slice(0, 12)}: ${pins.length} heads, ${width} at once (lanes ${header.lanes}, ${d.workers} workers / ${perHead} shards), cap $${header.usd_cap}, image ${header.image}`);
  // (progress kept in state, keyed by the list's sha256: which heads were started and when the list first started. A
  //  restart (a deploy) resumes after the heads already started, never starting one twice, and the window's spend is the
  //  workers' spend since that first start, from the ledger, so neither a restart nor a new UTC day resets the cap (the replay review
  //  on #9917))
  // (and which heads ended (finished: a result or an error, either way its run is over). A head started but not ended
  //  was cut off with its process (a crash, a kill, ctl-1 itself preempted). It is started again, once (requeued), only
  //  when it has no result line in runs.jsonl for this list (a kill after the result was written is an end) and this
  //  process's start reaped every earlier worker, confirmed gone (reapClean), so the old attempt can't still be running.
  //  Otherwise, and for a head lost a second time, it ends with no result, so a head that takes its process down can't
  //  loop the list's spend. A progress file from before "finished" keeps the old rule: every started head counts as
  //  ended (coordinator, Dec 11; Codex on #12059))
  const progressFile = join(dirname(a.out), `replay-progress-${sha256}.json`);
  let progress = { since: Date.now(), started: [], finished: [], requeued: [] };
  try {
    const p = JSON.parse(readFileSync(progressFile, "utf8"));
    if (Number.isFinite(p?.since) && Array.isArray(p?.started)) {
      progress = { ...p, finished: Array.isArray(p.finished) ? p.finished : [...p.started], requeued: Array.isArray(p.requeued) ? p.requeued : [] };
    }
  } catch { /* (first start) */ }
  const unended = progress.started.filter((pr) => !progress.finished.includes(pr));
  if (unended.length) {
    // (the results read must be complete to trust a missing result: a runs file that can't be read (anything but ENOENT,
    //  no file yet) or a line naming this list that doesn't parse (a torn write, with a result maybe joined to it)
    //  starts nothing again (Codex on #12059))
    const recorded = new Set();
    let resultsRead = true;
    try {
      for (const l of readFileSync(a.out, "utf8").split("\n")) {
        if (!l.includes(sha256)) continue;
        try { const o = JSON.parse(l); if (o?.replay?.pins_sha256 === sha256 && Number.isInteger(o.pr)) recorded.add(o.pr); } catch { resultsRead = false; }
      }
    } catch (e) { if (e?.code !== "ENOENT") resultsRead = false; }
    const lost = unended.filter((pr) => !recorded.has(pr) && !progress.requeued.includes(pr));
    if (lost.length && reapClean && resultsRead) {
      progress.requeued.push(...lost);
      progress.started = progress.started.filter((pr) => !lost.includes(pr));
      log(`replay ${sha256.slice(0, 12)}: ${lost.length} started head(s) never ended (a process cut off): requeued once, to start again if the cap and the day's budget allow`);
    } else if (lost.length) {
      log(`replay ${sha256.slice(0, 12)}: ${lost.length} started head(s) never ended, but ${reapClean ? "runs.jsonl couldn't be read whole" : "the earlier workers aren't confirmed gone"}: not started again`);
    }
    // (every head still started and not finished ends here: its result recorded, lost twice, or not safe to start again)
    for (const pr of progress.started) if (!progress.finished.includes(pr)) progress.finished.push(pr);
  }
  const saveProgress = () => writeWhole(progressFile, JSON.stringify(progress) + "\n");
  saveProgress();
  const todo = pins.filter((p) => !progress.started.includes(p.pr));
  let next = 0, ran = 0, failed = 0, stopped = null, active = 0;
  // (a head's end wakes the lanes waiting for the day's budget to cover one more head)
  let waiters = [], ends = 0;
  const ended = () => { ends++; const w = waiters; waiters = []; for (const r of w) r(); };
  const lane = async () => {
    for (;;) {
      if (stopped) return;
      // (a spend or deploy read that fails stops new heads, never the lanes already running: the list waits for every
      //  started head before it returns, so the live pass never starts beside replay runs (the replay review on #9917))
      // (the heads ended so far, before the reads: a head that ends while a read is pending frees its reserve but its spend
      //  may not be in that read, so the reads are taken again (the replay review on #10395))
      const endsBefore = ends;
      let spentNow, waiting;
      try { spentNow = await d.spentSince(progress.since); waiting = d.deployWaiting?.(); } catch (e) { stopped ??= `a spend or deploy read failed: ${String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 120)}`; return; }
      // (a spend that isn't a finite number is a read that failed, never "nothing spent" (the security review on #10395))
      if (!Number.isFinite(spentNow)) { stopped ??= "a spend or deploy read failed: the spend isn't a number"; return; }
      if (spentNow >= header.usd_cap) { stopped ??= `the cap ($${header.usd_cap}) is reached`; return; }
      // (the heads in flight and the new one, each at its worst (runReserveUsd, as a live lane reserves), must fit both
      //  in what's left of usd_cap and in the day's budget left: the workers' own check only refuses once a day is spent,
      //  so without this a wave of 16 heads could pass either cap by up to 16 heads' cost (Codex on #10395))
      let dayLeft;
      try { dayLeft = await d.budget(); } catch (e) { stopped ??= `a spend or deploy read failed: ${String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 120)}`; return; }
      if (ends !== endsBefore) continue;
      // (the reserve counted after the last await, with the heads in flight as they are now: no await between it and the
      //  head's admission below, so two lanes can't both pass on the same count; and no head ended since the reads, so
      //  every head not in flight is in the spend read)
      const need = runReserveUsd(perHead) * (active + 1);
      if (!holdsUsd(header.usd_cap - spentNow, need)) {
        if (active > 0) { await new Promise((r) => waiters.push(r)); continue; }
        stopped ??= `the cap ($${header.usd_cap}) would be passed`; return;
      }
      if (!holdsUsd(dayLeft, need)) {
        // (heads in flight: wait for one to end (its reservation is freed), then read again; none: the day's budget is
        //  spent, so the list stops, not marked done, and resumes at the next start)
        if (active > 0) { await new Promise((r) => waiters.push(r)); continue; }
        stopped ??= "the day's budget is spent"; return;
      }
      // (a deploy waiting: no new head, as the live pass (Codex on #9917))
      if (waiting) { stopped ??= "a deploy of master is waiting"; return; }
      // (the shared stop checked again after the awaits: another lane's read may have failed or hit the cap meanwhile, and
      //  no head starts after that (the replay review on #9917))
      if (stopped) return;
      // (the index taken only after the awaits, so two lanes never take one pin, nor one past the end (Codex on #9917))
      if (next >= todo.length) return;
      const p = todo[next++];
      progress.started.push(p.pr);
      saveProgress();
      active++;
      try { await d.replayOne(p, { sha256, image: header.image }); ran++; } catch (e) { failed++; log(`replay ${sha256.slice(0, 12)}: PR ${p.pr}: ${String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 200)}`); }
      // (the end is saved, but a write that fails (a full disk) never stops the lane or strands one waiting: the head is
      //  over either way, and at a restart its result line marks it ended (Codex on #12059))
      progress.finished.push(p.pr);
      try { saveProgress(); } catch (e) { log(`replay ${sha256.slice(0, 12)}: PR ${p.pr}: its end couldn't be saved: ${String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 120)}`); }
      active--; ended();
    }
  };
  await Promise.allSettled(Array.from({ length: Math.max(1, Math.min(width, todo.length)) }, lane));
  // (a deploy that stopped it: not done, so the next start runs the rest of the list again)
  if (stopped === "a deploy of master is waiting" || stopped === "the day's budget is spent" || String(stopped ?? "").startsWith("a spend or deploy read failed")) {
    log(`replay ${sha256.slice(0, 12)}: ${ran} run, stopped (${stopped}): not marked done, resumes at the next start`);
    return { ran, failed, stopped };
  }
  const summary = { v: 1, event: "replay", pins_sha256: sha256, image: header.image, heads: pins.length, ran, failed, stopped, at: new Date().toISOString() };
  appendFileSync(a.out, JSON.stringify(summary) + "\n");
  writeFileSync(done, JSON.stringify(summary) + "\n", { mode: 0o644 });
  log(`replay ${sha256.slice(0, 12)}: ${ran} of ${pins.length} run, ${failed} failed${stopped ? ` (stopped: ${stopped})` : ""}`);
  return { ran, failed, stopped };
}

// The live dependencies: the API, and the controller measuring one PR at the head chosen; each measurement marked busy
export async function deps(a, { started = Date.now() } = {}) {
  const { vm, post, check } = await C.wire(a);
  const state = dirname(a.out);
  // (run ids, the run's start and busy-since on the wall clock; only the budget runs on the steady clock (controller.mjs
  //  steadyNow), so a wall-clock step can't stretch a run and the deploy's wall-clock reading of busy-since stays exact)
  // (lanes: the preflight and each PR's fetch, merge and plan one at a time (they share the bare repository, master's
  //  checkout and the preflight VM's name), and a train whole, under the one lock; the shards run side by side)
  const prep = lock();
  const measure = (pr, head) => marked(state, async (started, budgetStart) => (await C.main({ ...a, prs: [pr], expect: new Map([[pr, head]]), runStarted: started, budgetNow: C.steadyNow, budgetStart, prep }, vm, console.log, Date.now, undefined, C.runPreflight, post)) > 0);
  // (a replay's head: the controller with its pin, on a VM client that boots only the list's image, never posted)
  const vmModule = await import(a.vm);
  // (one pinned client for the whole list, so its worker cap and capacity reads are shared by every lane, as the live
  //  pass's one client is (Codex on #9917))
  const pinnedVms = new Map();
  const pinnedVm = (image) => { if (!pinnedVms.has(image)) pinnedVms.set(image, C.makeVm(vmModule, { ...a, pinImage: image })); return pinnedVms.get(image); };
  const replayOne = (p, { sha256, image }) => marked(state, async (started, budgetStart) => C.main({ ...a, post: false, prs: [p.pr], pinned: new Map([[p.pr, { head: p.head, base: p.base, tree: p.tree }]]), pinsSha256: sha256, runStarted: started, budgetNow: C.steadyNow, budgetStart, prep }, pinnedVm(image), console.log, Date.now, undefined, C.runPreflight, null));
  return {
    list: () => listOpen(), get: (n) => getPull(n), measure, replayOne, newestImage: () => vm.newestImage(),
    // (the workers' cap the pinned client enforces: a replay runs no more heads at once than it holds whole)
    workers: a.workers ?? vmModule.DEFAULTS?.workers,
    deployWaiting: () => deployWaiting(state), spentSince: (t) => vm.spentSince(t),
    // (the day's budget left, for a lane beyond the first)
    budget: async () => (await vm.capacity()).dayUsdLeft,
    trains: () => T.listTrains(() => T.lsRemote(a.repo)), guard: (id) => T.guarded(id),
    measureTrain: (t) => prep(() => marked(state, (started, budgetStart) => T.measureTrain({ ...a, runStarted: started, budgetNow: C.steadyNow, budgetStart }, vm, t, { check, text: G.trainCheck }))),
    // (at the unit's start no run is this process's own yet)
    reap: (log) => reapOrphans(vm, { started, log, record: (o) => appendFileSync(a.out, JSON.stringify(o) + "\n") }),
  };
}

// The installed unit's start (controller.mjs with no arguments): its arguments, its repositories, then passes forever.
// (state: $PRETEST_CTL_STATE for a trial run, made absolute; the parts are arguments so a test can drive it)
export async function unit({ state = process.env.PRETEST_CTL_STATE || STATE, app = readApp, makeDeps = deps, run = serve, sleep, log = console.log, now = Date.now, replayDir = REPLAY_DIR } = {}) {
  const started = now();
  const a = unitArgs(app(), resolve(state));
  log(`controller: the service, ${a.post ? `posting as App ${a.appId}${a.shadow ? " (shadow: neutral)" : " (gating: success or failure)"}` : "not posting (no ci/pretest/app.json)"}`);
  ensureRepos(a);
  // (a marker an earlier process left: nothing of this one is in flight yet)
  rmSync(join(dirname(a.out), BUSY), { force: true });
  rmSync(join(dirname(a.out), BUSY_SINCE), { force: true });
  const d = await makeDeps(a, { started });
  // (the earlier process's workers, before this one starts any; a failed look is logged, never the end of the service)
  let reapClean = false;
  if (d.reap) {
    try { reapClean = (await d.reap(log))?.clean === true; } catch (e) { log(`reap: the look failed: ${String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 200)}`); }
  }
  // (any replay list in ci/pretest/replay/ not yet done, before the passes; a list that can't be read or run is logged,
  //  never the end of the service)
  if (d.replayOne) {
    for (const f of replayLists(replayDir)) {
      try { await runReplay(a, d, f, { log, reapClean }); } catch (e) { log(`replay ${f}: ${String(e?.message ?? e).replace(/[^\x20-\x7e]/g, "?").slice(0, 200)}`); }
    }
  }
  await run(a, d, { sleep, log });
}
export const REPLAY_DIR = new URL("./replay/", import.meta.url);
export function replayLists(dir = REPLAY_DIR) {
  // (a list's exclusions file, <name>.jsonl.exclusions.jsonl, is its record, not a list)
  try { return readdirSync(dir).filter((f) => /^[a-z0-9][a-z0-9._-]*\.jsonl$/.test(f) && !f.endsWith(".exclusions.jsonl")).sort().map((f) => join(dir instanceof URL ? fileURLToPath(dir) : dir, f)); } catch { return []; }
}

export function parseArgs(argv) {
  let max = 4;
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--max" && i + 1 < argv.length) max = Number(argv[++i]);
    else if (argv[i] === "--prs") throw new Error("--prs is the service's to choose");
    else rest.push(argv[i]);
  }
  if (!Number.isInteger(max) || max < 1 || max > 50) throw new Error("--max is 1 to 50");
  const a = C.parseArgs([...rest, "--prs", "1"]);
  delete a.prs;
  return { ...a, max };
}

// (whether node was started with this file: node's own import.meta.main where it has one (24.2+); ctl-1 runs ci/pretest
//  through /opt/pretest-ctl/current, a link that a deploy may swap while it starts)
const isMain = () => {
  if (typeof import.meta.main === "boolean") return import.meta.main;
  // (an older node: its entry's URL is argv[1] as given under --preserve-symlinks-main, else argv[1]'s real path; only
  //  that one is compared, so the entry and a copy of it imported by its other path are never both main)
  const keep = [...process.execArgv, ...(process.env.NODE_OPTIONS ?? "").split(/\s+/)].includes("--preserve-symlinks-main");
  try { return import.meta.url === pathToFileURL(keep ? process.argv[1] : realpathSync(process.argv[1])).href; } catch { return false; }
};
if (isMain()) {
  let a;
  try {
    a = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`service: ${e.message}`);
    process.exit(2);
  }
  try {
    ensureRepos(a);
    await pass(a, await deps(a));
  } catch (e) {
    console.error(`service: ${e.message}`);
    process.exit(1);
  }
}
