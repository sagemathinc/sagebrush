// ci: checks.3 order=152
// The flake quarantine's detector (scripts/flake-quarantine.mjs), its plan without GitHub: a new flake gets one issue
// and, once the issue exists, an entry expiring 7 days after it opened; a flake seen again adds its run to its issue;
// a test it can't or mustn't skip gets its issue only; more than MAX_NEW new flakes at once is one health issue; an
// issue past its deadline, and an expired entry whose issue is open, are escalated once and the entry kept; a fixed
// issue's entry leaves the list; the list it proposes is well formed; and its workflow runs it only from master's
// schedule or a dispatch, on GitHub's machines, with the App's key in a master-only environment.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ESCALATED, MAX_NEW, issueBody, keyOf, nextList, noSkip, plan, readIssue } from "./flake-quarantine.mjs";

let checks = 0;
const eq = (a, b, what = "") => (assert.deepEqual(a, b, what), checks++);
const ok = (c, what) => (assert.ok(c, what), checks++);
const URL_ = "https://github.com/o/r";
const T = (name, extra = {}) => ({ suite: "rust", name, binary: "sagebrush-sym::trace_stop", ...extra });
const issue = (number, test, runs, created, extra = {}) => ({ number, state: "open", state_reason: null, labels: ["flake-quarantine"], created_at: `${created}T10:00:00Z`, body: issueBody(test, runs, created, URL_, noSkip(test)), ...extra });
const TODAY = "2026-12-03";

// the issue body carries the flake, and reads back exactly (a name that would close the HTML comment included)
{
  const t = T("a_b", { sources: ["x"], touched: false });
  eq(readIssue({ body: issueBody(t, [5, 7], TODAY, URL_, null) }), { key: keyOf(t), test: { suite: "rust", name: "a_b", binary: "sagebrush-sym::trace_stop" }, runs: [5, 7] });
  const n = { suite: "node", name: "evil --> <b>x</b> `y`", file: "dist/test/x.test.js" };
  const b = issueBody(n, [1], TODAY, URL_, null);
  eq(b.split("\n")[0].split("-->").length, 2, "the marker line: only its own end");
  eq(readIssue({ body: b }).test.name, n.name);
  ok(b.includes("- due: 2026-12-05"), "the 2-day deadline");
  ok(b.includes("until 2026-12-10"), "the 7-day quarantine");
  eq(readIssue({ body: "no marker" }), null);
  eq(readIssue({ body: "<!-- flake-quarantine {bad} -->" }), null);
}

// what can't or mustn't be skipped by the bot
{
  eq(noSkip(T("x")), null);
  eq(noSkip({ suite: "node", name: "t", file: "dist/test/x.test.js" }), null);
  ok(noSkip({ suite: "node", name: "t", file: "dist/test/security.test.js" }).startsWith("a security"), "security");
  ok(noSkip(T("unsafe_alloc_counts")).startsWith("a security"), "unsafe");
  ok(noSkip({ suite: "node", name: "records census", file: "dist/test/x.test.js" }).startsWith("a security"), "records");
  ok(noSkip({ suite: "web", name: "web/x.mjs" }).startsWith("a web suite"), "web");
  ok(/also run by/.test(noSkip({ suite: "node", name: "t", file: "dist/test/matlab.test.js" })), "a file outside the wrapper");
  ok(/whole file/.test(noSkip({ suite: "node", name: "dist/test/x.test.js", file: "dist/test/x.test.js", wholeFile: true })), "a whole file");
}

// a new flake: an issue now, its entry on the next run (when the issue's number is known)
{
  const p = plan({ flakes: [{ test: T("a"), run: 9 }, { test: T("a"), run: 8 }], issues: [], list: [], today: TODAY });
  eq(p.open.map((o) => [o.test.name, o.runs, o.why]), [["a", [8, 9], null]]);
  eq([p.add, p.update, p.escalate, p.remove, p.health], [[], [], [], [], null]);
  const p2 = plan({ flakes: [], issues: [issue(40, T("a"), [8, 9], TODAY)], list: [], today: TODAY });
  eq(p2.add, [{ suite: "rust", name: "a", binary: "sagebrush-sym::trace_stop", issue: 40, since: TODAY, expires: "2026-12-10", evidence: [8, 9] }]);
  eq(nextList([], p2).length, 1, "a well-formed list");
  eq(plan({ flakes: [], issues: [issue(40, T("a"), [8], TODAY)], list: nextList([], p2), today: TODAY }).add, [], "listed already");
  eq(plan({ flakes: [], issues: [issue(41, { suite: "web", name: "web/x.mjs" }, [8], TODAY)], list: [], today: TODAY }).add, [], "a web suite: its issue only");
  eq(plan({ flakes: [], issues: [issue(40, T("a"), [8], "2026-11-20")], list: [], today: TODAY }).add, [], "past its 7 days, never listed");
}

// seen again: its issue gets the run, no new issue
{
  const p = plan({ flakes: [{ test: T("a"), run: 12 }, { test: T("a"), run: 8 }], issues: [issue(40, T("a"), [8], TODAY)], list: [], today: TODAY });
  eq(p.open, []);
  eq(p.update.map((u) => [u.number, u.runs]), [[40, [8, 12]]]);
  eq(plan({ flakes: [{ test: T("a"), run: 8 }], issues: [issue(40, T("a"), [8], TODAY)], list: [], today: TODAY }).update, [], "a run it has");
  // (a fixed and closed issue's test flaking again: a new issue)
  const closed = issue(40, T("a"), [8], "2026-11-01", { state: "closed", state_reason: "completed" });
  eq(plan({ flakes: [{ test: T("a"), run: 50 }], issues: [closed], list: [], today: TODAY }).open.length, 1);
}

// too many at once: one health issue, nothing quarantined
{
  const flakes = Array.from({ length: MAX_NEW + 1 }, (_, i) => ({ test: T(`t${i}`), run: 100 + i }));
  const p = plan({ flakes, issues: [], list: [], today: TODAY });
  eq([p.open.length, p.health.count], [0, MAX_NEW + 1]);
  eq(plan({ flakes: flakes.slice(1), issues: [], list: [], today: TODAY }).open.length, MAX_NEW, "MAX_NEW is fine");
}

// the deadline and the expiry: escalated once, the entry kept; a fixed issue's entry released
{
  const entry = { suite: "rust", name: "a", binary: "sagebrush-sym::trace_stop", issue: 40, since: "2026-11-25", expires: "2026-12-02", evidence: [8] };
  let p = plan({ flakes: [], issues: [issue(40, T("a"), [8], "2026-11-25")], list: [entry], today: TODAY });
  eq(p.escalate.map((e) => e.number), [40], "once, though both apply");
  eq([p.remove, p.add], [[], []], "kept, not renewed");
  p = plan({ flakes: [], issues: [issue(40, T("a"), [8], "2026-11-25", { labels: ["flake-quarantine", ESCALATED] })], list: [entry], today: TODAY });
  eq(p.escalate, [], "escalated already");
  p = plan({ flakes: [], issues: [issue(40, T("a"), [8], "2026-11-30")], list: [], today: TODAY });
  eq(p.escalate.map((e) => e.why), ["open past its 2-day deadline"], "due Dec 2, escalated Dec 3");
  eq(plan({ flakes: [], issues: [issue(40, T("a"), [8], "2026-12-01")], list: [], today: TODAY }).escalate.length, 0, "due today: not yet");
  const fixed = issue(40, T("a"), [8], "2026-11-25", { state: "closed", state_reason: "completed" });
  p = plan({ flakes: [], issues: [fixed], list: [entry], today: TODAY });
  eq(p.remove, [entry]);
  eq(nextList([entry], p), []);
  eq(plan({ flakes: [], issues: [{ ...fixed, state_reason: "not_planned" }], list: [entry], today: TODAY }).remove, [], "closed unfixed: a person decides");
}

// a malformed list is never proposed
assert.throws(() => nextList([], { add: [{ suite: "rust", name: "bad name!", issue: 1, since: TODAY, expires: "2026-12-30", evidence: [1] }], remove: [] }), /malformed/);
checks++;

// the workflow: master's schedule or a dispatch only, GitHub's machines, the key in its master-only environment
{
  const wf = readFileSync(fileURLToPath(new URL("../.github/workflows/flake-quarantine.yml", import.meta.url)), "utf8");
  ok(/^on:\n  schedule:\n    - cron: "[^"]+"\n  workflow_dispatch:/m.test(wf), "schedule and dispatch, nothing else");
  ok(!/pull_request|merge_group|push:/.test(wf), "no event that runs a pull request's code");
  ok(/runs-on: ubuntu-24\.04\n/.test(wf) && !/self-hosted|SB_CI_RUNNER|CI_RUNNER/.test(wf), "GitHub's machine");
  ok(/environment: wasm-pins\n/.test(wf), "the App's key only through its master-only environment");
  ok(/if: github\.repository == 'sagemathinc\/sagebrush' && github\.ref == 'refs\/heads\/master'/.test(wf), "master only");
  ok(/permissions:\n  contents: read\n  actions: read\n  issues: write\n/.test(wf), "the workflow token's permissions");
}

console.log(`flake-quarantine: ${checks} checks ok`);
