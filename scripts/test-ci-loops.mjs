// ci: checks.3 order=98
// The merged CI jobs' loops (the CI capacity ruling, Nov 22 2026: web-browser's groups, conformance's runtimes,
// modes' groups but sage, each in one step; and modes' Sage step, one command): their exact run blocks from ci.yml, under the shells Actions uses, with node,
// bun and python3 replaced by stubs that log each command and fail the one named.  With nothing failing every
// group runs every command and the step passes; with any one command failing the step fails, names its group
// (and only it), and every other group still runs all of its commands.  Two known-bad loops are controls: a
// helper that resets the caller's status, and a tested subshell (`( set -e ... ) || rc=$?`), each must be caught.
// The board benchmark the web-browser step runs (board-a) reads its gates from the environment: every variable it
// reads is set by name in that step's env, or is named below as left unset on purpose, so a renamed key (#4686) fails
// here; a renamed BOARD_PAINT_GATE is the control.  Its budget code is run on a synthetic slow first paint, gated and not.
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const yml = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
// (read, not imported: importing ci-paths.mjs runs it, and in CI it writes the step's outputs)
const buckets = /^export const WEB_BUCKETS = (\[[\s\S]*?\n\]);/m.exec(readFileSync(join(root, "scripts", "ci-paths.mjs"), "utf8"))[1];
const WEB_BUCKETS = JSON.parse(buckets.replace(/,(\s*\])/g, "$1"));

// a step's run block, dedented, from its `- name:` line
function runBlock(name, from = "") {
  const lines = yml.split("\n");
  const at = lines.findIndex((line) => line === `      - name: ${name}`);
  if (at < 0) throw new Error(`no step named ${name}`);
  let i = at + 1;
  while (lines[i] !== "        run: |") {
    const one = /^ {8}run: ([^|>\s].*)$/.exec(lines[i]);
    if (one && !from && !one[1].includes("${{")) return one[1] + "\n"; // (a block of one line)
    if (!/^ {8}\S/.test(lines[i]) && !/^ {10}/.test(lines[i])) throw new Error(`${name}: no run block`);
    i++;
  }
  const body = [];
  for (i++; i < lines.length && (lines[i] === "" || lines[i].startsWith("          ")); i++) body.push(lines[i].slice(10));
  let text = body.join("\n").trimEnd() + "\n";
  if (from) {
    const start = text.indexOf(from);
    if (start < 0) throw new Error(`${name}: no ${JSON.stringify(from)}`);
    text = text.slice(start);
  }
  if (text.includes("${{")) throw new Error(`${name}: an expression left in the extracted loop`);
  return text;
}

const stubs = `__run() { local cmd="$*"; printf '%s\\t%s\\n' "\${GROUP:-\${runtime:-}}" "$cmd" >> "$LOG"; [ "$cmd" != "$FAIL" ] || return 17; }
python3() { __run python3 "$@"; }
node() { __run node "$@"; }
bun() { __run bun "$@"; }
`;

const work = mkdtempSync(join(tmpdir(), "ci-loops-"));
mkdirSync(join(work, "packages", "sagebrush-board"), { recursive: true });
const shells = [["--noprofile", "--norc", "-eo", "pipefail"], ["-e"]]; // `shell: bash`, and the default
let failures = 0;
let checks = 0;
const fail = (message) => {
  failures++;
  console.error(`FAIL ${message}`);
};

function run(script, { failing = "", env = {}, shell = shells[0] } = {}) {
  const file = join(work, "step.sh");
  const log = join(work, "log");
  writeFileSync(file, stubs + script);
  writeFileSync(log, "");
  const r = spawnSync("bash", [...shell, file], {
    cwd: work,
    encoding: "utf8",
    env: { PATH: process.env.PATH, LOG: log, FAIL: failing, SAGEBRUSH_CPUS: "2", ...env },
  });
  const ran = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => line.split("\t"));
  const error = /::error::failed (?:groups|on):(.*)/.exec(r.stdout);
  return { status: r.status, ran, failed: error ? error[1].trim().split(/\s+/) : [], stdout: r.stdout + r.stderr };
}

const key = ([group, cmd]) => `${group}\t${cmd}`;

// one step: every command passing, then each command failing in turn
function check(label, script, { env = {}, stopsAtFailure, expectGroups }) {
  const findings = [];
  for (const shell of shells) {
    const pass = run(script, { env, shell });
    if (pass.status !== 0) findings.push(`${label}: passes nothing failing (exit ${pass.status}): ${pass.stdout.slice(-400)}`);
    const groups = [...new Set(pass.ran.map(([g]) => g))];
    if (JSON.stringify(groups) !== JSON.stringify(expectGroups)) findings.push(`${label}: ran groups ${groups.join(" ")}, not ${expectGroups.join(" ")}`);
    for (const [index, [group, cmd]] of pass.ran.entries()) {
      checks++;
      const r = run(script, { failing: cmd, env, shell });
      const what = `${label} [bash ${shell.join(" ")}] with "${cmd}" failing`;
      if (r.status === 0) findings.push(`${what}: the step passed`);
      if (JSON.stringify(r.failed) !== JSON.stringify([group])) findings.push(`${what}: names ${r.failed.join(" ") || "nothing"}, not ${group}`);
      // every other group runs all of its commands; this one runs all (a list of independent commands) or stops there
      const expected = pass.ran.filter(([g], i) => g !== group || !stopsAtFailure || i <= index).map(key);
      if (JSON.stringify(r.ran.map(key)) !== JSON.stringify(expected)) findings.push(`${what}: ran\n  ${r.ran.map(key).join("\n  ")}\nnot\n  ${expected.join("\n  ")}`);
    }
  }
  return findings;
}

const allWeb = WEB_BUCKETS.flatMap(([, groups]) => groups);
const browser = runBlock("browser groups ${{ matrix.groups }}", 'failed=""');
const conformance = runBlock("conformance, then the catalog examples and coverage, on node, deno and bun");
const modes = runBlock("mode groups magma-matlab, numeric and aux");
const modeSage = [1, 2, 3].map((k) => runBlock(`mode group sage, part ${k}`));

const report = (findings) => findings.forEach(fail);
report(check("web-browser", browser, { env: { WEB_GROUPS: allWeb.join(" ") }, stopsAtFailure: true, expectGroups: allWeb }));
for (const [name, groups] of WEB_BUCKETS) {
  checks++;
  // (the job's matrix.groups, through the environment as Actions passes it)
  const r = run(browser, { env: { WEB_GROUPS: groups.join(" ") } });
  const ran = [...new Set(r.ran.map(([g]) => g))];
  if (r.status !== 0 || JSON.stringify(ran) !== JSON.stringify(groups)) fail(`web-browser ${name}: ran ${ran.join(" ")} (exit ${r.status}), not ${groups.join(" ")}`);
}
for (const [label, env] of [["an unknown group", { WEB_GROUPS: "notebook no-such-group" }], ["no groups", { WEB_GROUPS: "" }]]) {
  checks++;
  if (run(browser, { env }).status === 0) fail(`web-browser with ${label}: the step passed`);
}
report(check("conformance", conformance, { stopsAtFailure: false, expectGroups: ["node", "deno", "bun"] }));
report(check("modes", modes, { stopsAtFailure: false, expectGroups: ["magma-matlab", "numeric", "aux"] }));
// modes' Sage part is one command: the step runs it and nothing else, and fails with it under both shells
function checkOne(label, script, cmd) {
  const findings = [];
  for (const shell of shells) {
    checks++;
    const pass = run(script, { shell });
    if (pass.status !== 0 || JSON.stringify(pass.ran.map(([, c]) => c)) !== JSON.stringify([cmd])) findings.push(`${label} [bash ${shell.join(" ")}]: ran ${pass.ran.map(([, c]) => c).join("; ") || "nothing"} (exit ${pass.status}), not ${cmd}`);
    if (run(script, { failing: cmd, shell }).status === 0) findings.push(`${label} [bash ${shell.join(" ")}] with "${cmd}" failing: the step passed`);
  }
  return findings;
}
modeSage.forEach((s, i) => report(checkOne(`modes, sage-${i + 1}`, s, `python3 sage-tests/run.py -v --shard ${i + 1}/3`)));
for (const [what, bad] of [["its status lost in a pipe", " | tee sage.log"], ["its status dropped", " || true"], ["a filter of the files", " modsym"]]) {
  checks++;
  if (checkOne("control", modeSage[0].trimEnd() + bad + "\n", "python3 sage-tests/run.py -v --shard 1/3").length === 0) fail(`control modes, sage, ${what}: not caught`);
}

// the controls: each bad loop must be caught
const controls = [
  ["modes, the helper resetting the caller's rc (#1641 H1)", modes, 'group() { local status=0; echo "::group::$1"; shift; "$@" || status=$?; echo "::endgroup::"; return $status; }', 'group() { echo "::group::$1"; rc=0; shift; "$@" || rc=$?; echo "::endgroup::"; return $rc; }', {}, false, ["magma-matlab", "numeric", "aux"]],
  ["web-browser, a tested subshell", browser, "set +e\n(\nset -e\n", "rc=0\n(\nset -e\n", { WEB_GROUPS: allWeb.join(" ") }, true, allWeb],
];
for (const [label, script, good, bad, env, stopsAtFailure, expectGroups] of controls) {
  checks++;
  if (!script.includes(good)) {
    fail(`control ${label}: the step no longer has ${JSON.stringify(good)}`);
    continue;
  }
  let mutant = script.replace(good, bad);
  if (label.startsWith("web-browser")) mutant = mutant.replace("\n)\nrc=$?\n", "\n) || rc=$?\n");
  if (check(`control: ${label}`, mutant, { env, stopsAtFailure, expectGroups }).length === 0) fail(`control ${label}: not caught`);
}

// a step's env keys, from its `- name:` line (a renamed key in ci.yml would leave a gate unset, silently: #4686)
function stepEnv(text, name) {
  const lines = text.split("\n");
  const at = lines.findIndex((line) => line === `      - name: ${name}`);
  if (at < 0) throw new Error(`no step named ${name}`);
  const keys = [];
  let i = at + 1;
  while (i < lines.length && lines[i] !== "        env:") {
    if (!/^ {8}\S/.test(lines[i]) && !/^ {10}/.test(lines[i])) return keys;
    i++;
  }
  for (i++; i < lines.length && (lines[i] === "" || lines[i].startsWith("          ")); i++) {
    const m = /^ {10}([A-Za-z_][A-Za-z0-9_]*):/.exec(lines[i]);
    if (m) keys.push(m[1]);
  }
  return keys;
}
// what web/board/bench.mjs reads and the step leaves unset, on purpose
const benchUnset = {
  CI: "Actions sets it on every runner",
  BOARD_RUNS: "its default, 5 loads",
  SB_URL: "its default, the step's server on 8765",
  CDP_PORT: "its default, a free port",
  BOARD_BUDGET: "unset, so a missed budget fails the step",
};
// JavaScript source without its comments (a read left in a comment is not a read); strings and templates kept whole
function stripComments(src) {
  let out = "";
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? src.length : end + 2;
      out += " ";
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}
const benchFull = readFileSync(join(root, "web", "board", "bench.mjs"), "utf8");
const benchSource = stripComments(benchFull);
// (its budget code is web/board/bench-budget.mjs's budgetMisses(out, env), handed process.env whole: that one hand-off
// is the only read not by name in bench.mjs, and the helper's own reads, env.X or env["X"], count as bench.mjs's)
const budgetPath = join(root, "web", "board", "bench-budget.mjs");
const budgetSource = stripComments(readFileSync(budgetPath, "utf8"));
const handOff = /budgetMisses\(\s*out\s*,\s*process\.env\s*\)/g;
// a read by a literal name: process.env.X, or process.env["X"] ('X', `X` without a substitution); env.X in the helper
const literalRead = /process\.env(?:\.([A-Za-z_$][\w$]*)|\[\s*(["'`])([A-Za-z_]\w*)\2\s*\])/g;
const helperRead = /\benv(?:\.([A-Za-z_$][\w$]*)|\[\s*(["'`])([A-Za-z_]\w*)\2\s*\])/g;
const benchLiteral = [...benchSource.matchAll(literalRead)];
const handOffs = [...benchSource.matchAll(handOff)].length;
const helperLiteral = [...budgetSource.matchAll(helperRead)];
const benchReads = [...new Set([...benchLiteral, ...helperLiteral].map((m) => m[1] ?? m[3]))];
const browserStep = "browser groups ${{ matrix.groups }}";
function benchEnvFindings(text) {
  const keys = new Set(stepEnv(text, browserStep));
  return benchReads.filter((name) => !keys.has(name) && !Object.hasOwn(benchUnset, name)).map((name) => `web-browser: web/board/bench.mjs reads ${name}, which the step's env doesn't set (and it isn't left unset on purpose)`);
}
checks++;
// (the board-a group run as the loop runs it, its commands stubbed: a commented-out or skipped benchmark doesn't count)
if (!run(browser, { env: { WEB_GROUPS: "board-a" } }).ran.some(([, cmd]) => /^node web\/board\/bench\.mjs(?: |$)/.test(cmd))) fail("web-browser: board-a no longer runs node web/board/bench.mjs (update this check)");
if (!benchReads.includes("BOARD_PAINT_GATE")) fail("web/board/bench.mjs no longer reads BOARD_PAINT_GATE (update this check and its control)");
if (handOffs !== 1) fail("web/board/bench.mjs no longer hands process.env to bench-budget.mjs's budgetMisses(out, process.env) once (update this check)");
if (benchLiteral.length + handOffs !== [...benchSource.matchAll(/\bprocess\.env\b/g)].length) fail("web/board/bench.mjs reads the environment other than by a literal name (a computed key, a destructuring, an alias): this check can't see it");
if (helperLiteral.length !== [...budgetSource.matchAll(/\benv\b/g)].length - 1) fail("web/board/bench-budget.mjs reads env other than by a literal name (a computed key, a destructuring, an alias): this check can't see it");
// the gate itself, not only its name: bench.mjs's budget code, from its misses on, over a synthetic 450 ms first paint
// under CI fails with BOARD_PAINT_GATE=1 and only reports it with BOARD_PAINT_GATE=0
checks++;
// (bench.mjs's own lines from its call of budgetMisses on: the misses and the exit code it sets from them)
const budgetAt = benchFull.indexOf("const misses = budgetMisses(out, process.env);");
if (budgetAt < 0) fail("web/board/bench.mjs: no `const misses = budgetMisses(out, process.env);` to start its budget code at (update this check)");
else {
  const budget = join(work, "budget.mjs");
  writeFileSync(budget, `import { budgetMisses } from ${JSON.stringify(pathToFileURL(budgetPath).href)};\nconst out = { firstPaint: 450 };\nlet failed = false;\n${benchFull.slice(budgetAt)}`);
  for (const [gate, status] of [["1", 1], ["0", 0]]) {
    const r = spawnSync(process.execPath, [budget], { encoding: "utf8", env: { PATH: process.env.PATH, CI: "true", BOARD_PAINT_GATE: gate } });
    if (r.status !== status) fail(`web/board/bench.mjs, a 450 ms first paint under CI with BOARD_PAINT_GATE=${gate}: exit ${r.status}, not ${status}: ${(r.stdout + r.stderr).slice(-400)}`);
  }
}
report(benchEnvFindings(yml));
for (const name of Object.keys(benchUnset)) if (!benchReads.includes(name)) fail(`benchUnset names ${name}, which web/board/bench.mjs no longer reads`);
// the control: the gate's key renamed in ci.yml must be caught
checks++;
const renamed = yml.replace(/^ {10}BOARD_PAINT_GATE:/m, "          BOARD_FIRST_PAINT_GATE:");
if (renamed === yml) fail("control web-browser, a renamed BOARD_PAINT_GATE: the step's env no longer sets it");
else if (!benchEnvFindings(renamed).some((f) => f.includes("reads BOARD_PAINT_GATE,"))) fail("control web-browser, a renamed BOARD_PAINT_GATE: not caught");

rmSync(work, { recursive: true, force: true });
if (failures) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log(`ci loops: ${checks} checks, every early failure fails its step and names its group; both bad-loop controls caught; bench.mjs's environment set by name, its renamed-key control caught`);
