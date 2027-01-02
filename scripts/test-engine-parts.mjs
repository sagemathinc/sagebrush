// ci: checks.3 order=153
// The engine jobs' parts (Dec 5 2026: engine-native and engine-cpython split by a matrix, each part on a runner of its
// own, so neither is the longest job on make test's critical path; engine-modes and modes, Dec 24 2026, so a slow runner ends them in time; the .sage files in halves, Dec 26 2026): every row runs in exactly one part, and the
// matrix names exactly the parts the scripts know.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const ci = JSON.parse(execFileSync("bun", ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", join(root, ".github/workflows/ci.yml")], { encoding: "utf8" }));
let n = 0;
const ok = (c, name) => (assert.ok(c, name), n++);

// ---- engine-native: scripts/native-ci.sh's parts
const native = ci.jobs["engine-native"];
const parts = native.strategy.matrix.part;
ok(JSON.stringify(parts) === '["sage-1","sage-2","corpora","node"]' && native.strategy["fail-fast"] === false, "engine-native: the matrix is sage-1, sage-2, corpora, node, none cancelling another");
ok(native.steps.some((s) => s.run === "sh scripts/native-ci.sh ${{ matrix.part }}"), "engine-native runs native-ci.sh with its part");
const sh = readFileSync(join(root, "scripts/native-ci.sh"), "utf8").split("\n");
// (each row's part: the `if in_part X; then` block it is in; the goldens' diff, after every block, runs in all)
const rows = [];
let block = null;
for (const l of sh) {
  const m = /^if in_part ([a-z0-9-]+); then$/.exec(l);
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
ok(sh.includes('case "$PART" in sage-1|sage-2|corpora|node|all) ;; *) echo "native-ci.sh: unknown part $PART (sage-1, sage-2, corpora, node or all)" >&2; exit 2;; esac'), "an unknown part is refused, never run as nothing");
// (an empty part is refused before any setup: the script stops at its part check, exit 2)
for (const arg of ["", "bogus", "sage", "sage-3"]) {
  const r = spawnSync("sh", [join(root, "scripts/native-ci.sh"), arg], { cwd: root, encoding: "utf8", timeout: 20000 });
  ok(r.status === 2 && /unknown part/.test(r.stderr), `native-ci.sh ${JSON.stringify(arg)}: refused with exit 2 before setup (${r.status})`);
}
// (the .sage files, in halves: both, each once, and nothing else runs them)
assert.deepEqual(rows.filter((r) => r.row.includes("sage-tests/run")), [
  { part: "sage-1", row: "run python3 sage-tests/run.py -v --shard 1/2" },
  { part: "sage-2", row: "run python3 sage-tests/run.py -v --shard 2/2" },
  { part: "sage-2", row: "run python3 sage-tests/run_calculus.py" },
], "engine-native: half of the .sage files in each of two parts");
n++;
for (const p of ["sage-1", "sage-2", "corpora", "node"]) ok(sh.join("\n").includes(`if in_part ${p}; then`), `native-ci.sh knows part ${p}`);
// (a crash's native stacks, scripts/native-stacks.sh, with a gdb, a sudo and a node of the test's own: a process that dies
// by a signal is shown once and its core dump removed, at most three in full, and nothing here can fail native-ci.sh,
// which runs under set -eu; away from GitHub's Linux runners the machine's setting isn't touched)
{
  const d = mkdtempSync(join(tmpdir(), "native-stacks-"));
  const bin = join(d, "bin"), cores = join(d, "cores");
  mkdirSync(bin);
  const tool = (name, body) => writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const HOSTED = { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" };
  const has = 'case "$*" in *mappings*) echo "0x1000 0x2000 0x1000 0x0 r--p /x/other.node"; echo "0x7f00 0x8f00 0x1000 0x0 r--p /x/sagebrush.node"; echo "0x8f00 0x9f00 0x1000 0x1000 r-xp /x/sagebrush.node";; *) echo "GDB $*"; seq 1000;; esac';
  const auxv = (exe) => has.replace('*) echo "GDB', `*auxv*) echo '31   AT_EXECFN            File name of executable        0x7ffe "${exe}"';; *) echo "GDB`);
  tool("node", "exit 0");
  const go = (body, env = HOSTED) => {
    rmSync(cores, { recursive: true, force: true });
    rmSync(join(d, "sudo.log"), { force: true });
    const r = spawnSync("sh", ["-euc", `uname() { echo "\${OS:-Linux}"; }; ulimit() { :; }; . "${join(root, "scripts/native-stacks.sh")}"; stacks_on "${cores}" /x/sagebrush.node; ${body}; echo END`], { encoding: "utf8", timeout: 20000, env: { PATH: `${bin}:/usr/bin:/bin`, ...env } });
    ok(r.status === 0 && r.stdout.endsWith("END\n"), `native stacks never fail their caller (${r.status}: ${r.stderr})`);
    return r.stdout;
  };
  const sudo = () => (existsSync(join(d, "sudo.log")) ? readFileSync(join(d, "sudo.log"), "utf8") : "");
  tool("sudo", `echo "$*" >> "${d}/sudo.log"`);
  tool("gdb", has);
  ok(go("stacks_print", {}) === "END\n" && sudo() === "" && !existsSync(cores), "outside GitHub's runners nothing is set or printed");
  ok(go("stacks_print", { ...HOSTED, OS: "Darwin" }) === "END\n" && sudo() === "", "nor on macOS");
  ok(go("stacks_print") === "END\n" && sudo().includes(`kernel.core_pattern=${cores}/core.%p`), "no crash: nothing printed");
  const one = go(`echo x > "${cores}/core.71"; stacks_print; stacks_print; echo "LEFT:$(ls "${cores}" | wc -l)"`);
  ok(one.split("=== native stacks: process 71 ===").length === 2 && one.endsWith("\nLEFT:0\nEND\n"), "a crash is shown once, its core dump removed");
  ok(one.includes("add-symbol-file /x/sagebrush.node -o 0x7f00 "), "the addon's symbols at its lowest address");
  // (each gdb is told where libraries are before it reads the core dump: everything in / by a link, and no /proc)
  tool("gdb", `echo "GDB $*" >> "${d}/gdb.log"; ls "${cores}/root" > "${d}/root.log"; ${has}`);
  go(`echo x > "${cores}/core.77"; stacks_print; echo "LEFT:$(ls "${cores}" | wc -l)"`);
  const calls = readFileSync(join(d, "gdb.log"), "utf8").split("\n").filter((l) => l.startsWith("GDB ")), seen = readFileSync(join(d, "root.log"), "utf8").split("\n");
  ok(calls.length === 3 && calls.every((c) => c.includes(`-ex set sysroot ${cores}/root `) && c.indexOf("set sysroot") < c.indexOf("core-file")), "no gdb opens the addon by its /proc/self/fd name, a file of gdb's own there");
  ok(seen.includes("usr") && seen.includes("lib") && !seen.includes("proc") && !seen.includes("dev") && !existsSync(join(cores, "root")), "the libraries' directory has neither /proc nor /dev (/dev/fd), and goes afterwards");
  // (a gdb that never ends, whatever it is asked: each of the three is killed, and the job goes on)
  tool("gdb", "trap '' TERM; while :; do sleep 1; done");
  const t0 = Date.now(), hung = go(`STACKS_TIME=1; STACKS_KILL=0.2; echo x > "${cores}/core.78"; stacks_print; echo "LEFT:$(ls "${cores}" | wc -l)"`);
  ok(hung.includes("process 78 ===") && hung.endsWith("LEFT:0\nEND\n") && Date.now() - t0 < 15000, "a gdb that ignores the first signal is killed");
  tool("gdb", has);
  ok(one.split("\n").length < 410, "at most 400 lines of a core dump");
  ok(go("stacks_print", { ...HOSTED, RUNNER_ENVIRONMENT: "self-hosted" }) === "END\n" && sudo() === "", "nor on a self-hosted runner");
  tool("gdb", auxv(join(bin, "node")));
  ok(go(`echo x > "${cores}/core.73"; stacks_print`).includes(`-ex file ${join(bin, "node")} -ex core-file`), "gdb gets the program that crashed");
  tool("gdb", auxv("/nowhere/python3"));
  const other = go(`echo x > "${cores}/core.74"; stacks_print`);
  ok(other.includes("(/nowhere/python3)") && !other.includes("-ex file "), "or none, never another's");
  // (a command that ends the script: its stack is shown as the shell exits, and the exit status stays)
  const early = spawnSync("sh", ["-euc", `uname() { echo Linux; }; ulimit() { :; }; . "${join(root, "scripts/native-stacks.sh")}"; stacks_on "${cores}" /x/a.node; got=$(echo x > "${cores}/core.75"; exit 139); echo NOT`], { encoding: "utf8", timeout: 20000, env: { PATH: `${bin}:/usr/bin:/bin`, ...HOSTED } });
  ok(early.status === 139 && early.stdout.includes("process 75 ===") && !early.stdout.includes("NOT") && !existsSync(join(cores, "core.75")), `an early exit shows its stack and keeps its status (${early.status})`);
  // (a core dump that can't be removed: said once, and the job goes on)
  tool("rm", "exit 1");
  const stuck = go(`echo x > "${cores}/core.76"; stacks_print; stacks_print`);
  ok(stuck.split("process 76 ===").length === 2 && stuck.includes("can't be removed"), "a failed clean-up doesn't end the job");
  rmSync(join(bin, "rm"));
  tool("gdb", has);
  const many = go(`for i in 1 2 3 4 5; do echo x > "${cores}/core.$i"; done; stacks_print`);
  ok(many.split("=== native stacks: process").length === 4 && many.includes("2 more core dumps not shown"), "three of five shown in full");
  // (with STACKS_KEEP: a file for every one of them, and no core dump there; the log as before)
  const keep = join(d, "keep"), five = (env = {}, first = "") => {
    rmSync(keep, { recursive: true, force: true });
    const out = go(`${first} for i in 1 2 3 4 5; do echo MEMORY > "${cores}/core.$i"; done; stacks_print; echo "LEFT:$(ls "${cores}" | wc -l)"`, { ...HOSTED, STACKS_KEEP: keep, ...env });
    return { out, files: existsSync(keep) ? readdirSync(keep).sort() : [] };
  };
  const all = five();
  assert.deepEqual(all.files, [1, 2, 3, 4, 5].map((i) => `stacks-${i}.txt`), "every crash has its file");
  ok(all.files.every((f, i) => { const t = readFileSync(join(keep, f), "utf8"); return t.includes(`core-file ${cores}/core.${i + 1}`) && t.split("\n").length > 1000 && !t.includes("MEMORY"); }), "each with its own stacks, whole, and nothing of the core dump");
  ok(all.out.split("=== native stacks: process").length === 4 && all.out.split("\n").length < 1220 && all.out.includes("2 more core dumps not shown (2 of them written to files)") && all.out.includes("LEFT:0"), "the log still shows three, 400 lines each");
  const late = five({}, "STACKS_LEFT=0;");
  ok(late.out.split("no time left for its stack").length === 4 && !late.out.includes("GDB") && late.out.includes("(0 of them written to files)") && late.out.includes("LEFT:0"), "when the job's time for stacks is used up no gdb starts, and it says so");
  tool("gdb", "trap '' TERM; while :; do sleep 1; done");
  // (gdbs that all hang, three a crash: one deadline for them together, the first three crashes' too)
  const t1 = Date.now(), slow = five({}, "STACKS_TIME=2; STACKS_LEFT=4; STACKS_KILL=0.2;"), took = Date.now() - t1;
  ok(slow.out.includes("LEFT:0") && slow.out.includes("more core dumps not shown") && took < 9000, `gdbs that never end share one deadline (${took} ms)`);
  tool("gdb", has);
  writeFileSync(join(d, "afile"), "");
  ok(five({ STACKS_KEEP: join(d, "afile", "x") }).out.split("=== native stacks: process").length === 4, "a directory that can't be made: the log shows them as before");
  // (the file can't be written, though its directory is there: the log has the same stacks all the same. /dev/full is a full
  //  disk; the directory in the file's place is a file that can't be opened, for root too)
  const lines = (o) => o.replaceAll(/\n.*more core dumps[^]*/g, ""), plain = lines(five().out);
  for (const [how, make] of [["a full disk", `ln -s /dev/full "$f"`], ["a file that can't be opened", `mkdir "$f"`]]) {
    const o = five({}, `mkdir -p "${keep}"; for i in 1 2 3 4 5; do f="${keep}/stacks-$i.txt"; ${make}; done;`).out;
    ok(lines(o) === plain && plain.includes("GDB") && o.includes("LEFT:0"), `${how}: the log shows the same three stacks`);
  }
  tool("gdb", "exit 1");
  go(`echo x > "${cores}/core.72"; stacks_print`); // (gdb fails)
  tool("sudo", "exit 1");
  ok(go("stacks_print").startsWith("native stacks: core dumps can't be kept here"), "without root it says so and goes on");
  rmSync(d, { recursive: true, force: true });
}
ok(sh.includes('stacks_on "$dir/cores" "$SAGEBRUSH_ADDON"') && sh.findIndex((l) => l.startsWith("stacks_on ")) < sh.findIndex((l) => /^\s*run /.test(l)), "native-ci.sh turns them on, for the addon under test, before its first command");
{
  const steps = ci.jobs["engine-native"].steps, run = steps.findIndex((s) => /native-ci\.sh/.test(s.run ?? "")), up = steps.findIndex((s) => /^actions\/upload-artifact@/.test(s.uses ?? ""));
  const dir = steps[run].env.STACKS_KEEP;
  ok(dir === "${{ runner.temp }}/native-stacks" && up > run && steps[up].if === "always()" && steps[up].with.path === `${dir}/stacks-*.txt` && steps[up].with["retention-days"] === 7, "engine-native keeps the stacks' text files, and nothing else, for seven days");
}
ok(sh.findIndex((l) => l.includes('echo "machine: ')) < sh.findIndex((l) => l.startsWith("sh engine/node/build.sh")) && sh.some((l) => l.includes('echo "machine: ')), "native-ci.sh names the machine's processor before it builds");
ok(sh.includes(". scripts/native-stacks.sh") && sh.includes("  stacks_print || true"), "native-ci.sh prints the stacks after each command");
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
    "python3 engine/py/test_start.py",
    "python3 engine/py/test_runs.py",
    "python3 engine/py/test_runs_sweep.py",
    "python3 engine/py/test_workspace_tools.py",
    "python3 engine/py/test_latex_comments.py",
    "python3 engine/py/test_matrix_checks.py",
    "python3 engine/py/test_sage_colors.py",
    "python3 engine/py/test_pairing.py",
    "python3 engine/py/test_chat.py",
    "python3 engine/py/test_sage_names.py",
    "python3 engine/py/test_units.py",
    "python3 engine/py/test_integers.py",
    "python3 engine/py/test_limits.py",
    "python3 engine/py/test_engine_errors.py",
    "python3 engine/py/test_bernoulli.py",
    "python3 engine/py/test_series_ops.py",
    "python3 engine/py/test_partitions.py",
    "python3 engine/py/test_poly_mul.py",
    "python3 engine/py/test_multiset_counts.py",
    "python3 engine/py/test_graph_int.py",
    "python3 engine/py/test_modular_forms.py",
    "python3 engine/py/test_cusp_hecke.py",
    "python3 -m pip install numpy==2.5.1",
    "python3 engine/py/test_qq_numpy.py",
    "python3 sage-tests/run_cpython.py -v --numpy",
    "python3 -m pip install matplotlib==3.11.2",
    "python3 engine/py/test_sage_plot.py",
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

// ---- engine-modes: each mode's test files in one part
const em = ci.jobs["engine-modes"];
ok(JSON.stringify(em.strategy) === '{"fail-fast":false,"matrix":{"part":["sage-1","sage-2","sage-3","magma, matlab"]}}', "engine-modes: the matrix is sage-1; sage-2; sage-3; magma, matlab, none cancelling another");
const modeRuns = em.steps.filter((s) => /-tests\//.test(s.run ?? "")).map((s) => [s.if, s.run.trim().split("\n")]);
assert.deepEqual(modeRuns, [
  ["matrix.part == 'sage-1'", ["python3 sage-tests/run.py -v --shard 1/3"]],
  ["matrix.part == 'sage-2'", ["python3 sage-tests/run.py -v --shard 2/3", "python3 sage-tests/run_calculus.py"]],
  ["matrix.part == 'sage-3'", ["python3 sage-tests/run.py -v --shard 3/3"]],
  ["matrix.part == 'magma, matlab'", ["python3 magma-tests/run.py -v", "python3 matlab-tests/run.py -v"]],
], "engine-modes: the six runs, each in one part");
n++;
ok(em.steps.filter((s) => "if" in s).length === 4, "engine-modes: every other step runs in every part");

// ---- modes: the .sage files in three parts, the other groups in the fourth (test-ci-loops runs their loop)
const md = ci.jobs.modes;
ok(JSON.stringify(md.strategy) === '{"fail-fast":false,"matrix":{"part":["sage-1","sage-2","sage-3","magma, matlab, numeric, aux"]}}', "modes: the matrix is sage-1; sage-2; sage-3; magma, matlab, numeric, aux, none cancelling another");
// (the commands that run, whole: a comment is none, and an argument, such as a filter of the files, counts)
const commands = (run) => run.split("\n").map((l) => l.trim()).filter((l) => !l.startsWith("#") && /python3/.test(l)).map((l) => l.replace(/^group [\w-]+ (.*) \|\| rc=\$\?$/, "$1"));
const groupRuns = md.steps.filter((s) => /-tests\/|bench\//.test(s.run ?? "")).map((s) => [s.if, commands(s.run)]);
assert.deepEqual(groupRuns, [
  ["matrix.part == 'sage-1'", ["python3 sage-tests/run.py -v --shard 1/3"]],
  ["matrix.part == 'sage-2'", ["python3 sage-tests/run.py -v --shard 2/3"]],
  ["matrix.part == 'sage-3'", ["python3 sage-tests/run.py -v --shard 3/3"]],
  ["matrix.part == 'magma, matlab, numeric, aux'", [
    "python3 magma-tests/run.py -v", "python3 matlab-tests/run.py -v", 'python3 bench/mpmath/compare.py -j "$SAGEBRUSH_CPUS"', "python3 pypi-tests/run.py", "python3 sage-tests/run_calculus.py",
  ]],
], "modes: the eight runs, each in one part");
n++;
ok(md.steps.filter((s) => "if" in s).length === 4, "modes: every other step runs in every part");

// ---- each .sage file in exactly one part of each job: what its own commands take, asked of the runner itself
const sageFiles = readdirSync(join(root, "sage-tests")).filter((f) => /^test_.*\.sage$/.test(f)).sort();
const sageRuns = {
  modes: groupRuns.flatMap(([, c]) => c),
  "engine-modes": modeRuns.flatMap(([, c]) => c),
  "engine-native": sh.map((l) => l.trim()).filter((l) => l.startsWith("run ")).map((l) => l.slice(4)),
};
for (const [job, all] of Object.entries(sageRuns)) {
  const taken = all.filter((c) => c.includes("sage-tests/run.py")).flatMap((c) =>
    execFileSync("python3", [...c.split(" ").slice(1), "--list"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean));
  assert.deepEqual(taken.sort(), sageFiles, `${job}: every .sage file, once`);
  n++;
}

// ---- make test packs each part as a unit of its own: ci-local plans one run per part
const plan = JSON.parse(execFileSync("python3", [join(root, "scripts/ci-local.py"), "--list-json"], { cwd: root, encoding: "utf8" }));
const runs = Object.fromEntries(plan.jobs.map((j) => [j.name, j.runs]));
ok(runs["engine-native"] === 4 && runs["engine-cpython"] === 2 && runs["engine-modes"] === 4 && runs.modes === 4, `ci-local plans 4 runs of engine-native, 2 of engine-cpython, 4 of engine-modes and 4 of modes (${runs["engine-native"]}, ${runs["engine-cpython"]}, ${runs["engine-modes"]}, ${runs.modes})`);
console.log(`engine parts: ${n} checks ok`);
