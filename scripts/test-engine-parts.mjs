// ci: checks.3 order=153
// The engine jobs' parts (Dec 5 2026: engine-native and engine-cpython split by a matrix, each part on a runner of its
// own, so neither is the longest job on make test's critical path): every row runs in exactly one part, and the
// matrix names exactly the parts the scripts know.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const ci = JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", join(root, ".github/workflows/ci.yml")], { encoding: "utf8" }));
let n = 0;
const ok = (c, name) => (assert.ok(c, name), n++);

// ---- engine-native: scripts/native-ci.sh's parts
const native = ci.jobs["engine-native"];
const parts = native.strategy.matrix.part;
ok(JSON.stringify(parts) === '["sage","corpora","node"]' && native.strategy["fail-fast"] === false, "engine-native: the matrix is sage, corpora, node, none cancelling another");
ok(native.steps.some((s) => s.run === "sh scripts/native-ci.sh ${{ matrix.part }}"), "engine-native runs native-ci.sh with its part");
const sh = readFileSync(join(root, "scripts/native-ci.sh"), "utf8").split("\n");
// (each row's part: the `if in_part X; then` block it is in; the goldens' diff, after every block, runs in all)
const rows = [];
let block = null;
for (const l of sh) {
  const m = /^if in_part ([a-z]+); then$/.exec(l);
  if (m) block = m[1];
  else if (l === "fi") block = null;
  else if (/^\s*run /.test(l)) rows.push({ part: block, row: l.trim() });
}
const inParts = rows.filter((r) => r.part !== null);
ok(inParts.length >= 10 && inParts.every((r) => parts.includes(r.part)), `every test row is in a part of the matrix (${inParts.length} rows)`);
ok(parts.every((p) => inParts.some((r) => r.part === p)), "every part of the matrix has rows");
ok(new Set(inParts.map((r) => r.row)).size === inParts.length, "no row runs in two parts");
const always = rows.filter((r) => r.part === null).map((r) => r.row);
ok(always.length === 1 && always[0].startsWith("run git diff --exit-code -- sage-tests"), "only the goldens' check runs in every part");
ok(sh.includes('case "$PART" in sage|corpora|node|all) ;; *) echo "native-ci.sh: unknown part $PART (sage, corpora, node or all)" >&2; exit 2;; esac'), "an unknown part is refused, never run as nothing");
// (an empty part is refused before any setup: the script stops at its part check, exit 2)
for (const arg of ["", "bogus"]) {
  const r = spawnSync("sh", [join(root, "scripts/native-ci.sh"), arg], { cwd: root, encoding: "utf8", timeout: 20000 });
  ok(r.status === 2 && /unknown part/.test(r.stderr), `native-ci.sh ${JSON.stringify(arg)}: refused with exit 2 before setup (${r.status})`);
}
for (const p of ["sage", "corpora", "node"]) ok(sh.join("\n").includes(`if in_part ${p}; then`), `native-ci.sh knows part ${p}`);
// (the hooks addon, which only the panic rows use, is built in the node part only)
ok(/if in_part node; then\n  \(cd engine\/node && cargo build --release -p sagebrush-node --features test-hooks\)/.test(sh.join("\n")), "the test-hooks addon is built only where the panic rows run");

// ---- engine-cpython: its two test steps
const cp = ci.jobs["engine-cpython"];
ok(JSON.stringify(cp.strategy.matrix.part) === '["a","b"]' && cp.strategy["fail-fast"] === false, "engine-cpython: the matrix is a, b, none cancelling another");
const build = cp.steps.find((s) => s.name === "CPython extension");
ok(build && !build.if && /maturin build --release/.test(build.run) && /pip install engine\/py\/dist/.test(build.run), "the extension is built and installed in both parts");
const step = (p) => cp.steps.filter((s) => s.if === `matrix.part == '${p}'`);
// (#4462: a row is the command bash runs, so its comment goes: a # that starts a word, outside quotes, to the end of
// the line; a quoted or escaped #, or one inside a word, stays. Bash's blanks are only space and tab (a no-break space
// is part of the word, #9513), and a line with $'...', a command or process substitution or a backquote is kept
// whole, so the pin refuses it rather than guess where its comment starts.)
const blank = /[ \t]/;
const uncomment = (l) => {
  if (/`|\$\(|\$'|[<>]\(/.test(l)) return l;
  let q = null, start = true;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) { if (c === q) q = null; else if (c === "\\" && q === '"') i++; }
    else if (c === "#" && start) return l.slice(0, i);
    else {
      if (c === "'" || c === '"') q = c;
      else if (c === "\\") i++;
      start = blank.test(c) || /[|&;()<>]/.test(c);
      continue;
    }
    start = false;
  }
  return l;
};
const trimBlanks = (l) => l.replace(/^[ \t]+|[ \t]+$/g, "");
const runLines = (run) => run.split("\n").map((l) => trimBlanks(uncomment(l))).filter((l) => l);
const lines = (p) => step(p).flatMap((s) => runLines(s.run));
ok(step("a").length === 1 && step("b").length === 1, "one test step per part");
const a = lines("a"), b = lines("b");
ok(a.length >= 15 && b.length >= 15 && a.every((l) => !b.includes(l)), `each part runs its own tests, none in both (${a.length} and ${b.length})`);
ok(new Set(a).size === a.length && new Set(b).size === b.length, "no test runs twice within a part");

// #4116: deletion escaped the old minimum-count check. Preserve the intended
// invocations (including flags/env and their part), not a scan of test helpers.
// Spec: https://github.com/sagemathinc/sagebrush/pull/4095#issuecomment-7441352214
const expectedPython = {
  a: [
    "python3 engine/py/test_audit.py",
    "python3 engine/py/test_certify.py",
    "python3 engine/py/test_bench.py",
    "python3 engine/py/test_mcp.py",
    "python3 engine/py/test_runs.py",
    "python3 engine/py/test_runs_sweep.py",
    "python3 engine/py/test_workspace_tools.py",
    "python3 engine/py/test_latex_comments.py",
    "python3 engine/py/test_matrix_checks.py",
    "python3 engine/py/test_sage_colors.py",
    "python3 engine/py/test_pairing.py",
    "python3 engine/py/test_chat.py",
    "python3 engine/py/test_sage_names.py",
    "python3 engine/py/test_limits.py",
    "python3 engine/py/test_engine_errors.py",
    "python3 engine/py/test_bernoulli.py",
    "python3 engine/py/test_series_ops.py",
    "python3 engine/py/test_partitions.py",
    "python3 engine/py/test_poly_mul.py",
    "python3 engine/py/test_modular_forms.py",
    "python3 engine/py/test_cusp_hecke.py",
    "python3 -m pip install numpy==2.5.1",
    "python3 engine/py/test_qq_numpy.py",
    "python3 engine/py/test_zz_gcd.py",
  ],
  b: [
    "python3 engine/py/test_factor_callback.py",
    "python3 engine/py/test_memguard.py",
    "python3 engine/py/test_capacity.py",
    "python3 engine/py/test_session_ctrl.py",
    "python3 engine/py/test_ctrlc_cleanup.py",
    "python3 engine/py/test_python_floor.py --wheel",
    "python3 engine/py/test_progress.py",
    "python3 engine/py/test_kedlaya.py",
    "BENCH_CI=1 python3 bench/core/test_expected_inputs.py",
    "python3 bench/core/test_runner.py",
    "python3 bench/core/test_shard.py",
    "python3 engine/py/test_ffmat_echelon.py",
    "python3 engine/py/test_ech_bin.py",
    "python3 engine/py/test_mul_bin.py",
    "python3 test/ff_poly_bin.py",
    "python3 sage-tests/run_cpython.py -v",
  ],
};
function checkPythonPart(actual, part) {
  assert.deepEqual(actual.toSorted(), expectedPython[part].toSorted(),
    `engine-cpython part ${part}: complete intended invocations`);
}
for (const [part, actual] of [["a", a], ["b", b]]) {
  checkPythonPart(actual, part);
  n++;
  // Deleting any required invocation must fail the same validator the workflow
  // uses. Keep a valid reordered positive: this pins membership, not ordering.
  checkPythonPart(expectedPython[part].toReversed(), part);
  n++;
  for (const row of expectedPython[part]) {
    assert.throws(() => checkPythonPart(actual.filter((line) => line !== row), part),
      /complete intended invocations/, `part ${part}: refuses deletion of ${row}`);
    n++;
  }
}
// (#4462: a trailing comment leaves the invocation as it is; a # that bash keeps stays part of the row)
for (const [l, want] of [
  ["python3 engine/py/test_factor_callback.py # Callback coverage", "python3 engine/py/test_factor_callback.py"],
  ["python3 engine/py/test_factor_callback.py\t#tab", "python3 engine/py/test_factor_callback.py"],
  ["python3 x.py;# after ;", "python3 x.py;"],
  ["# a whole-line comment", ""],
  ["python3 x.py a#b", "python3 x.py a#b"],
  ["python3 x.py '# quoted' \"# too\" \\#escaped", "python3 x.py '# quoted' \"# too\" \\#escaped"],
  ["python3 x.py \"a\\\" # in\" # out", "python3 x.py \"a\\\" # in\""],
  // (#9513: bash's own output for each: an escaped space is part of the word, a no-break space is no blank, and a line
  // bash would parse beyond quotes is kept whole)
  ["echo a\\ #literal # c", "echo a\\ #literal"],
  ["python3 x.py\u00a0# c", "python3 x.py\u00a0# c"],
  ["python3 x.py\u00a0 # c", "python3 x.py\u00a0"],
  ["echo $'it\\'s # literal' # c", "echo $'it\\'s # literal' # c"],
  ["echo \"$(printf '%s' \" # arg\")\" # c", "echo \"$(printf '%s' \" # arg\")\" # c"],
  ["echo `echo #x` # c", "echo `echo #x` # c"],
]) ok(trimBlanks(uncomment(l)) === want, `uncomment ${JSON.stringify(l)} is ${JSON.stringify(want)}`);
// (through the step's own line reading: the part b step's run text with the row edited)
const callbackRow = /^([ \t]*)python3 engine\/py\/test_factor_callback\.py(?=[ \t]|$).*$/m;
const bRun = (edit) => runLines(step("b")[0].run.replace(callbackRow, (_, ind) => ind + edit));
ok(callbackRow.test(step("b")[0].run), "part b's run text has the callback row to edit");
for (const tail of [" # Callback coverage", "\t# Callback coverage", "  # Callback coverage  "]) {
  checkPythonPart(bRun(`python3 engine/py/test_factor_callback.py${tail}`), "b");
  n++;
}
for (const tail of [" '# not a comment'", "\u00a0# Callback coverage", "\u00a0 # Callback coverage", "\u00a0"]) {
  assert.throws(() => checkPythonPart(bRun(`python3 engine/py/test_factor_callback.py${tail}`), "b"),
    /complete intended invocations/, `part b: ${JSON.stringify(tail)} changes the invocation, refused`);
  n++;
}
ok(cp.steps.every((s) => !s.run || s === build || step("a").includes(s) || step("b").includes(s) || !/python3 (engine\/py|bench|sage-tests|test)\//.test(s.run)), "no test runs outside the two parts' steps");

// ---- make test packs each part as a unit of its own: ci-local plans one run per part
const plan = JSON.parse(execFileSync("python3", [join(root, "scripts/ci-local.py"), "--list-json"], { cwd: root, encoding: "utf8" }));
const runs = Object.fromEntries(plan.jobs.map((j) => [j.name, j.runs]));
ok(runs["engine-native"] === 3 && runs["engine-cpython"] === 2, `ci-local plans 3 runs of engine-native and 2 of engine-cpython (${runs["engine-native"]}, ${runs["engine-cpython"]})`);
console.log(`engine parts: ${n} checks ok`);
