#!/usr/bin/env node
// The merge queue's retry verdict (the automatic flake quarantine): a gating job that failed in a merge group is run once
// more, on a fresh machine, before the group's verdict (ci.yml's <job>-retry jobs).  When that retry passes, this says
// whether the first failure is forgiven, from the first attempt's log and the group's own changes:
//
//   infra    the first attempt was cancelled, or lost its machine, or timed out in a group that changes no test (a
//            hang names no test, so a group adding or editing one can't show it isn't its own): forgiven, counted
//   flaky    every failing test is named in the log, and none of them is in a file the group changes, nor named in its
//            changed lines (a test it adds or edits): forgiven; the test goes to the quarantine
//   touched  a failing test the group changes or adds: NOT forgiven.  A new flaky test is its pull request's bug, and must
//            not reach master
//   unknown  a failure whose tests the log doesn't name, or names only some of, or a failed step that names none (a
//            check script, a build, another runner beside a named flaky test): NOT forgiven (fail closed)
//
//   node scripts/flake-classify.mjs forgive --job NAME --conclusion C [--infra WHY] --log FILE --base SHA --head SHA
//            prints one JSON object, {decision, job, tests, reason}; exits 0 for infra and flaky, 1 otherwise, 2 on bad
//            arguments.  C is the first attempt's conclusion (failure, cancelled, timed_out); --infra names a lost
//            machine the job record shows (lost_runner, shutdown).  BASE..HEAD is the group's diff (the merge group's
//            base_sha and head_sha), both commits present in the checkout.
//
// A test, as the log names it: {suite: "node", name, file} (node:test's "failing tests" list; file is dist/test/x.test.js),
// {suite: "rust", name, binary} (cargo-nextest's FAIL lines; name is the test's path, binary its nextest binary id), or
// {suite: "web", name} (scripts/web-tests.mjs's FAILED lines; name is the suite's script).  Each with `sources`, the
// repository files it lives in as far as the log says.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { normalize } from "node:path/posix";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const INFRA_WHY = new Set(["lost_runner", "shutdown"]);

// A log's lines without the runner's timestamps and colours.
export function lines(log) {
  return String(log)
    .split("\n")
    .map((l) => l.replace(/^﻿?\d{4}-\d\d-\d\dT[\d:.]+Z /, "").replace(/\x1b\[[0-9;]*m/g, "").replace(/\r$/, ""));
}

// (a node test's file, as node:test names it: relative, or absolute in the runner's checkout; compiled under dist/ or
// checked in as JavaScript)
const NODE_FILE = /^(?:.*\/sagebrush\/sagebrush\/)?((?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.[cm]?js)(?::\d+:\d+)?$/;

// The failing tests a log names, and whether it names them all: {tests, complete}.  complete is false when it names
// none, or when any step (a "##[group]Run" line starts one) has:
//   - a failed exit ("##[error]Process completed with exit code N") and no named failure: a failure in any other form
//     (a check script, a build, a Python suite) is never left beside a named one;
//   - node:test totals ("ℹ fail", "ℹ cancelled") over the failures it lists, unless a web-tests FAILED line in the step
//     names the suite they ran in;
//   - nextest failures without its Summary (the log cut short), or a Summary counting more than it names;
//   - a web-tests error of its own (a suite that couldn't start: "web-tests: RUNNER: ..."), or a FAILED line without
//     its script.
export function failingTests(log, crates = {}) {
  const ls = lines(log), tests = [], seen = new Set();
  const add = (t) => {
    const k = `${t.suite}\0${t.name}\0${t.file ?? ""}\0${t.binary ?? ""}`;
    if (!seen.has(k)) seen.add(k), tests.push(t);
  };
  let inList = false, step = 0;
  const steps = new Map();
  const at = () => {
    if (!steps.has(step)) steps.set(step, { failed: false, named: false, nodeNamed: 0, nodeCount: 0, rustNamed: 0, rustCount: 0, summary: false, web: false, broken: false, rustSeen: new Set() });
    return steps.get(step);
  };
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    let m;
    if (/^##\[group\]Run /.test(l)) {
      step++;
      inList = false;
      continue;
    }
    if (/^##\[error\]Process completed with exit code \d+/.test(l)) {
      at().failed = true;
      continue;
    }
    // node:test's spec reporter: after "✖ failing tests:", each failure is "test at FILE:L:C" then "✖ NAME (T ms)"
    if (/^✖ failing tests:?$/.test(l)) inList = true;
    else if (inList && (m = /^test at (.+)$/.exec(l)) && (m = NODE_FILE.exec(m[1].trim()))) {
      const n = /^✖ (.+?)(?: \([\d.]+m?s\))?$/.exec(ls[i + 1] ?? "");
      if (n) {
        at().nodeNamed++;
        at().named = true;
        const file = m[1];
        // (a failure of the file itself, outside any test, is named by its path: the whole file)
        add({ suite: "node", name: n[1], file, ...(n[1] === file || n[1].endsWith("/" + file) ? { wholeFile: true } : {}), sources: nodeSources(file) });
        i++;
      }
    } else if ((m = /^ℹ (?:fail|cancelled) (\d+)$/.exec(l))) {
      at().nodeCount += +m[1];
      inList = false;
    } else if ((m = /^\s*(FAIL(?: \+ LEAK)?|LEAK-FAIL|TIMEOUT|SIG[A-Z]+|ABORT)\s+\[\s*[\d.]+s\]\s+(?:\(\s*\d+\/\d+\)\s+)?(\S+)\s+(\S+)\s*$/.exec(l))) {
      // cargo-nextest: STATUS [ T ] (I/N) BINARY TEST; the Summary repeats each failure at the end
      const binary = m[2], name = m[3], k = `rust\0${name}\0\0${binary}`;
      // (counted once per step: the same test failing again in a later step is that step's failure, for its Summary)
      if (!at().rustSeen.has(k)) at().rustSeen.add(k), at().rustNamed++;
      at().named = true;
      add({ suite: "rust", name, binary, panic: panicFile(ls, name), sources: rustSources(binary, name, panicFile(ls, name), crates) });
    } else if ((m = /^\s*Summary \[.*\] .*\btests? run: .*$/.exec(l))) {
      at().summary = true;
      // (a leaky test that passed is no failure; "FAIL + LEAK" is counted under failed)
      for (const k of l.matchAll(/(\d+) (?:failed|timed out)/g)) at().rustCount += +k[1];
    } else if ((m = /^FAILED ([\w./-]+): (.+?)(?: \((?:exit [^)]*|SIG[A-Z]+)\))?(?: after [\d.]+s)?$/.exec(l))) {
      // scripts/web-tests.mjs: FAILED TARGET: [ENV=... ]RUNNER SCRIPT[ ARGS]
      const script = m[2].split(/\s+/).find((w) => /^(?:web|test|scripts|examples)\/\S+\.(?:mjs|js|ts)$/.test(w));
      if (script) add({ suite: "web", name: script, target: m[1], sources: [script] }), (at().named = true), (at().web = true);
      else at().broken = true; // (a FAILED line whose suite isn't named: the log doesn't name every failure)
    } else if (/^web-tests: (?!ran \d+ of \d+|every suite of )/.test(l)) {
      at().broken = true; // (the runner's own error: a suite that couldn't start, a target with no suites)
    }
  }
  const complete =
    tests.length > 0 &&
    [...steps.values()].every(
      (s) =>
        !s.broken &&
        (!s.failed || s.named) &&
        (s.web || s.nodeNamed >= s.nodeCount) &&
        (s.rustNamed === 0 || s.summary) &&
        s.rustNamed >= s.rustCount,
    );
  return { tests, complete };
}

const nodeSources = (file) => {
  const stem = file.replace(/^dist\//, "").replace(/\.js$/, "");
  return [file, `${stem}.ts`, `${stem}.mts`, `${stem}.js`, `${stem}.mjs`];
};

// The file a rust test panicked at, when its log says: "thread 'NAME' (ID) panicked at PATH:L:C:" (the thread is the
// test's path, or its last part for an integration test)
function panicFile(ls, name) {
  const leaf = name.split("::").pop();
  for (const l of ls) {
    const m = /thread '([^']+)'(?: \(\d+\))? panicked at ([^:\s]+\.rs):\d+:\d+/.exec(l);
    if (m && (m[1] === name || m[1] === leaf)) return m[2];
  }
  return null;
}

// A rust test's files: its integration test's file (BINARY crate::NAME), or its module's (a::b::tests::t in the crate's
// src), and the file it panicked at; paths in the repository (the cargo workspace is engine/).
function rustSources(binary, name, panic, crates) {
  const [crate, kind] = binary.split("::"), dir = crates[crate];
  const out = [];
  if (panic) out.push(panic.startsWith("engine/") ? panic : `engine/${panic}`);
  if (dir) {
    if (kind && !kind.includes("/")) out.push(`${dir}/tests/${kind}.rs`, `${dir}/tests/${kind}/main.rs`);
    else if (kind?.startsWith("bin/")) out.push(`${dir}/src/${kind}.rs`, `${dir}/src/${kind}/main.rs`);
    else {
      const mods = name.split("::").slice(0, -1);
      for (let n = mods.length; n > 0; n--) {
        const p = mods.slice(0, n).join("/");
        out.push(`${dir}/src/${p}.rs`, `${dir}/src/${p}/mod.rs`);
      }
      out.push(`${dir}/src/lib.rs`);
    }
  }
  return [...new Set(out)];
}

// The cargo workspace's crates by name: {name: directory in the repository}.
export function crateDirs(root = ROOT) {
  const out = {};
  const look = (dir) => {
    const toml = join(root, dir, "Cargo.toml");
    if (!existsSync(toml)) return;
    const m = /^\[package\][^[]*?^name\s*=\s*"([^"]+)"/m.exec(readFileSync(toml, "utf8"));
    if (m) out[m[1]] = dir;
  };
  for (const d of readdirSync(join(root, "engine"), { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    look(`engine/${d.name}`);
    for (const e of readdirSync(join(root, "engine", d.name), { withFileTypes: true })) if (e.isDirectory()) look(`engine/${d.name}/${e.name}`);
  }
  return out;
}

// The group's changes: {files: every path it adds, changes or removes; text: its changed lines}.
export function groupDiff(base, head, cwd = ROOT) {
  const git = (...a) => execFileSync("git", a, { cwd, encoding: "utf8", maxBuffer: 1 << 30 });
  const files = new Set(git("diff", "--name-only", "--no-renames", base, head).split("\n").filter(Boolean));
  const text = git("diff", "-U0", "--no-renames", "--no-color", base, head)
    .split("\n")
    .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l))
    .map((l) => l.slice(1))
    .join("\n");
  return { files, text };
}

// Whether the group touches a test: one of its files, or its name in a changed line (a rust test's `fn NAME`, a node
// test's title, a web suite's script name).
export function touches(diff, t) {
  if (t.sources.some((f) => diff.files.has(f))) return true;
  if (t.suite === "rust") return new RegExp(`\\bfn\\s+${t.name.split("::").pop()}\\b`).test(diff.text);
  if (t.suite === "web") return diff.text.includes(t.name.split("/").pop());
  return t.name.length >= 8 && diff.text.includes(t.name);
}

// The verdict for one first attempt: {decision, tests, reason}.
// The repository at the group's head, as far as finding a test's files needs it: rustFiles(dir, fn) the .rs files under
// a crate's directory defining `fn NAME` (a test in a module whose file a #[path] names included), and read(path) a
// file's text, or null.
export const repoAt = (root = ROOT) => ({
  rustFiles(dir, fn) {
    try {
      return execFileSync("git", ["grep", "-l", "-E", `\\bfn[[:space:]]+${fn}\\b`, "--", `${dir}/*.rs`], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
    } catch {
      return [];
    }
  },
  read(path) {
    try {
      return readFileSync(join(root, path), "utf8");
    } catch {
      return null;
    }
  },
});

// A test's files, from the repository as well as the log:
//   rust: the files under its crate that define its function, in place of the module guess (a #[path] module's file,
//         and not lib.rs, which every module's declaration edits);
//   web:  the scripts and modules its suite names (a wrapper running another suite, a helper it imports: a path, or a
//         bare name of a file beside it), one level.
export function resolveSources(t, repo, crates) {
  if (t.suite === "rust") {
    const dir = crates[t.binary.split("::")[0]];
    const found = dir ? repo.rustFiles(dir, t.name.split("::").pop()) : [];
    if (found.length) t.sources = [...new Set([...(t.panic ? [t.panic.startsWith("engine/") ? t.panic : `engine/${t.panic}`] : []), ...found])];
  } else if (t.suite === "web") {
    const text = repo.read(t.name);
    if (text) {
      const here = t.name.slice(0, t.name.lastIndexOf("/") + 1);
      const refs = [...text.matchAll(/["'`]((?:\.{1,2}\/|web\/|scripts\/|test\/)[\w./-]+\.(?:mjs|js|ts))["'`]/g)].map((m) =>
        m[1].startsWith(".") ? normalize(here + m[1]) : m[1],
      );
      // (and a bare file name beside it, as join(here, "x.mjs") names one, when that file exists)
      for (const m of text.matchAll(/["'`]([\w.-]+\.(?:mjs|js|ts))["'`]/g)) if (repo.read(here + m[1]) !== null) refs.push(here + m[1]);
      t.sources = [...new Set([...t.sources, ...refs])];
    }
  }
  return t;
}

export function classify({ conclusion, infra = null, log = "", diff, crates = {}, repo = { rustFiles: () => [], read: () => null } }) {
  if (infra) return { decision: "infra", tests: [], reason: `the first attempt lost its machine (${infra})` };
  if (conclusion === "cancelled") return { decision: "infra", tests: [], reason: "the first attempt was cancelled" };
  if (conclusion === "timed_out") {
    const t = testChanges(diff);
    return t.length
      ? { decision: "touched", tests: [], reason: `the first attempt timed out, and the group changes tests (${t.slice(0, 5).join(", ")}): a hang of its own isn't ruled out` }
      : { decision: "infra", tests: [], reason: "the first attempt timed out, in a group that changes no test" };
  }
  if (conclusion !== "failure") return { decision: "unknown", tests: [], reason: `the first attempt's conclusion is ${conclusion}` };
  const { tests, complete } = failingTests(log, crates);
  for (const t of tests) t.touched = touches(diff, resolveSources(t, repo, crates));
  if (!complete) return { decision: "unknown", tests, reason: tests.length ? "the log names only some of its failures" : "the log names no failing test" };
  const hit = tests.filter((t) => t.touched);
  if (hit.length) return { decision: "touched", tests, reason: `the group changes or adds ${hit.map((t) => t.name).join(", ")}` };
  return { decision: "flaky", tests, reason: "every failing test named, none of them the group's" };
}

// The tests a group's changes touch, as far as paths and changed lines show: test files and directories, and #[test].
const TEST_PATH = /(^|\/)(tests?|__tests__)\/|\.test\.[cm]?[jt]s$|(^|\/)test[-_][^/]*\.(?:[cm]?[jt]s|py)$|_test\.py$/;
export function testChanges(diff) {
  const out = [...diff.files].filter((f) => TEST_PATH.test(f));
  if (/#\[(?:tokio::)?test\]/.test(diff.text)) out.push("#[test] in a changed line");
  return out;
}

export const FORGIVEN = new Set(["infra", "flaky"]);

function usage() {
  console.error("usage: node scripts/flake-classify.mjs forgive --job NAME --conclusion C [--infra WHY] --log FILE --base SHA --head SHA");
  process.exit(2);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd !== "forgive" || rest.length % 2) usage();
  const o = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (!/^--(job|conclusion|infra|log|base|head)$/.test(rest[i]) || rest[i].slice(2) in o) usage();
    o[rest[i].slice(2)] = rest[i + 1];
  }
  if (!o.job || !o.conclusion || (o.infra !== undefined && !INFRA_WHY.has(o.infra))) usage();
  const needsLog = !o.infra && o.conclusion === "failure", needsDiff = needsLog || (!o.infra && o.conclusion === "timed_out");
  if ((needsLog && !o.log) || (needsDiff && !(/^[0-9a-f]{40}$/.test(o.base ?? "") && /^[0-9a-f]{40}$/.test(o.head ?? "")))) usage();
  let v;
  try {
    v = classify({
      conclusion: o.conclusion,
      infra: o.infra ?? null,
      log: needsLog ? readFileSync(o.log, "utf8") : "",
      diff: needsDiff ? groupDiff(o.base, o.head) : { files: new Set(), text: "" },
      crates: needsLog ? crateDirs() : {},
      repo: repoAt(),
    });
  } catch (e) {
    // (no verdict is no forgiveness)
    v = { decision: "unknown", tests: [], reason: `flake-classify failed: ${String(e?.message ?? e).split("\n")[0]}` };
  }
  console.log(JSON.stringify({ decision: v.decision, job: o.job, tests: v.tests, reason: v.reason }));
  console.error(`flake-classify: ${o.job}: ${v.decision}: ${v.reason}`);
  process.exit(FORGIVEN.has(v.decision) ? 0 : 1);
}
