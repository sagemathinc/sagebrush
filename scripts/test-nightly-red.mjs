// ci: checks.6 order=39
// scripts/nightly-red.mjs: the failing suites and tests it reads from a job's log (the web-tests runner's FAILED lines,
// node:test's not-ok and ✖ lines, timestamps stripped, each once), and the report it posts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { failuresIn, findOpen, report, reported, TITLE, LABEL } from "./nightly-red.mjs";

const log = [
  "﻿2026-12-01T23:23:57.6951910Z FAILED web-runner: CHROME=google-chrome bun web/notebook/test-journal.mjs (exit 1) after 37.1s",
  "2026-12-01T23:23:57.6952490Z FAIL: 1 of 222 checks",
  "2026-12-01T23:15:34.0757497Z FAILED checks.3: node scripts/test-merge-queue.mjs (exit 1)",
  "2026-12-01T20:00:00.0000000Z not ok 7 - the base census is the census recomputed at its commit",
  "2026-12-01T20:00:00.0000000Z ✖ section 7.4: code sinks by resolved capability (1511.97ms)",
  "2026-12-01T20:00:00.0000000Z ✖ failing tests:",
  "2026-12-01T20:00:00.0000000Z ✖ section 7.4: code sinks by resolved capability (1511.97ms)",
  "2026-12-01T20:00:00.0000000Z ok   a passing line",
].join("\n");
assert.deepEqual(failuresIn(log), [
  "web-runner: CHROME=google-chrome bun web/notebook/test-journal.mjs",
  "checks.3: node scripts/test-merge-queue.mjs",
  "the base census is the census recomputed at its commit",
  "section 7.4: code sinks by resolved capability",
]);
assert.deepEqual(failuresIn("all passed\n"), []);
// (a nested subtest's lines are indented, and a run cut short has no summary: still named)
assert.deepEqual(failuresIn("2026-12-01T20:00:00.0000000Z     ✖ nested failure (3.1ms)\n  not ok 2 - nested not ok\n"), ["nested failure", "nested not ok"]);

const text = report({ url: "https://x/runs/1", sha: "a".repeat(40), date: "2026-12-02" }, [
  { name: "web-runner", url: "https://x/job/2", failures: ["web-runner: bun web/a.mjs", "a `quoted` name"] },
  { name: "webkit", url: "https://x/job/3", failures: [] },
]);
assert.match(text, /^The nightly run https:\/\/x\/runs\/1 \(aaaaaaaaaaaa, 2026-12-02\) failed:/);
assert.match(text, /:\n\n- \*\*web-runner\*\* \(\[log\]\(https:\/\/x\/job\/2\)\)\n- \*\*webkit\*\* \(\[log\]\(https:\/\/x\/job\/3\)\)\n/, "every job's link first");
assert.match(text, /- \*\*web-runner\*\*\n  - `web-runner: bun web\/a\.mjs`\n  - `a 'quoted' name`/);
assert.match(text, /- \*\*webkit\*\*\n  - \(no failing test named in its log: see the log\)/);
const many = report({ url: "u", sha: "b".repeat(40), date: "d" }, [{ name: "j", url: "v", failures: Array.from({ length: 35 }, (_, i) => `t${i}`) }]);
assert.match(many, /- \.\.\. and 5 more/);
// (a very long name is cut; a body over GitHub's limit is cut and says so)
const long = report({ url: "u", sha: "c".repeat(40), date: "d" }, [{ name: "j", url: "v", failures: ["x".repeat(1000)] }]);
assert.ok(long.includes("x".repeat(300) + "...") && !long.includes("x".repeat(301)));
const huge = report({ url: "u", sha: "c".repeat(40), date: "d" }, Array.from({ length: 300 }, (_, i) => ({ name: `job ${i}`, url: "v", failures: Array.from({ length: 30 }, (_, k) => `${i}-${k}-` + "y".repeat(250)) })));
assert.ok(huge.length <= 60100 && huge.endsWith("(cut at 60000 characters: see the run)"));
// (every failed job's link survives the cut: 18 jobs, 30 names each of 135 characters)
const wide = report({ url: "u", sha: "c".repeat(40), date: "d" }, Array.from({ length: 18 }, (_, i) => ({ name: `job-${i}`, url: `https://x/job/${i}`, failures: Array.from({ length: 30 }, (_, k) => `${i}-${k}-`.padEnd(135, "z")) })));
for (let i = 0; i < 18; i++) assert.ok(wide.includes(`[log](https://x/job/${i})`), `job ${i}'s link`);
// (cut at whole lines: every name's code span closed)
assert.ok(huge.split("\n").every((l) => (l.match(/`/g) ?? []).length % 2 === 0), "no line left with an unclosed code span");
// (a suite's own FAIL rows count only where nothing else is named: a job stopped at its time limit has no summary)
assert.deepEqual(failuresIn("2026-12-29T09:00:00.0000000Z FAIL A14-1: timed out\n2026-12-29T09:00:01.0000000Z FAIL A14-1: timed out\nFAIL A14-2: timed out\n"), ["A14-1: timed out", "A14-2: timed out"]);
assert.deepEqual(failuresIn("FAIL A14-1: timed out\nFAILED web-artifacts.3: bun web/a.mjs (exit 1)\n"), ["web-artifacts.3: bun web/a.mjs"]);
// (a job stopped at its time limit is "cancelled" to GitHub: reported too, and said)
assert.deepEqual(reported([["a", "success"], ["b", "failure"], ["c", "cancelled"], ["d", "timed_out"], ["e", "skipped"], ["ci", "failure"], ["nightly-red", null]].map(([name, conclusion]) => ({ name, conclusion }))).map((j) => j.name), ["b", "c", "d"]);
assert.match(report({ url: "u", sha: "d".repeat(40), date: "d" }, [{ name: "c", url: "v", stopped: true, failures: [] }]), /- \*\*c\*\* \(\[log\]\(v\)\): stopped before its end \(its time limit, or by hand\)\n/);
// (the open issue: the stand-in answers as GitHub does, a 422 for a page's number on a long list)
const github = (items) => (path) => {
  if (/[?&]page=/.test(path)) throw new Error("gh: Pagination with the page parameter is not supported for large datasets, please use cursor based pagination (after/before) (HTTP 422)");
  return items;
};
const others = Array.from({ length: 350 }, (_, i) => ({ number: 9000 - i, title: `other ${i}` }));
assert.equal(findOpen(github([...others, { number: 4748, title: TITLE }]), "o/r"), 4748, "past the first pages");
assert.equal(findOpen(github(others), "o/r"), null, "none");
assert.equal(findOpen(github([{ number: 5, title: TITLE, pull_request: {} }]), "o/r"), null, "a pull request of that title isn't it");
// (a list that can't be read is an error, never "none": that would open a second issue)
assert.throws(() => findOpen(() => { throw new Error("HTTP 502"); }, "o/r"), /502/);
assert.throws(() => findOpen(() => ({ message: "no" }), "o/r"), /can't be read/);
// (TAP rows marked TODO or SKIP aren't failures: 30 indented TODO rows don't use up the names before the real one)
const todo = Array.from({ length: 30 }, (_, i) => `    not ok ${i + 1} - pending ${i} # TODO later`).concat(["    not ok 31 - genuine failure", "not ok 1 - its suite", "  not ok 2 - skipped one # SKIP no runner"]).join("\n");
assert.deepEqual(failuresIn(todo), ["genuine failure", "its suite"]);
// (found whatever its labels: a person relabelled it from backlog to bug, and a lookup by label made a second issue)
const asked = [];
assert.equal(findOpen((path) => (asked.push(path), [{ number: 77, title: TITLE, labels: [{ name: "bug" }] }]), "o/r"), 77, "relabelled");
assert.ok(asked.every((p) => !/labels=/.test(p)), "the lookup filters on no label");
assert.deepEqual(asked, ["repos/o/r/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100"], "one list: the bot's own open issues");
// (windows-smoke and size-base run outside ci's aggregate: a nightly run where only one fails still reports)
const job = /\n  nightly-red:\n([\s\S]*?)\n  [a-z]/.exec(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8") + "\n  z")[1];
assert.match(job, /needs: \[ci, windows-smoke, size-base\]/);
for (const j of ["ci", "windows-smoke", "size-base"]) assert.ok(job.includes(`needs.${j}.result == 'failure'`), `nightly-red runs when ${j} fails`);
assert.equal(TITLE, "Nightly long tier is red");
assert.equal(LABEL, "backlog");
console.log("nightly-red: 56 checks passed");
