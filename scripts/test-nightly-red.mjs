// ci: checks.6 order=39
// scripts/nightly-red.mjs: the failing suites and tests it reads from a job's log (the web-tests runner's FAILED lines,
// node:test's not-ok and ✖ lines, timestamps stripped, each once), and the report it posts.
import assert from "node:assert/strict";
import { failuresIn, findOpen, report, TITLE, LABEL } from "./nightly-red.mjs";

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

const text = report({ url: "https://x/runs/1", sha: "a".repeat(40), date: "2026-12-02" }, [
  { name: "web-runner", url: "https://x/job/2", failures: ["web-runner: bun web/a.mjs", "a `quoted` name"] },
  { name: "webkit", url: "https://x/job/3", failures: [] },
]);
assert.match(text, /^The nightly run https:\/\/x\/runs\/1 \(aaaaaaaaaaaa, 2026-12-02\) failed:/);
assert.match(text, /- \*\*web-runner\*\* \(\[log\]\(https:\/\/x\/job\/2\)\)\n  - `web-runner: bun web\/a\.mjs`\n  - `a 'quoted' name`/);
assert.match(text, /- \*\*webkit\*\* .*\n  - \(no failing test named in its log: see the log\)/);
const many = report({ url: "u", sha: "b".repeat(40), date: "d" }, [{ name: "j", url: "v", failures: Array.from({ length: 35 }, (_, i) => `t${i}`) }]);
assert.match(many, /- \.\.\. and 5 more/);
// (a very long name is cut; a body over GitHub's limit is cut and says so)
const long = report({ url: "u", sha: "c".repeat(40), date: "d" }, [{ name: "j", url: "v", failures: ["x".repeat(1000)] }]);
assert.ok(long.includes("x".repeat(300) + "...") && !long.includes("x".repeat(301)));
const huge = report({ url: "u", sha: "c".repeat(40), date: "d" }, Array.from({ length: 300 }, (_, i) => ({ name: `job ${i}`, url: "v", failures: Array.from({ length: 30 }, (_, k) => `${i}-${k}-` + "y".repeat(250)) })));
assert.ok(huge.length <= 60100 && huge.endsWith("(cut at 60000 characters: see the run)"));
// (cut at whole lines: every name's code span closed)
assert.ok(huge.split("\n").every((l) => (l.match(/`/g) ?? []).length % 2 === 0), "no line left with an unclosed code span");
// (the open issue found on any page: newest first, so it is often past the first hundred)
const pages = (n, at) => (path) => {
  const page = Number(/[?&]page=(\d+)/.exec(path)[1]);
  if (page > n) return [];
  return Array.from({ length: page < n ? 100 : 7 }, (_, i) => (page === at && i === 3 ? { number: 9001, title: TITLE } : { number: page * 1000 + i, title: `other ${i}` }));
};
assert.equal(findOpen(pages(3, 2), "o/r"), 9001, "on page 2");
assert.equal(findOpen(pages(3, 0), "o/r"), null, "none: every page read, the last short");
assert.equal(findOpen(() => [{ number: 5, title: TITLE, pull_request: {} }], "o/r"), null, "a pull request of that title isn't it");
assert.equal(TITLE, "Nightly long tier is red");
assert.equal(LABEL, "backlog");
console.log("nightly-red: 16 checks passed");
