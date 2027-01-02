#!/usr/bin/env node
// The web and script test suites, found by their own headers rather than
// listed in the workflows.  Each test file (web/**/test-*.mjs,
// scripts/test-*.mjs, host/**/test-*.mjs) says near its top where CI runs it, one line per run:
//
//   // ci: web-runner order=120 runner=bun chrome
//   // ci: web-browser/board-a order=30 env=NO_EDIT=1 -- examples/primes.board.json
//   // ci: none (needs a signed-in DEV account)
//   // ci: inline (ci.yml's export controls)
//
// A target is a job's name, with /GROUP for a matrix group and .N when the
// job runs its suites in more than one place.  The options: order=N (the
// run's place among its target's, then the path), runner=node|bun (node),
// test (node --test), chrome (CHROME=google-chrome), env=K=V (repeatable),
// solo (in a WORKERS target, it runs alone: see runParallel), limit=S (the
// seconds its report-only run may take, for QUARANTINE_TIMEOUT_S), then -- and
// the arguments.  "none" is a suite CI doesn't run; "inline" is one a
// workflow runs itself (its arguments are the shell's, or its step is its
// own), named there by its path.
//
//   node scripts/web-tests.mjs run TARGET [--shard K/N]  run all suites, or one stable shard; stop at the first failure
//                                             (a target in WORKERS: that many at once, each one's output whole)
//                                             (run web-runner, in CI on a pull request under PR CI fast: the suites
//                                             the pull request changes, of any job, instead: scripts/changed-suites.mjs)
//   node scripts/web-tests.mjs plan [TARGET] [--shard K/N] [--json]   the commands, without running them
//   node scripts/web-tests.mjs check          every suite has a header; every target is run by a workflow
//                                             and every workflow target has a suite; inline suites are
//                                             named in a workflow, and a workflow names no other suite;
//                                             a target run in shards has every shard once, and a step's
//                                             if: names only matrix keys and values its job has
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { constants } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { changedForJob, runChanged } from "./changed-suites.mjs";
import { inForce, read as readQuarantine } from "./quarantine.mjs";

const HEAD_LINES = 40;
const TARGET = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)?(\.[0-9]+)?$/;
const ENV = /^[A-Z_][A-Z0-9_]*=[^\s'"$`\\;&|<>()]*$/;
const ARG = /^[^\s'"$`\\;&|<>()*?]+$/;
const WORKFLOWS = ".github/workflows";

export function suites() {
  const out = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--",
      "web/**/test-*.mjs",
      "web/test-*.mjs",
      "scripts/test-*.mjs",
      "host/**/test-*.mjs",
    ],
    { encoding: "utf8" },
  );
  return [...new Set(out.split("\0").filter(Boolean))].sort();
}

// One header line's run, or {none}/{inline} with the reason; throws on a malformed line.
export function parseHeader(text, where = "") {
  const words = text.trim().split(/\s+/);
  const target = words.shift();
  if (target === "none" || target === "inline") {
    const reason = words.join(" ");
    if (!/^\(.+\)$/.test(reason))
      throw new Error(
        `${where}: "ci: ${target}" needs its reason in parentheses`,
      );
    return { kind: target, reason };
  }
  if (!TARGET.test(target ?? ""))
    throw new Error(
      `${where}: "${target}" is not a target (JOB, JOB/GROUP, JOB.N)`,
    );
  const run = {
    kind: "run",
    target,
    order: Infinity,
    runner: "node",
    test: false,
    solo: false,
    limit: null,
    env: [],
    args: [],
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let m;
    if (w === "--") {
      run.args = words.slice(i + 1);
      const bad = run.args.find((a) => !ARG.test(a));
      if (bad !== undefined)
        throw new Error(
          `${where}: argument ${JSON.stringify(bad)} needs a shell: make the suite inline`,
        );
      break;
    } else if ((m = /^order=(-?[0-9]+)$/.exec(w))) run.order = Number(m[1]);
    else if ((m = /^runner=(node|bun)$/.exec(w))) run.runner = m[1];
    else if (w === "test") run.test = true;
    else if (w === "solo") run.solo = true;
    else if ((m = /^limit=([1-9][0-9]{0,3})$/.exec(w))) run.limit = Number(m[1]);
    else if (w === "chrome") run.env.push("CHROME=google-chrome");
    else if ((m = /^env=(.*)$/.exec(w)) && ENV.test(m[1])) run.env.push(m[1]);
    else throw new Error(`${where}: unknown option ${JSON.stringify(w)}`);
  }
  if (run.test && run.runner !== "node")
    throw new Error(`${where}: test is node --test`);
  return run;
}

export function headers(file, text) {
  const lines = text.split("\n").slice(0, HEAD_LINES);
  const found = [];
  lines.forEach((line, i) => {
    const m = /^\/\/ ci:(.*)$/.exec(line);
    if (m) found.push({ ...parseHeader(m[1], `${file}:${i + 1}`), file });
  });
  return found;
}

// The targets a suite's header names (a path from the repository's root): for a suite's own workflow contract.
export function targetsOf(file) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  return headers(file, readFileSync(join(root, file), "utf8"))
    .filter((h) => h.kind === "run")
    .map((h) => h.target);
}

export function command(run) {
  return [
    ...run.env.map(lanePort),
    run.runner,
    ...(run.test ? ["--test"] : []),
    run.file,
    ...run.args,
  ].join(" ");
}

function allHeaders() {
  return suites().map((file) => ({
    file,
    found: headers(file, readFileSync(file, "utf8")),
  }));
}

function plan(all, target) {
  const runs = all
    .flatMap(({ found }) => found)
    .filter(
      (h) => h.kind === "run" && (target === undefined || h.target === target),
    );
  // (stable: within a file, its header lines' order)
  return runs.sort(
    (a, b) =>
      (a.target < b.target ? -1 : a.target > b.target ? 1 : 0) ||
      a.order - b.order ||
      (a.file < b.file ? -1 : a.file > b.file ? 1 : 0),
  );
}

function workflowText() {
  return readdirSync(WORKFLOWS)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .map((f) => ({ f, text: readFileSync(join(WORKFLOWS, f), "utf8") }));
}

// A workflow that runs a target by literal shards (--shard 2/3, each in a job or matrix part of its own) runs every
// shard of one N exactly once, and never the whole target beside them: a shard left out would be suites that no job runs.
// (--shard ${{ ... }} is a matrix over the shards: its job's own business)
function shardProblems(f, code) {
  const by = new Map();
  // (the shard quoted or not)
  for (const m of code.matchAll(/node scripts\/web-tests\.mjs run ([^\s"']+)(?:[ \t]+--shard[ \t]+["']?([^\s"']+))?/g)) by.set(m[1], [...(by.get(m[1]) ?? []), m[2] ?? "whole"]);
  const problems = [];
  for (const [target, specs] of by) {
    const n = specs.map((s) => /^[0-9]+\/([0-9]+)$/.exec(s)?.[1]).find((x) => x !== undefined);
    if (n === undefined) continue;
    const want = Array.from({ length: Number(n) }, (_, i) => `${i + 1}/${n}`);
    if ([...specs].sort().join() !== [...want].sort().join()) problems.push(`${f}: target ${target} is run as ${specs.join(", ")}: want each of ${want.join(", ")} once`);
  }
  return problems;
}

// A step whose if: names a matrix key its job doesn't declare, or wants a value that isn't in the key's literal list, never
// runs, and nothing says so.  Read from the text, as this runs before any package is installed.  (A matrix, a value or an
// include that is an expression is known only to the run: its keys or values aren't checked)
function matrixProblems(f, code) {
  const problems = [];
  // (a line without its comment; a # inside quotes isn't one)
  const bare = (line) => line.replace(/("[^"]*"|'[^']*')|[ \t]#.*$/g, (_, quoted) => quoted ?? "").trimEnd();
  const column = (line) => /^[ ]*(?:- +)?/.exec(line)[0].length;
  // (a key's value: the rest of its line and the lines deeper than the key; a list's items may be level with it)
  const value = (lines, i) => {
    const at = column(lines[i]), out = [bare(lines[i]).replace(/^[ ]*(?:- +)?[\w-]+:/, "")];
    for (let j = i + 1; j < lines.length && (!lines[j].trim() || lines[j].search(/\S/) > at || (lines[j].search(/\S/) === at && /^ *- /.test(lines[j]))); j++) out.push(bare(lines[j]));
    return out;
  };
  const scalars = (text) => [...text.matchAll(/"([^"]*)"|'([^']*)'|([^\s,"'][^,"']*)/g)].map((m) => (m[1] ?? m[2] ?? m[3]).trim());
  for (const job of code.split(/\n(?= {2}[A-Za-z_][\w-]*:[ \t]*(?:#.*)?\n)/)) {
    const lines = job.split("\n"), name = /^ {2}([\w-]+):/.exec(job)?.[1];
    // (key -> its literal values, or null where they aren't known; open: the keys themselves aren't)
    const keys = new Map();
    let open = false;
    const at = lines.findIndex((l) => /^ {6}matrix:/.test(l));
    if (at >= 0) {
      const [first, ...rest] = value(lines, at);
      if (first.trim()) open = true;
      const depth = Math.min(...rest.filter((l) => l.trim()).map((l) => l.search(/\S/)));
      rest.forEach((l, i) => {
        const key = l.search(/\S/) === depth && /^ *([\w-]+):/.exec(l)?.[1];
        if (!key || key === "exclude") return;
        const [inline, ...below] = value(rest, i), text = [inline, ...below].join(" ").trim();
        if (key === "include") {
          const own = below.flatMap((x) => /^ *(?:- +)?([\w-]+):/.exec(x)?.[1] ?? []);
          if (inline.trim() || own.length === 0) open = true;
          for (const k of own) keys.set(k, null);
        } else if (!keys.has(key)) {
          const items = /^\[(.*)\]$/.exec(text)?.[1];
          keys.set(key, text.includes("${{") ? null : items !== undefined ? scalars(items) : text.startsWith("- ") ? below.filter((x) => x.trim()).flatMap((x) => scalars(x.replace(/^ *- +/, ""))) : null);
        }
      });
    }
    if (open) continue;
    lines.forEach((l, i) => {
      if (!/^ *(?:- +)?if:/.test(l)) return;
      const cond = value(lines, i).join(" ").replace(/\bmatrix\[\s*'([\w-]+)'\s*\]/g, "matrix.$1");
      // (names inside a string aren't uses)
      for (const key of new Set([...cond.replace(/'[^']*'/g, "''").matchAll(/\bmatrix\.([\w-]+)/g)].map((m) => m[1])))
        if (!keys.has(key)) problems.push(`${f}: a step of ${name} asks for matrix.${key}, which its matrix doesn't declare`);
      for (const m of cond.matchAll(/\bmatrix\.([\w-]+)\s*==\s*'([^']*)'/g))
        if (keys.get(m[1]) && !keys.get(m[1]).includes(m[2])) problems.push(`${f}: a step of ${name} runs for matrix.${m[1]} '${m[2]}', which its matrix doesn't have`);
    });
  }
  return problems;
}

export function check(all, workflows) {
  const problems = [];
  const ran = new Map();
  const named = new Set();
  // (commands only: the workflows' comments don't count)
  for (const { f, text } of workflows) {
    const code = text
      .split("\n")
      .filter((line) => !/^\s*#/.test(line))
      .join("\n");
    for (const m of code.matchAll(
      /node scripts\/web-tests\.mjs run ([^\s"']+)/g,
    ))
      ran.set(m[1], f);
    problems.push(...shardProblems(f, code), ...matrixProblems(f, code));
    for (const m of code.matchAll(
      /(?:web|scripts)\/[A-Za-z0-9_./-]*test-[A-Za-z0-9_.-]+\.mjs/g,
    ))
      named.add(m[0]);
  }
  const targets = new Set();
  for (const { file, found } of all) {
    if (found.length === 0)
      problems.push(
        `${file}: no "// ci:" header in its first ${HEAD_LINES} lines`,
      );
    const kinds = new Set(found.map((h) => h.kind));
    if (kinds.has("none") && kinds.size > 1)
      problems.push(`${file}: "ci: none" with other headers`);
    if (kinds.has("inline") && !named.has(file))
      problems.push(`${file}: "ci: inline" but no workflow names it`);
    if (!kinds.has("inline") && named.has(file))
      problems.push(
        `${file}: a workflow names it, but its header isn't "ci: inline"`,
      );
    for (const h of found)
      if (h.kind === "run") {
        targets.add(h.target);
        if (!ran.has(h.target))
          problems.push(
            `${file}: target ${h.target} isn't run by any workflow (node scripts/web-tests.mjs run ${h.target})`,
          );
      }
  }
  for (const [t, f] of ran)
    if (!targets.has(t))
      problems.push(`${f}: runs target ${t}, which no suite names`);
  return problems;
}

// The suites a target runs at once: one unless named here. Each web-runner
// suite has its own temporary site, Chromium profile and DevTools port
// (0, as CDP_PORT is unset), so concurrent suites share only the step's
// read-only site server. web-browser/latex runs test-latex-page in two
// parts at once (LATEX_PAGE_PART). web-runner-sync.1 runs test-doc-sync in two parts at once
// (DOC_SYNC_PART): one at a time it took the whole job, about 8 minutes. web-sync.1 and web-sync.2 (core's and
// pwa's long lists of independent suites, each with its own Miniflare or
// reference server, port 0 and temporary profiles) run three at a time: one
// at a time they took 9.4 and 6.8 minutes, the longest of their shards.
// web-artifacts.1 (the Agents page's suites, each with its own server on
// port 0 and temporary profile, reading the one web/dist) runs two at a time:
// one at a time it took 16 minutes of the job's 20. web-artifacts-files.1 (the
// page as it opens, the files beside a chat, and since Dec 28 the two longest suites of web-hosts.1, which was cut off at
// its 20 minutes with every suite green: a host that dies, and one that stands still) is the other half of them.
// web-artifacts-hosts.1 (a host's notebooks, and the two longest suites of web-hosts.1, which passed its 20 minutes
// with them: signed out, and a host's files; each suite with its own host, site and
// temporary profile) runs two at a time for the same reason. web-sync.5 runs test-sync-client-ref in two halves at once
// (PART): whole it takes 28 of the job's 40 minutes.
export const WORKERS = { "web-runner": 3, "web-browser/latex": 2, "web-runner-sync.1": 2, "web-hosts.1": 2, "web-artifacts.1": 2, "web-artifacts-files.1": 2, "web-artifacts-hosts.1": 2, "web-sync.1": 3, "web-sync.2": 3, "web-sync.5": 2 };

// Seconds of a target's longest suites, on CI: its shards are dealt by time, the longest first, each to the shard with the
// least so far, so a suite is always in exactly one.  other: one that isn't listed, as a new or a renamed one is.  Only the
// balance rests on these numbers.
// (web/cloud/'s suites count as others: this file may not name them, scripts/check-no-server-imports.mjs)
// (measured in master's run of Dec 30 2026, 06:40 UTC)
export const SECONDS = {
  "web-runner": { other: 5, suites: {
    "web/agents/fleet/test-fleet-pages.mjs": 264, "web/page/test-typed-back-more.mjs": 256, "web/workspace/hostlink/test-hostlink-page.mjs": 209,
    "web/test-file-permissions.mjs": 179, "web/workspace/test-run-verbs-page.mjs": 168, "web/page/test-typed-back.mjs": 166,
    "web/workspace/test-workspace-browser.mjs": 153, "web/cocalc/test-signout-tabs-browser.mjs": 152, "web/cocalc/test-entry-switch-browser.mjs": 142,
    "web/page/test-open-random.mjs": 115, "web/workspace/test-account-item.mjs": 108, "web/workspace/test-files-toggle.mjs": 107,
    "web/workspace/test-notebook-agent-e2e.mjs": 105, "web/workspace/test-notebook-write-journal.mjs": 103, "web/workspace/test-workspace-upload.mjs": 103,
    "web/test-confine-writes.mjs": 95, "web/agents/test-agents-host-update-back.mjs": 94, "web/workspace/hostlink/test-host-frozen.mjs": 88,
    "web/test-chunk-stall.mjs": 84, "web/workspace/test-agent-e2e.mjs": 80, "web/workspace/test-workspace.mjs": 79,
    "web/page/test-focus-takeover.mjs": 78, "web/page/test-open-typing.mjs": 77, "web/test-saved-plots.mjs": 77,
    "web/test-app-phone-file.mjs": 74, "web/workspace/test-workspace-pages.mjs": 70, "web/code/test-code-page.mjs": 66,
    "web/notebook/test-myst.mjs": 66, "host/test/test-endings.mjs": 65, "web/agents/test-agents-host-window.mjs": 54,
    "web/test-output-frames.mjs": 51, "web/workspace/test-workspace-branch.mjs": 46, "web/agents/test-host-chats-page.mjs": 45,
    "web/notebook/test-keep-on-reload.mjs": 45, "web/history/test-history-d11.mjs": 42,
    "web/test-notebook.mjs": 40, "web/workspace/test-agent-history.mjs": 39, "web/workspace/test-fleet-channel.mjs": 39,
    "web/workspace/hostlink/test-hostlink.mjs": 38, "web/board/test-board-view-state.mjs": 37, "web/notebook/test-running-event.mjs": 37,
    "web/test-plotly.mjs": 37, "web/gh/test-gh-page.mjs": 36, "web/agents/test-agents-host-update.mjs": 36,
    "web/page/test-first-visit-slow.mjs": 36, "web/workspace/hostlink/test-turn-left.mjs": 32, "web/agents/test-agents-settings-walk.mjs": 30,
    "web/test-share-link-hash.mjs": 30, "web/workspace/test-cloud-core-mock.mjs": 28, "web/workspace/hostlink/test-host-location.mjs": 28,
    "web/notebook/test-file-versions.mjs": 27, "web/test-runner.mjs": 27, "web/test-catalog.mjs": 26,
    "web/notebook/test-journal.mjs": 26, "web/board/test-submit.mjs": 25,
  } },
  // (measured in three full runs of Jan 2 2027, 01:45 to 03:05 UTC; until then every second suite: 32 and 24 minutes of work)
  "web-hosts.1": { other: 8, suites: {
    "web/agents/test-agents-phone-steps.mjs": 190, "web/agents/test-agents-phone-new.mjs": 164, "web/agents/test-agents-host-term.mjs": 142,
    "web/agents/test-agents-host-may.mjs": 125, "web/agents/test-agents-turns-stay.mjs": 123, "web/agents/test-agents-notices.mjs": 121,
    "web/agents/test-agents-host-more.mjs": 110, "web/agents/test-agents-host-chats.mjs": 108, "web/agents/test-html-page.mjs": 108,
    "web/agents/test-agents-usage.mjs": 99, "web/agents/test-agents-hosts-owner.mjs": 98, "web/agents/test-agents-box-kept.mjs": 81,
    "web/agents/test-agents-signed-out-open.mjs": 78, "web/agents/test-agents-host-direct-public.mjs": 72, "web/agents/test-agents-host-typed.mjs": 67,
    "web/agents/test-agents-host-questions.mjs": 65, "web/agents/test-agents-pane-tab.mjs": 65, "web/agents/test-agents-phone-chosen.mjs": 65,
    "web/agents/test-agents-board.mjs": 64, "web/agents/test-agents-host-clone.mjs": 64, "web/agents/test-agents-host-frozen-tabs.mjs": 62,
    "web/agents/test-agents-host-moves.mjs": 59, "web/agents/test-agents-host-signed-words.mjs": 58, "web/agents/test-agents-host-ahead.mjs": 57,
    "web/agents/test-agents-host-still.mjs": 57, "web/agents/test-agents-host-way.mjs": 53, "web/agents/test-agents-signed-out-typed.mjs": 52,
    "web/agents/test-agents-pane-shut.mjs": 50, "web/agents/test-html-page-ahead.mjs": 46, "web/agents/test-agents-tex-theirs.mjs": 41,
    "web/agents/test-agents-new-browser.mjs": 40, "web/agents/test-agents-host-direct.mjs": 39, "web/agents/test-agents-host-signin.mjs": 38,
    "web/agents/test-put-away.mjs": 38, "web/agents/test-agents-host-links.mjs": 36, "web/agents/test-agents-host-resumed.mjs": 35,
    "web/agents/test-agents-host-kept.mjs": 34, "web/agents/test-agents-agent-order.mjs": 33, "web/agents/test-agents-host-accounts.mjs": 33,
    "web/agents/test-agents-phone-list.mjs": 33, "web/agents/test-agents-host-frozen-back.mjs": 32, "web/agents/test-agents-usage-rate.mjs": 31,
    "web/agents/test-agents-tex-page.mjs": 30, "web/agents/test-agents-project-window.mjs": 26, "web/agents/test-first-save.mjs": 24,
    "web/agents/test-agents-host-archive.mjs": 23, "web/agents/test-agents-turn-ended.mjs": 23, "web/agents/test-agents-hosts-together.mjs": 22,
    "web/agents/test-agents-pair-link.mjs": 21, "web/agents/test-agents-board-kept.mjs": 20, "web/agents/test-agents-board-merge.mjs": 20,
    "web/agents/test-agents-project-drag.mjs": 20, "web/agents/test-away-browser.mjs": 20,
  } },
  // (measured in a full run of Jan 1 2027, 21:08 UTC)
  "web-runner-sync.1": { other: 15, suites: {
    "web/agents/test-agents-host-again.mjs": 384, "web/workspace/test-doc-sync.mjs": 242, "web/agents/om/test-om-page.mjs": 167,
    "web/agents/test-agents-place-board.mjs": 151, "web/agents/test-agents-md-editor.mjs": 123, "web/agents/test-agents-two-tabs.mjs": 121,
    "web/workspace/test-notebook-new-doc.mjs": 99, "web/agents/test-agents-host-download.mjs": 98, "web/workspace/test-workspace-branch.mjs": 94,
    "web/agents/test-agents-host-new.mjs": 89, "web/agents/test-agents-file-edits.mjs": 85, "web/agents/test-agents-host-quiet.mjs": 83,
    "web/agents/test-agents-first-page.mjs": 81, "web/agents/test-agents-delegate.mjs": 62, "web/agents/test-agents-two-tabs-files.mjs": 50,
    "web/agents/test-agents-offline-update.mjs": 48, "web/agents/test-agents-host-install.mjs": 43, "web/agents/om/test-om-whiteboard-page.mjs": 36,
  } },
};

// (a target without times: every N-th suite)
export function shard(runs, spec, target) {
  if (spec === undefined) return runs;
  const m = /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(spec);
  if (!m || Number(m[1]) > Number(m[2]))
    throw new Error(`bad shard ${JSON.stringify(spec)} (want K/N with 1 <= K <= N)`);
  const k = Number(m[1]), n = Number(m[2]);
  const times = Object.hasOwn(SECONDS, target ?? "") ? SECONDS[target] : null;
  if (!times) return runs.filter((_, i) => i % n === k - 1);
  // (a solo suite has the job to itself: it takes the time of all the workers)
  const took = (r) => (Object.hasOwn(times.suites, r.file) ? times.suites[r.file] : times.other) * (r.solo ? WORKERS[target] ?? 1 : 1);
  const sums = Array(n).fill(0), mine = new Set();
  for (const r of [...runs].sort((a, b) => took(b) - took(a))) {
    const to = sums.indexOf(Math.min(...sums));
    sums[to] += took(r);
    if (to === k - 1) mine.add(r);
  }
  return runs.filter((r) => mine.has(r));
}

// (a header's env=K=V names CI's fixed port 8765 for some suites; under make test each lane has its own,
// CI_LOCAL_PORT, which scripts/ci-local.py puts in place of 8765 in the steps, and here in a header's values)
function lanePort(v) {
  const port = process.env.CI_LOCAL_PORT ?? "";
  return /^[1-9][0-9]{3,4}$/.test(port) ? v.replace(/(?<![0-9])8765(?![0-9])/g, port) : v;
}

function runEnv(r) {
  return {
    ...process.env,
    ...Object.fromEntries(
      r.env.map((e) => [e.slice(0, e.indexOf("=")), lanePort(e.slice(e.indexOf("=") + 1))]),
    ),
  };
}

// The plan's suites, `workers` at a time, started in the plan's order.  Each
// suite's output is printed whole when it ends (START, its output, then END
// and its time), so the log reads suite by suite.  After a failure no more
// suites start; the ones running finish and are printed, and the first
// failure's code is the run's.  A SIGTERM or SIGINT closes the queue first,
// then goes to the suites running; they finish (and are printed), and the
// run's code is the signal's (143, 130), whatever theirs (the correctness review's
// RUNNER-SIGNAL-1: a suite that cleaned up and exited 0 let the next start).
// A solo suite (its header's "solo": one that asserts the main thread's
// blocking or a wall-clock bound, which suites beside it would skew: #801's
// migrate-time 1135 ms) runs alone: the solo suites go first, in the plan's
// order, one at a time with nothing beside them, then the rest `workers` at a
// time (first, so no running suite has to be drained for one).  A report-only
// suite (a quarantined one, see reportOnly) goes after all of those, solo or
// not, and its failure never fails the run; that it was cut off does, once every suite has run (cutOff).
function runParallel(runs, workers, target) {
  const plain = runs.filter((r) => !r.quarantine);
  runs = [...plain.filter((r) => r.solo), ...plain.filter((r) => !r.solo), ...runs.filter((r) => r.quarantine)];
  return new Promise((resolve) => {
    let next = 0, ran = 0, running = 0, plainRunning = 0, failed = null, stopped = null, solo = false, cut = false;
    const children = new Map();
    const stop = (sig, code) => {
      if (stopped !== null) return;
      stopped = code;
      for (const kill of children.values()) kill(sig);
      if (running === 0) resolve(code);
    };
    process.once("SIGTERM", () => stop("SIGTERM", 143));
    process.once("SIGINT", () => stop("SIGINT", 130));
    const finish = () => {
      if (stopped !== null) return resolve(stopped);
      if (failed !== null) return resolve(failed);
      console.log(`web-tests: ran ${ran} of ${runs.length} (${target}, ${workers} at a time)`);
      resolve(ran > 0 && ran === runs.length && !cut ? 0 : 1);
    };
    const start = () => {
      while (running < workers && next < runs.length && failed === null && stopped === null && !solo) {
        // (no report-only suite starts beside an ordinary one: the ordinary ones are drained first, so nothing a
        //  report-only suite does (a build, a temporary file) can change an ordinary one's result; and a solo suite,
        //  report-only too, starts only with nothing running)
        if (runs[next].quarantine && plainRunning > 0) break;
        if (runs[next].solo && running > 0) break;
        const r = runs[next++];
        solo = r.solo;
        if (!r.quarantine) plainRunning++;
        const t0 = Date.now(), out = [];
        const { child, done: ended, kill } = spawnRun(r, ["ignore", "pipe", "pipe"]);
        running++;
        children.set(child, kill);
        child.stdout.on("data", (d) => out.push(d));
        child.stderr.on("data", (d) => out.push(d));
        let done = false;
        const end = (status, signal, error, timedOut) => {
          if (done) return;
          done = true;
          running--;
          if (!r.quarantine) plainRunning--;
          if (r.solo) solo = false;
          children.delete(child);
          const s = ((Date.now() - t0) / 1000).toFixed(1);
          const text = Buffer.concat(out).toString();
          // (its output ends its line, so what follows, a ::warning:: above all, starts one of its own)
          process.stdout.write(`START ${r.target}: ${command(r)}\n${text}${text && !text.endsWith("\n") ? "\n" : ""}`);
          if (r.quarantine) {
            if (report(r, status, signal, error, timedOut, s, text)) cut = true;
            ran++;
          } else if (error) {
            console.error(`web-tests: ${r.runner}: ${error.message}`);
            if (failed === null) failed = 127;
          } else if (status !== 0) {
            console.error(`FAILED ${r.target}: ${command(r)} (${signal ?? `exit ${status}`}) after ${s}s`);
            // (as the shell reports a signal: 128 + its number)
            if (failed === null) failed = status ?? 128 + (constants.signals[signal] ?? 0);
          } else {
            console.log(`END ${r.target}: ${command(r)} (${s}s)`);
            ran++;
          }
          if (running === 0 && (failed !== null || stopped !== null || next === runs.length)) finish();
          else start();
        };
        ended.then(({ status, signal, error, timedOut }) => end(status, signal, error, timedOut));
      }
    };
    start();
  });
}

// A suite's process, a promise of how it ended ({status, signal, error, timedOut}), and kill(sig), which ends it and,
// for a report-only suite, everything it started.  A report-only suite's process leads a process group of its own and
// carries a marker in its environment (QUARANTINE_MARK), which whatever it starts inherits, even a process in a session
// of its own: web/plotly/browser.mjs starts Chrome detached, out of the group.  It ends when its process exits: then
// its group and every process with the marker are killed, and its output gets PIPE_GRACE_MS to close, after which the
// run stops waiting for it (a helper of its that dropped the marker may hold it open).  Past SB_QUARANTINE_TIMEOUT_S
// (else its header's limit=, else QUARANTINE_TIMEOUT_S) seconds it counts as timed out and is killed the same way; kill(sig) (the job's SIGTERM or
// SIGINT) sends sig, then SIGKILL after CANCEL_GRACE_MS if it is still there.
export const QUARANTINE_TIMEOUT_S = 600;
export const QUARANTINE_MARK = "SB_QUARANTINE_RUN";
const PIPE_GRACE_MS = 2000, CANCEL_GRACE_MS = 5000;
let marks = 0;
function spawnRun(r, stdio) {
  const token = r.quarantine ? `${process.pid}.${++marks}.${Date.now()}` : null;
  const child = spawn(r.runner, [...(r.test ? ["--test"] : []), r.file, ...r.args], {
    stdio,
    env: token ? { ...runEnv(r), [QUARANTINE_MARK]: token } : runEnv(r),
    detached: !!token,
  });
  let exited = false;
  const killAll = (sig) => {
    killGroup(child, sig);
    sweep(token, sig);
  };
  const kill = (sig) => {
    if (!token) return void child.kill(sig);
    killAll(sig);
    if (sig !== "SIGKILL") setTimeout(() => { if (!exited) killAll("SIGKILL"); }, CANCEL_GRACE_MS).unref();
  };
  const done = new Promise((resolve) => {
    if (!token) {
      let settled = false;
      const settle = (v) => { if (!settled) { settled = true; resolve(v); } };
      child.on("error", (error) => settle({ status: null, signal: null, error, timedOut: false }));
      child.on("close", (status, signal) => settle({ status, signal, error: null, timedOut: false }));
      return;
    }
    let settled = false, timedOut = false;
    const settle = (v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...v, timedOut });
    };
    const limit = Number(process.env.SB_QUARANTINE_TIMEOUT_S) > 0 ? Number(process.env.SB_QUARANTINE_TIMEOUT_S) : r.limit ?? QUARANTINE_TIMEOUT_S;
    const timer = setTimeout(() => { timedOut = true; killAll("SIGKILL"); }, limit * 1000);
    child.on("error", (error) => settle({ status: null, signal: null, error }));
    // (its own exit is its result, whatever still holds its output: what it left behind is ended, and its output
    //  waited for a little, never more)
    child.on("exit", (status, signal) => {
      exited = true;
      clearTimeout(timer);
      killAll("SIGKILL");
      const result = { status, signal, error: null };
      const grace = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        settle(result);
      }, PIPE_GRACE_MS);
      child.on("close", () => { clearTimeout(grace); settle(result); });
    });
  });
  return { child, done, kill };
}
// (every process of ours carrying the marker: sent sig.  Linux's /proc; elsewhere the group alone)
function sweep(token, sig = "SIGKILL") {
  if (process.platform !== "linux") return;
  const want = `${QUARANTINE_MARK}=${token}`;
  let pids;
  try { pids = readdirSync("/proc").filter((d) => /^[0-9]+$/.test(d) && Number(d) !== process.pid); } catch { return; }
  for (const d of pids) {
    let env;
    try { env = readFileSync(`/proc/${d}/environ`, "latin1"); } catch { continue; }
    if (env.split("\0").includes(want)) try { process.kill(Number(d), sig); } catch { /* (gone already) */ }
  }
}
function killGroup(child, sig) {
  try {
    process.kill(-child.pid, sig);
  } catch {
    try { child.kill(sig); } catch { /* (gone already) */ }
  }
}
// How a report-only suite was cut off before its end, or null: past its limit, killed, never started, or its own count
// ("(N of M cases)", said after each case by a suite that has many) stopped short.  Such a run showed nothing of the
// cases it didn't reach, so it is neither a pass nor a flake.  `counts`: one that says its count (its header has a
// limit=); without any it ended before its first case, as one whose imports fail does.
export function cutOff({ signal, error, timedOut }, text, counts = false) {
  const n = [...text.matchAll(/\(([0-9]+) of ([0-9]+|\?) cases\)/g)].at(-1), count = n ? `, ${n[1]} of ${n[2]} cases` : "";
  if (error) return `couldn't start (${error.message})`;
  if (timedOut) return `cut off, its process group killed${count}`;
  if (signal) return `killed (${signal})${count}`;
  if (!n) return counts ? "ended before its first case" : null;
  return n[1] !== n[2] ? `ended early${count}` : null;
}
// (a report-only suite's result: a warning on the job, never its failure; but an error, and the job's failure, when it
//  was cut off.  Whether it was)
function report(r, status, signal, error, timedOut, s, text) {
  const q = r.quarantine, cut = cutOff({ signal, error, timedOut }, text, r.limit !== null && r.limit !== undefined);
  if (cut !== null) {
    console.log(`::error::quarantine: ${r.target}: ${command(r)} ${cut} after ${s}s: it has no result, which is no pass (#${q.issue}, until ${q.expires})`);
    return true;
  }
  const how = status === 0 ? "passed" : `failed (exit ${status})`;
  console.log(`::warning::quarantine: ${r.target}: ${command(r)} ${how} after ${s}s; reported, not counted (#${q.issue}, until ${q.expires})`);
  return false;
}

// The flake quarantine (scripts/quarantine.mjs, test/quarantine.json): a web entry's suite (its script) is skipped, all
// its runs, in a pull request's, a merge group's and a push's run (the gate, and master's and next's pushes: no flaky
// test turns them red, William, Dec 13 2026); every other run (the nightly long tier, a dispatch, a run here) runs it,
// as does SB_QUARANTINE=off.  {keep, skipped: [{run, entry}]}
export const GATE_EVENTS = new Set(["pull_request", "merge_group", "push"]);
export function quarantined(runs, list, env = process.env, today = undefined) {
  if (!GATE_EVENTS.has(env.GITHUB_EVENT_NAME) || env.SB_QUARANTINE === "off") return { keep: runs, skipped: [] };
  // (an expired entry is inert: its suite is back in the gate)
  const web = new Map(inForce(list, today).filter((e) => e.suite === "web").map((e) => [e.name, e]));
  const keep = [], skipped = [];
  for (const r of runs) (web.has(r.file) ? skipped.push({ run: r, entry: web.get(r.file) }) : keep.push(r));
  return { keep, skipped };
}

// A quarantined suite that still runs in CI (outside the gate: the nightly long tier, a dispatch, SB_QUARANTINE=off)
// runs only to report.  It goes after every other suite, under a hard timeout (spawnRun), and its result (a pass, a
// failure) is a warning that never fails the job; one that was cut off (a timeout: cutOff) fails it, once every suite has
// run: a night that shows nothing isn't a pass.  So a hang in one can't take the other suites with it, as
// web/test-plotly.mjs's (#14396) took master's web-runner at 77487e93: 43 suites started, 42 ended.  Outside CI (no
// GITHUB_ACTIONS) it runs as any suite does, so a run here shows its real result.  The runs, report-only ones last
// with their entry as .quarantine.
export function reportOnly(runs, list, env = process.env, today = undefined) {
  if (env.GITHUB_ACTIONS !== "true") return runs;
  // (an expired entry is inert: its suite runs as any suite, its failure the job's)
  const web = new Map(inForce(list, today).filter((e) => e.suite === "web").map((e) => [e.name, e]));
  return [...runs.filter((r) => !web.has(r.file)), ...runs.filter((r) => web.has(r.file)).map((r) => ({ ...r, quarantine: web.get(r.file) }))];
}

// The runs, one at a time (stopping at the first failure) or `workers` at a time (runParallel); a report-only one's
// result never stops them, and fails the run only when it was cut off.  The run's exit code.
export async function runSuites(runs, label, workers = 1) {
  if (workers > 1) return runParallel(runs, workers, label);
  runs = [...runs.filter((r) => !r.quarantine), ...runs.filter((r) => r.quarantine)];
  let ran = 0, cut = false;
  for (const r of runs) {
    console.log(`START ${r.target}: ${command(r)}`);
    if (r.quarantine) {
      const t0 = Date.now(), { child, done, kill } = spawnRun(r, ["inherit", "pipe", "pipe"]), out = [];
      child.stdout.on("data", (d) => { out.push(d); process.stdout.write(d); });
      child.stderr.on("data", (d) => { out.push(d); process.stderr.write(d); });
      // (its own process group doesn't get the job's signals: they go to it here, and end the run)
      let stopped = null;
      const on = (sig, code) => () => { stopped = code; kill(sig); };
      const term = on("SIGTERM", 143), int = on("SIGINT", 130);
      process.once("SIGTERM", term);
      process.once("SIGINT", int);
      const { status, signal, error, timedOut } = await done;
      process.off("SIGTERM", term);
      process.off("SIGINT", int);
      if (stopped !== null) return stopped;
      // (its output went straight to ours and may not have ended its line: what follows starts one of its own)
      process.stdout.write("\n");
      if (report(r, status, signal, error, timedOut, ((Date.now() - t0) / 1000).toFixed(1), Buffer.concat(out).toString())) cut = true;
      ran++;
      continue;
    }
    const res = spawnSync(r.runner, [...(r.test ? ["--test"] : []), r.file, ...r.args], { stdio: "inherit", env: runEnv(r) });
    if (res.error) {
      console.error(`web-tests: ${r.runner}: ${res.error.message}`);
      return 127;
    }
    if (res.status !== 0) {
      console.error(`FAILED ${r.target}: ${command(r)} (${res.signal ?? `exit ${res.status}`})`);
      // (as the shell reports a signal: 128 + its number)
      return res.status ?? 128 + (constants.signals[res.signal] ?? 0);
    }
    ran++;
  }
  // (the run's own count, so a run that ran nothing, or less than its plan, can never pass silently)
  console.log(`web-tests: ran ${ran} of ${runs.length} (${label})`);
  return ran > 0 && ran === runs.length && !cut ? 0 : 1;
}

// A target's runs, less the quarantined ones: the run's exit code.
function runTarget(runs, target, label = target) {
  let skipped, list;
  try {
    list = readQuarantine(process.env.SB_QUARANTINE_LIST || undefined);
    ({ keep: runs, skipped } = quarantined(runs, list));
  } catch (e) {
    console.error(`::error::the flake quarantine list is malformed: ${e.message}`);
    return 1;
  }
  for (const { run, entry } of skipped) console.log(`quarantine: skipped (it runs nightly): ${run.target}: ${command(run)} (#${entry.issue}, until ${entry.expires})`);
  if (runs.length === 0) {
    console.log(`web-tests: every suite of ${label} is quarantined: nothing to run`);
    return 0;
  }
  return runSuites(reportOnly(runs, list), label, WORKERS[target] ?? 1);
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === "check") {
    let all;
    try {
      all = allHeaders();
    } catch (e) {
      console.error(e.message);
      return 1;
    }
    const problems = check(all, workflowText());
    for (const p of problems) console.error(p);
    const runs = all
      .flatMap(({ found }) => found)
      .filter((h) => h.kind === "run").length;
    console.log(
      `${all.length} suites, ${runs} runs: ${problems.length ? `${problems.length} problems` : "ok"}`,
    );
    return problems.length ? 1 : 0;
  }
  if (cmd === "plan") {
    const json = rest.includes("--json");
    const shardAt = rest.indexOf("--shard");
    const spec = shardAt < 0 ? undefined : rest[shardAt + 1];
    const target = rest.find((a, i) => a !== "--json" && a !== "--shard" && (shardAt < 0 || i !== shardAt + 1));
    let runs;
    try {
      runs = shard(plan(allHeaders(), target), spec, target);
    } catch (e) {
      console.error(e.message);
      return 2;
    }
    if (json)
      console.log(
        JSON.stringify(
          runs.map((r) => ({ target: r.target, command: command(r) })),
          null,
          1,
        ),
      );
    else for (const r of runs) console.log(`${r.target}\t${command(r)}`);
    return 0;
  }
  if (cmd === "run" && (rest.length === 1 || (rest.length === 3 && rest[1] === "--shard"))) {
    const target = rest[0], spec = rest[1] === "--shard" ? rest[2] : undefined;
    let runs, all;
    try {
      all = allHeaders();
      // (a fast pull request's changed suites run in one job: scripts/ci-paths.mjs gives it the one shard 1/1)
      const changed = target === "web-runner" && (!spec || spec === "1/1") ? changedForJob(headers) : null;
      if (changed) {
        const wanted = new Set(changed.map((h) => JSON.stringify(h)));
        return runChanged(plan(all).filter((h) => wanted.has(JSON.stringify(h))), runTarget);
      }
      runs = shard(plan(all, target), spec, target);
    } catch (e) {
      console.error(e.message);
      return 2;
    }
    if (runs.length === 0) {
      console.error(`web-tests: no suite names target ${target}${spec ? ` in shard ${spec}` : ""}`);
      return 1;
    }
    // (after the shard: a skip never moves another suite to another shard)
    return runTarget(runs, target, target + (spec ? ` shard ${spec}` : ""));
  }
  console.error(
    "usage: node scripts/web-tests.mjs run TARGET [--shard K/N] | plan [TARGET] [--shard K/N] [--json] | check",
  );
  return 2;
}

// (run as a script, by any path to it, a symlink or a relative one included: a guard that compared the
// raw argv[1] did nothing, and exited 0, through a symlink)
const isMain = () => {
  try {
    return (
      import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
    );
  } catch {
    return false;
  }
};
if (isMain())
  Promise.resolve(main(process.argv.slice(2))).then((code) => {
    process.exitCode = code;
  });
