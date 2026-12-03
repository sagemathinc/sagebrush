// ci: inline (ci.yml)
// scripts/check-ci-summary.mjs on planted workflows: a job outside the ci summary's needs or RESULTS is caught, and
// so are a stale NOT_GATED entry and a RESULTS name the summary doesn't need
import assert from "node:assert/strict";
import { NOT_GATED, problems as check } from "./check-ci-summary.mjs";

// (planted workflows have none of the real NOT_GATED jobs unless a case adds them)
const problems = (text, notGated = new Map()) => check(text, notGated);

const wf = ({ jobs = ["a", "b"], needs = ["a", "b"], results = ["a", "b"], extra = "" } = {}) => `name: ci
on: push
jobs:
${jobs.map((j) => `  ${j}:\n    runs-on: x\n    steps:\n      - run: true\n`).join("")}${extra}  ci:
    if: always()
    needs:
${needs.map((n) => `      - ${n}\n`).join("")}    runs-on: x
    steps:
      - name: require every selected job to pass
        env:
          RESULTS: >-
            ${results.map((r) => `\${{ needs.${r}.result }}`).join(" ")}
        run: true
`;
let n = 0;
const ok = (text, what) => { assert.deepEqual(problems(text), [], what); n++; };
const bad = (text, re, what) => { const p = problems(text); assert.ok(p.some((x) => re.test(x)), `${what}: ${JSON.stringify(p)}`); n++; };

ok(wf(), "every job listed");
bad(wf({ jobs: ["a", "b", "c"] }), /^c isn't in ci's needs$/, "a job outside the needs");
bad(wf({ jobs: ["a", "b", "c"], needs: ["a", "b", "c"] }), /^c isn't in ci's RESULTS$/, "a job outside RESULTS");
bad(wf({ results: ["a", "b", "z"] }), /RESULTS reads z, which it doesn't need/, "RESULTS names a job it doesn't need");
bad(wf({ needs: ["a", "b", "z"] }), /needs z, which isn't a job/, "needs a job that doesn't exist");
// (the NOT_GATED jobs: allowed outside, refused inside, and a stale entry is caught when the job is gone)
const real = (text, re, what) => { const p = check(text); assert.ok(re ? p.some((x) => re.test(x)) : p.length === 0, `${what}: ${JSON.stringify(p)}`); n++; };
real(wf({ jobs: ["a", "b", ...NOT_GATED.keys()] }), null, "NOT_GATED jobs outside the summary");
real(wf({ jobs: ["a", ...NOT_GATED.keys()], needs: ["a", "wasm-pins"], results: ["a", "wasm-pins"] }), /wasm-pins is NOT_GATED but in ci/, "a NOT_GATED job inside");
real(wf({ jobs: ["a", "b"] }), /NOT_GATED lists wasm-pins, which isn't a job/, "a stale NOT_GATED entry");
bad("name: x\n", /no jobs/, "no jobs block");
// (job ids with "_" or capitals, as GitHub allows: an omitted python_smoke is caught; Codex on #3313)
bad(wf({ jobs: ["a", "b", "python_smoke"] }), /^python_smoke isn't in ci's needs$/, "an underscore job outside the needs");
bad(wf({ jobs: ["a", "b", "Lint"], needs: ["a", "b", "Lint"] }), /^Lint isn't in ci's RESULTS$/, "a capitalised job outside RESULTS");
ok(wf({ jobs: ["a", "b", "python_smoke"], needs: ["a", "b", "python_smoke"], results: ["a", "b", "python_smoke"] }), "an underscore job listed");
// (a YAML comment after a job id, or after a needs entry: still read; Codex on #3313)
bad(wf({ extra: "  python_smoke: # Check Python compatibility\n    runs-on: x\n    steps:\n      - run: false\n" }), /^python_smoke isn't in ci's needs$/, "a commented job outside the needs");
bad(wf({ extra: "  python_smoke: # c\n    runs-on: x\n    steps:\n      - run: false\n" }), /^python_smoke isn't in ci's RESULTS$/, "a commented job outside RESULTS");
ok(wf({ jobs: ["a", "b"], needs: ["a # the first", "b"] }), "a commented needs entry");
// (a comment's text names no job: "# see - c" doesn't make c a dependency, and "# - a" can't stand in for a; SEC on
// #3313)
bad(wf({ jobs: ["a", "b", "c"], needs: ["a", "b # see - c"], results: ["a", "b", "c"] }), /^c isn't in ci's needs$/, "a job named only in a comment");
bad(wf({ needs: ["b # - a"], results: ["b"] }), /^a isn't in ci's needs$/, "a missing job masked by a comment");
// (a comment holding a Unicode line or paragraph separator still ends only at the newline; Codex on #3313)
ok(wf({ needs: ["a # Always run\u2028", "b # x\u2029y"] }), "comments with U+2028 and U+2029");
console.log(`check-ci-summary: ${n} planted cases pass`);
