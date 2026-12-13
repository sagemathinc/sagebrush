#!/usr/bin/env node
// The flake quarantine (design: a test that fails merge groups it doesn't belong to stops failing them, and is named and
// tracked): test/quarantine.json lists the quarantined tests, and the CI steps that run them read it here, so no test
// file is ever edited to quarantine a test.  A quarantined test is skipped in pull request, merge group and push runs,
// and still runs in the long tier (the nightly), where its result is reported.
//
//   node scripts/quarantine.mjs check     the list is well formed; an entry past its expiry is reported (a warning, never
//                                         a failure: it keeps its skip until someone decides, which it comes to)
//   node scripts/quarantine.mjs run [--shard K/N] -- CMD... --files FILE...
//                                         runs CMD (node --test and its options) on the files, or on shard K of N of
//                                         them (packed by the recorded seconds in test/node-test-weights.json, the
//                                         heaviest first into the shard node --test would finish soonest with it, at
//                                         SHARD_SLOTS slots, the same on every runner whatever its own CPUs or
//                                         --test-concurrency; a file not recorded weighs the median; each file runs in
//                                         exactly one shard, so a shard that can't read or parse the weights, or finds
//                                         no {file: seconds} object there, fails rather than plan alone by another rule):
//                                         the files without a quarantined test in one run, and each file with one in a
//                                         run of its own, with --test-skip-pattern=^name$ for its entries (the name
//                                         exactly, as a test's own name or its full nested name).  node --test applies
//                                         a skip pattern to every file of its run, so a skip never shares a run with
//                                         another file: a test of the same name elsewhere always runs.  Fails when any
//                                         run fails; never runs CMD without files (node --test would find its own).
//   node scripts/quarantine.mjs python -- PROGRAM SCRIPT [ARGS...]
//                                         runs PROGRAM SCRIPT ARGS (python3 engine/py/test_x.py), unless SCRIPT is a
//                                         python entry: then it says so and succeeds (the whole script skipped)
//   node scripts/quarantine.mjs nextest   cargo-nextest's arguments, NUL-separated: -E and one filter excluding every
//                                         rust entry, or nothing
//
// SB_QUARANTINE=off (the long tier) prints no arguments: every test runs.  The skipped tests are listed on stderr, so the
// job's log says what didn't run.
//
// An entry: {suite, name, file?, binary?, issue, since, expires, evidence}.  suite is node, rust or web; name is the
// test's name (a rust name is its path, a::b::c; a web name is its suite's script, the whole suite skipped by
// scripts/web-tests.mjs in a pull request's or merge group's run); file is a node test's file (dist/test/x.test.js), binary a rust test's
// nextest binary id, which narrows the filter to it; issue is the issue tracking it; since and expires are dates
// (YYYY-MM-DD), expires at most 7 days after since; evidence is the failed runs' ids.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { normalize } from "node:path/posix";
import { fileURLToPath } from "node:url";

export const LIST = fileURLToPath(new URL("../test/quarantine.json", import.meta.url));
export const WEIGHTS = fileURLToPath(new URL("../test/node-test-weights.json", import.meta.url));
export const MAX_DAYS = 7;
// The slots the shards are planned at (CI's runners' 4 CPUs): a constant, never the runner's own --test-concurrency or
// CPU count, since every shard's runner plans all N shards and keeps its own, so runners planning at different slots
// would leave some files in no shard and others in two (#6572).
export const SHARD_SLOTS = 4;
const SUITES = new Set(["node", "rust", "web", "python"]);
// The security suites and files that never leave the gate whole (SEC review of #14357): a web entry names its whole
// suite, so none of these suites can be listed until web entries can name one test; a node entry for one flaky test
// in a protected file may be listed by that test's name, but never the file as a whole.  scripts/test-quarantine.mjs
// is refused entirely, any entry naming it.
export const PROTECTED = new Set([
  "web/test-app-sri.mjs",
  "web/cloud/keys/test-signer-page.mjs",
  "web/cloud/share/test-signer-sessions.mjs",
  "web/cloud/lti/test-lti.mjs",
  "web/share/test-lti-open.mjs",
  "scripts/test-quarantine.mjs",
  "dist/test/security.test.js",
  // (engine-cpython's scripts that guard security: the pairing server against its attackers, the workspace tools'
  //  argument checks and size limits before the page, the chat adapter's tool approvals, and the resource limits
  //  and memory guards; a python entry is its whole script, so these are never listed)
  "engine/py/test_pairing.py",
  "engine/py/test_workspace_tools.py",
  "engine/py/test_chat.py",
  "engine/py/test_limits.py",
  "engine/py/test_memguard.py",
  "engine/py/test_capacity.py",
  // (the MCP server: an externally reachable interface, and its run deadlines are resource limits)
  "engine/py/test_mcp.py",
]);
const KEYS = new Set(["suite", "name", "file", "binary", "issue", "since", "expires", "evidence"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// (a rust test's path, and a nextest binary id: nothing a filter expression would read as syntax)
const RUST_NAME = /^[A-Za-z_][A-Za-z0-9_]*(::[A-Za-z_][A-Za-z0-9_]*)*$/;
const BINARY = /^[A-Za-z0-9_-]+(::[A-Za-z0-9_-]+)?(\/[A-Za-z0-9_-]+)?$/;
const NODE_FILE = /^(dist\/test|target)\/[A-Za-z0-9._-]+\.test\.js$/;
// (a web suite's name is its script, as scripts/web-tests.mjs finds it: web/**/test-*.mjs or scripts/test-*.mjs)
const WEB_SUITE = /^(web(\/[A-Za-z0-9._-]+)*\/|scripts\/)test-[A-Za-z0-9._-]+\.mjs$/;
// (a python name is the script a CI step runs with `node scripts/quarantine.mjs python -- python3 SCRIPT`: the whole
//  script skipped, engine/py/test_*.py and the like)
const PY_SCRIPT = /^(engine\/py|bench\/core|test|sage-tests)\/[A-Za-z0-9_][A-Za-z0-9._-]*\.py$/;
// The test files CI also runs outside `run` (a script or another workflow calls node --test on them itself, or a runner
// of its own runs them): a skip there would never apply, so an entry for one is refused.  scripts/test-quarantine.mjs
// checks this against every node --test in the workflows and their shell scripts.
export const UNWIRED = {
  "dist/test/native-select.test.js": "scripts/native-ci.sh",
  "dist/test/local-gateway.test.js": "scripts/native-ci.sh",
  "dist/test/doctest.test.js": "scripts/native-ci.sh",
  "dist/test/notebook-run.test.js": ".github/workflows/delegate-confine.yml",
};

const day = (s) => Date.parse(`${s}T00:00:00Z`) / 86400000;
// (a real calendar date written as YYYY-MM-DD: not 2026-02-30, which Date.parse rolls over, and not an array of one)
const isDate = (s) => typeof s === "string" && DATE.test(s) && Number.isFinite(day(s)) && new Date(day(s) * 86400000).toISOString().slice(0, 10) === s;

// The problems with a list (an array of entries), each a line; none when it is well formed.
export function problems(list) {
  if (!Array.isArray(list)) return ["the list is not an array"];
  const out = [], seen = new Set();
  list.forEach((e, i) => {
    const at = `entry ${i}${e && typeof e.name === "string" ? ` (${e.name})` : ""}`;
    if (!e || typeof e !== "object" || Array.isArray(e)) return out.push(`${at}: not an object`);
    for (const k of Object.keys(e)) if (!KEYS.has(k)) out.push(`${at}: unknown key ${k}`);
    if (!SUITES.has(e.suite)) out.push(`${at}: suite must be node, rust, web or python`);
    if (typeof e.name !== "string" || !e.name.trim() || e.name.length > 300 || /[\0\n\r]/.test(e.name)) out.push(`${at}: name must be one line, 1 to 300 characters`);
    else if (e.suite === "rust" && !RUST_NAME.test(e.name)) out.push(`${at}: a rust name is a test path, a::b::c`);
    else if (e.suite === "web" && (!WEB_SUITE.test(e.name) || e.name.split("/").some((seg) => seg === "." || seg === ".."))) out.push(`${at}: a web name is its suite's script, web/**/test-*.mjs or scripts/test-*.mjs`);
    else if (e.suite === "python" && !PY_SCRIPT.test(e.name)) out.push(`${at}: a python name is the script, engine/py/x.py, bench/core/x.py, test/x.py or sage-tests/x.py`);
    if (e.suite === "node" && !(typeof e.file === "string" && NODE_FILE.test(e.file))) out.push(`${at}: a node entry names its file, dist/test/x.test.js`);
    else if (e.suite === "node" && Object.hasOwn(UNWIRED, e.file)) out.push(`${at}: ${e.file} is also run by ${UNWIRED[e.file]}, which doesn't read the list`);
    if (e.suite !== "node" && "file" in e) out.push(`${at}: file is for node entries`);
    // (a security suite or file never leaves the gate whole; one flaky test inside a protected node file may, by its
    //  name, like any other; the quarantine's own test never, not one test of it)
    const wholeFile = typeof e.file === "string" && (e.name === e.file || e.name.endsWith("/" + e.file));
    if (e.name === "scripts/test-quarantine.mjs" || e.file === "scripts/test-quarantine.mjs") out.push(`${at}: scripts/test-quarantine.mjs checks the quarantine itself and never leaves the gate, not one test of it`);
    else if (PROTECTED.has(e.name) || (typeof e.file === "string" && PROTECTED.has(e.file) && wholeFile)) out.push(`${at}: ${PROTECTED.has(e.name) ? e.name : e.file} guards security and never leaves the gate whole: a flaky test in it is listed by its own name, or fixed`);
    if ("binary" in e && (e.suite !== "rust" || typeof e.binary !== "string" || !BINARY.test(e.binary))) out.push(`${at}: binary is a rust entry's nextest binary id`);
    if (!Number.isInteger(e.issue) || e.issue <= 0) out.push(`${at}: issue must be the tracking issue's number`);
    const dates = isDate(e.since) && isDate(e.expires);
    if (!dates) out.push(`${at}: since and expires must be dates, YYYY-MM-DD`);
    else if (!(day(e.expires) > day(e.since) && day(e.expires) - day(e.since) <= MAX_DAYS)) out.push(`${at}: expires must be 1 to ${MAX_DAYS} days after since`);
    if (!Array.isArray(e.evidence) || !e.evidence.length || !e.evidence.every((r) => Number.isInteger(r) && r > 0)) out.push(`${at}: evidence must list the failed runs' ids`);
    // (the same title in two files is two entries: each file's run skips its own)
    const key = `${e.suite}\0${e.name}\0${e.file ?? ""}\0${e.binary ?? ""}`;
    if (seen.has(key)) out.push(`${at}: listed twice`);
    seen.add(key);
  });
  return out;
}

// The entries past their expiry on a date (YYYY-MM-DD, today's by default).
export function expired(list, today = new Date().toISOString().slice(0, 10)) {
  return list.filter((e) => day(e.expires) < day(today));
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

const posix = (f) => normalize(f.replaceAll("\\", "/"));

// Shard [k, n] of the files: with weights ({file: seconds}), packed greedily (heaviest first, ties by path, into the
// shard that would finish soonest with it, ties to the least loaded, then the lowest), a file without a weight counting the median weight;
// without, every nth file from the kth.  A shard's finish is node --test's own schedule of it: the files in path order
// (node sorts them, whatever order they're given in), each started in the first of `slots` (its --test-concurrency;
// `run` plans at SHARD_SLOTS on every runner) to come free, so a heavy file late in path order is a long tail; with one slot, that's the least-loaded shard.
// Every file lands in exactly one shard, and the files keep their given order within it.
export function shardFiles(files, [k, n], weights = null, slots = 1) {
  if (!weights) return files.filter((_, i) => i % n === k - 1);
  const known = Object.values(weights).filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  const median = known.length ? known[known.length >> 1] : 1;
  const w = (f) => (Number.isFinite(weights[posix(f)]) && weights[posix(f)] >= 0 ? weights[posix(f)] : median);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  // (more slots than files change nothing, and a huge --test-concurrency mustn't size an array)
  const m = Math.max(1, Math.min(Number.isFinite(slots) ? Math.floor(slots) : files.length, files.length));
  const finish = (fs) => {
    const free = Array(m).fill(0);
    for (const f of fs) {
      let i = 0;
      for (let j = 1; j < m; j++) if (free[j] < free[i]) i = j;
      free[i] += w(f);
    }
    return free.reduce((a, b) => Math.max(a, b));
  };
  const shards = Array.from({ length: n }, () => []), load = Array(n).fill(0), at = new Map();
  for (const f of [...files].sort((a, b) => w(b) - w(a) || cmp(a, b))) {
    // (one slot: by load itself, so the sums' rounding can't differ from the least-loaded packing)
    const ends = m === 1 ? load : shards.map((fs) => finish([...fs, f].sort((a, b) => cmp(posix(a), posix(b)))));
    let i = 0;
    for (let j = 1; j < n; j++) if (ends[j] < ends[i] || (ends[j] === ends[i] && load[j] < load[i])) i = j;
    shards[i].push(f);
    load[i] += w(f);
    at.set(f, i);
  }
  return files.filter((f) => at.get(f) === k - 1);
}

// The node --test runs for these files (paths as the run names them), or for shard [k, n] of them: [{files, skips}],
// first the files with no entry together, then each file with entries alone with its skips.  No run is empty.
export function plan(list, files, shard = null, weights = null, slots = 1) {
  const mine = shard ? shardFiles(files, shard, weights, slots) : files;
  const byFile = new Map();
  for (const e of list) if (e.suite === "node") byFile.set(posix(e.file), [...(byFile.get(posix(e.file)) ?? []), e]);
  const rest = mine.filter((f) => !byFile.has(posix(f)));
  const runs = rest.length ? [{ files: rest, skips: [] }] : [];
  for (const f of mine) if (byFile.has(posix(f))) runs.push({ files: [f], skips: byFile.get(posix(f)).map((e) => `--test-skip-pattern=^${escape(e.name)}$`) });
  return runs;
}

// cargo-nextest's arguments for a list's rust entries: one filter, every entry's test excluded.
export function nextestArgs(list) {
  const terms = list.filter((e) => e.suite === "rust").map((e) => (e.binary ? `(binary_id(=${e.binary}) & test(=${e.name}))` : `test(=${e.name})`));
  return terms.length ? ["-E", `not (${terms.join(" | ")})`] : [];
}

// The list a run uses.  In a pull request's and a merge group's run, the one at its base commit, never the one in its
// own tree, so a change can't loosen its own gate (SEC review of #14357): the base sha from the event's payload
// (pull_request.base.sha, merge_group.base_sha), read with git show (fetched first if the checkout lacks it).  When
// the base's list can't be read, or the base has none, nothing is skipped: the run is as strict as without a
// quarantine.  Any other run (a push, the nightly, a run here) reads FILE, the working tree's.
export const BASE_EVENTS = new Set(["pull_request", "merge_group"]);
export function baseSha(env = process.env) {
  if (!BASE_EVENTS.has(env.GITHUB_EVENT_NAME) || !env.GITHUB_EVENT_PATH) return null;
  try {
    const ev = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
    const sha = env.GITHUB_EVENT_NAME === "pull_request" ? ev?.pull_request?.base?.sha : ev?.merge_group?.base_sha;
    return typeof sha === "string" && /^[0-9a-f]{40}$/.test(sha) ? sha : undefined;
  } catch {
    return undefined;
  }
}
function atBase(sha, cwd) {
  const show = () => execFileSync("git", ["show", `${sha}:test/quarantine.json`], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    return show();
  } catch {}
  try {
    execFileSync("git", ["fetch", "--no-tags", "--depth=1", "origin", sha], { cwd, stdio: "ignore", timeout: 120_000 });
    return show();
  } catch {
    return null;
  }
}
export function read(file = LIST, env = process.env) {
  if (BASE_EVENTS.has(env.GITHUB_EVENT_NAME) && file === LIST) {
    const sha = baseSha(env);
    const text = sha ? atBase(sha, fileURLToPath(new URL("..", import.meta.url))) : null;
    if (text === null) {
      console.error(`quarantine: the base's list ${sha ? `at ${sha}` : "(no base sha in the event)"} can't be read: nothing is skipped`);
      return [];
    }
    const list = JSON.parse(text);
    const bad = problems(list);
    if (bad.length) throw new Error(`test/quarantine.json at ${sha}:\n${bad.join("\n")}`);
    return list;
  }
  const list = JSON.parse(readFileSync(file, "utf8"));
  const bad = problems(list);
  if (bad.length) throw new Error(`${file}:\n${bad.join("\n")}`);
  return list;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cmd = process.argv[2];
  const file = process.env.SB_QUARANTINE_LIST || LIST;
  let list;
  try {
    list = read(file);
  } catch (err) {
    console.error(`::error::the flake quarantine list is malformed: ${err.message}`);
    process.exit(1);
  }
  const off = process.env.SB_QUARANTINE === "off";
  if (cmd === "check") {
    for (const e of expired(list)) console.log(`::warning::quarantine expired: ${e.suite} "${e.name}" (#${e.issue}, expired ${e.expires})`);
    console.log(`quarantine: ${list.length} entries, ${expired(list).length} expired`);
  } else if (cmd === "nextest") {
    const mine = list.filter((e) => e.suite === "rust");
    if (off) console.error(`quarantine: the long tier, so the ${mine.length} quarantined rust tests run`);
    else for (const e of mine) console.error(`quarantine: skipped here (it runs nightly): "${e.name}" (#${e.issue}, until ${e.expires})`);
    process.stdout.write((off ? [] : nextestArgs(list)).map((a) => `${a}\0`).join(""));
  } else if (cmd === "python") {
    // node scripts/quarantine.mjs python -- PROGRAM SCRIPT [ARGS...]: runs it, unless SCRIPT is a listed python entry
    // (then says so and succeeds), in every run but the long tier's (SB_QUARANTINE=off), where it always runs
    const args = process.argv.slice(3);
    if (args[0] !== "--" || args.length < 3) usage();
    // (the script: the first argument after PROGRAM naming a .py file, as `python3 [-I] engine/py/test_x.py ARGS`)
    const named = args.slice(2).find((a) => !a.startsWith("-") && a.endsWith(".py"));
    if (!named) usage();
    const script = normalize(named);
    const entry = list.find((e) => e.suite === "python" && e.name === script);
    if (entry && !off) {
      console.log(`quarantine: skipped here (it runs nightly): ${script} (#${entry.issue}, until ${entry.expires})`);
      process.exit(0);
    }
    const r = spawnSync(args[1], args.slice(2), { stdio: "inherit" });
    if (r.error) {
      console.error(`::error::quarantine.mjs python: ${args[1]}: ${r.error.message}`);
      process.exit(1);
    }
    process.exit(r.status ?? 1);
  } else if (cmd === "run") {
    const args = process.argv.slice(3);
    let shard = null;
    if (args[0] === "--shard") {
      const m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(args[1] ?? "");
      if (!m || +m[1] > +m[2]) usage();
      shard = [+m[1], +m[2]];
      args.splice(0, 2);
    }
    const at = args.indexOf("--files");
    if (args[0] !== "--" || at < 2) usage();
    const command = args.slice(1, at), files = args.slice(at + 1);
    // (the command is the program and its options, every one written --name or --name=value: a positional argument (a
    // test file, a directory, a glob) would run beside every planned run, outside the plan; the files go after --files)
    const positional = command.slice(1).filter((a) => !a.startsWith("--"));
    if (positional.length) {
      console.error(`::error::quarantine.mjs run: the command takes options only (--name or --name=value); test files go after --files: ${positional.join(" ")}`);
      process.exit(1);
    }
    // (no files at all is a broken step (an empty find), never a pass; an empty shard of some files is fine)
    if (!files.length) {
      console.error("::error::quarantine.mjs run: no test files given");
      process.exit(1);
    }
    // (the shards' weights: the seconds each test file took in CI, test/node-test-weights.json, which is tracked.  Each
    // shard reads them by itself, so one that can't (missing, unreadable, not JSON, not a {file: seconds} object) fails:
    // falling back alone to every Nth file would plan by another rule than the shards that read them, and run some files
    // twice and others in no shard, issue #6574)
    let weights = null;
    if (shard) {
      const wfile = process.env.SB_TEST_WEIGHTS || WEIGHTS;
      try {
        // (decoded strictly: "utf8" would turn a corrupt byte into U+FFFD, a key naming no file, and plan without it)
        weights = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(wfile)));
      } catch (err) {
        console.error(`::error::quarantine.mjs run: can't read the shard weights ${wfile} (${err.code ?? err.message}), so shard ${shard.join("/")} can't agree with the others on its files`);
        process.exit(1);
      }
      if (weights === null || typeof weights !== "object" || Array.isArray(weights)) {
        console.error(`::error::quarantine.mjs run: the shard weights ${wfile} aren't a {file: seconds} object, so shard ${shard.join("/")} can't agree with the others on its files`);
        process.exit(1);
      }
    }
    // (planned at SHARD_SLOTS, not this runner's --test-concurrency: the same plan on every shard's runner, #6572)
    const runs = plan(off ? [] : list, files, shard, weights, SHARD_SLOTS);
    for (const r of runs) for (const sk of r.skips) console.error(`quarantine: skipped in ${r.files[0]} (it runs nightly): ${sk.slice("--test-skip-pattern=".length)}`);
    if (off) console.error("quarantine: the long tier, so every quarantined node test runs");
    let failed = 0;
    for (const r of runs) {
      const res = spawnSync(command[0], [...command.slice(1), ...r.skips, ...r.files], { stdio: "inherit" });
      // (a run killed by a signal has no status: a failure too)
      if (res.status !== 0) failed++;
    }
    process.exit(failed ? 1 : 0);
  } else {
    usage();
  }
}

function usage() {
  console.error("usage: node scripts/quarantine.mjs check | nextest | run [--shard K/N] -- CMD... --files FILE... | python -- PROGRAM SCRIPT [ARGS...]");
  process.exit(2);
}
