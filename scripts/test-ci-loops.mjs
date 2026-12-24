// ci: checks.3 order=98
// The merged CI jobs' loops (the CI capacity ruling, Nov 22 2026: web-browser's groups, conformance's runtimes,
// modes' groups, each in one step): their exact run blocks from ci.yml, under the shells Actions uses, with node,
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
function runBlock(name, from = "", source = yml) {
  const lines = source.split("\n");
  const at = lines.findIndex((line) => line === `      - name: ${name}`);
  if (at < 0) throw new Error(`no step named ${name}`);
  let i = at + 1;
  while (lines[i] !== "        run: |") {
    if (lines[i] !== "" && !/^ {8}\S/.test(lines[i]) && !/^ {10}/.test(lines[i])) throw new Error(`${name}: no run block`);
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
const modes = runBlock("mode groups sage, magma-matlab, numeric and aux");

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

// board-a's first-paint gate (#4638): the browser step's effective env (workflow, job, then step env, as Actions
// layers them; CI=true from the runner unless one sets it) must set the variable web/board/bench.mjs reads (its name
// taken from bench.mjs) so that bench's own budget code, run on a 752 ms first paint, fails the step on the nightly
// run, a dispatch and ci-local.py and passes where a loaded runner is shared; and board-a must run the bench
const stepName = "browser groups ${{ matrix.groups }}";
// (a YAML mapping's `KEY: value` entries at one indent, between `head` (a line index) and the next less-indented
// line: plain or quoted scalars, a trailing comment dropped; a block scalar (| >) is refused)
function mapping(lines, head, indent) {
  const env = {};
  const pad = " ".repeat(indent);
  for (let i = head + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(#.*)?$/.test(line)) continue;
    if (!line.startsWith(pad)) break;
    const m = new RegExp(`^${pad}([A-Za-z_][\\w-]*):\\s+(.*)$`).exec(line);
    if (!m) continue;
    let v = m[2];
    if (v.startsWith("'")) v = /^'((?:[^']|'')*)'/.exec(v)[1].replace(/''/g, "'");
    else if (v.startsWith('"')) v = JSON.parse(/^"(?:[^"\\]|\\.)*"/.exec(v)[0]);
    else if (/^[|>]/.test(v)) throw new Error(`${m[1]}: a block scalar this check doesn't read`);
    else v = v.replace(/\s+#.*$/, "");
    env[m[1]] = v;
  }
  return env;
}
function envChain(source) {
  const lines = source.split("\n");
  const at = lines.indexOf(`      - name: ${stepName}`);
  if (at < 0) throw new Error(`no step named ${stepName}`);
  let job = at;
  while (job > 0 && !/^ {2}[A-Za-z0-9_-]+:\s*$/.test(lines[job])) job--;
  const within = (from, to, re) => { for (let i = from; i < to; i++) if (re.test(lines[i])) return i; return -1; };
  let end = at + 1;
  while (end < lines.length && !(/^ {0,6}\S/.test(lines[end]))) end++;
  const steps = within(job, at, /^ {4}steps:\s*$/);
  const top = within(0, lines.length, /^env:\s*$/);
  const jobEnv = within(job, steps < 0 ? at : steps, /^ {4}env:\s*$/);
  const stepEnvAt = within(at, end, /^ {8}env:\s*$/);
  return [top < 0 ? {} : mapping(lines, top, 2), jobEnv < 0 ? {} : mapping(lines, jobEnv, 6), stepEnvAt < 0 ? {} : mapping(lines, stepEnvAt, 10)];
}
// (an evaluator of exactly github.event_name, '…' literals, ==, !=, !, && and || and parentheses: && and || yield
// an operand, and == compares strings case-insensitively, as GitHub's do)
function evalExpr(value, event) {
  const m = /^\s*\$\{\{\s*([\s\S]*?)\s*\}\}\s*$/.exec(value);
  if (!m) {
    if (value.includes("${{")) throw new Error(`an expression this evaluator doesn't model: ${value}`);
    return value;
  }
  const toks = [];
  const re = /\s*(?:'((?:[^']|'')*)'|(github\.event_name)\b|(==|!=|&&|\|\||!|\(|\)))/y;
  for (let r; re.lastIndex < m[1].length;) {
    if (!(r = re.exec(m[1]))) throw new Error(`an expression this evaluator doesn't model: ${value}`);
    toks.push(r[1] !== undefined ? { v: r[1].replace(/''/g, "'") } : r[2] ? { v: event } : { op: r[3] });
  }
  let i = 0;
  const peek = (op) => toks[i]?.op === op && ++i;
  const truthy = (v) => !(v === "" || v === false || v === null);
  const eq = (a, b) => (typeof a === "string" && typeof b === "string" ? a.toLowerCase() === b.toLowerCase() : Number(a) === Number(b));
  const primary = () => {
    if (peek("!")) return !truthy(primary());
    if (peek("(")) { const v = or(); if (!peek(")")) throw new Error(`unbalanced: ${value}`); return v; }
    const t = toks[i++];
    if (!t || t.op) throw new Error(`an expression this evaluator doesn't model: ${value}`);
    return t.v;
  };
  const cmp = () => { let v = primary(); for (;;) { if (peek("==")) v = eq(v, primary()); else if (peek("!=")) v = !eq(v, primary()); else return v; } };
  const and = () => { let v = cmp(); while (peek("&&")) { const w = cmp(); v = truthy(v) ? w : v; } return v; };
  const or = () => { let v = and(); while (peek("||")) { const w = and(); v = truthy(v) ? v : w; } return v; };
  const v = or();
  if (i !== toks.length) throw new Error(`an expression this evaluator doesn't model: ${value}`);
  return typeof v === "boolean" ? String(v) : v;
}
const bench = readFileSync(join(root, "web", "board", "bench.mjs"), "utf8");
// (the findings for a ci.yml text and a bench.mjs text; `count` adds to the checks)
function paintGate(ymlText, benchText, count) {
  const findings = [];
  // bench's budget code, from `const misses = [];` to its exit status, run on a measured first paint alone
  const budget = /^const misses = \[\];$[\s\S]*?^if \(failed .*process\.exitCode = 1;$/m.exec(benchText);
  const gateLine = /^out\.paintGated = .*$/m.exec(benchText);
  const gateVar = gateLine && /process\.env\.(\w+)/.exec(gateLine[0].replace(/process\.env\.CI\b/g, ""));
  count();
  if (!budget || !gateVar) return ["web/board/bench.mjs: no budget code (`const misses = [];` to `if (failed ...) process.exitCode = 1;`) with an `out.paintGated = ...process.env.NAME...` line to read the paint gate from"];
  const exitOn = (env) => {
    const proc = { env, exitCode: undefined };
    Function("process", "out", "failed", "console", budget[0])(proc, { firstPaint: 752 }, false, { log() {} });
    return proc.exitCode ?? 0;
  };
  const chain = envChain(ymlText);
  // (only the variables bench's budget code reads are evaluated: other env values may use contexts this check doesn't
  // model)
  const reads = new Set([...budget[0].matchAll(/process\.env\.(\w+)/g)].map((r) => r[1]));
  const effective = (event) => Object.fromEntries(Object.entries(Object.assign({ CI: "true" }, ...chain)).filter(([k]) => reads.has(k)).map(([k, v]) => [k, evalExpr(v, event)]));
  if (!(gateVar[1] in chain[2])) findings.push(`web-browser: the step's env has no ${gateVar[1]} (web/board/bench.mjs's paint gate), only ${Object.keys(chain[2]).join(" ")}`);
  else {
    for (const [event, want] of [["schedule", "1"], ["workflow_dispatch", "1"], ["local", "1"], ["pull_request", "0"], ["push", "0"], ["merge_group", "0"]]) {
      count();
      const env = effective(event);
      if (env[gateVar[1]] !== want) findings.push(`web-browser: ${gateVar[1]} is ${JSON.stringify(env[gateVar[1]])} on ${event}, not '${want}'`);
      const status = exitOn(env);
      if (status !== (want === "1" ? 1 : 0)) findings.push(`web-browser: on ${event} (${gateVar[1]}=${env[gateVar[1]]}, CI=${env.CI}) bench.mjs's budget code exits ${status} on a 752 ms first paint`);
    }
  }
  count();
  if (exitOn({ CI: "true" }) !== 0) findings.push(`web/board/bench.mjs: with CI=true and no ${gateVar[1]} a 752 ms first paint fails; this check expects unset to mean off`);
  count();
  const r = run(runBlock(stepName, 'failed=""', ymlText), { env: { WEB_GROUPS: "board-a" } });
  if (!r.ran.some(([g, cmd]) => g === "board-a" && cmd === "node web/board/bench.mjs")) findings.push(`web-browser board-a: doesn't run node web/board/bench.mjs (ran ${r.ran.map(([, c]) => c).join("; ")})`);
  return findings;
}
report(paintGate(yml, bench, () => checks++));
// its controls: [label, file, good, bad, caught]: an edit that breaks the gate must be caught, and a YAML spelling
// or case Actions reads the same must not be
{
  const G = "          BOARD_PAINT_GATE: ${{ (github.event_name == 'merge_group' || github.event_name == 'pull_request' || github.event_name == 'push') && '0' || '1' }}";
  const step = `      - name: ${stepName}\n`;
  const stepEnv = new RegExp(`(${step.replace(/[$()*+.?[\\\]^{|}]/g, "\\$&")})( {8}env:\n(?:(?: {10}.*)?\n)*?)( {8}run: \\|\n(?:(?: {10}.*)?\n)*?)(?= {0,8}\\S)`);
  const gateControls = [
    ["the gate's key renamed", "yml", G, G.replace("BOARD_PAINT_GATE", "BOARD_FIRST_PAINT_GATE"), true],
    ["the nightly run turned off, in upper case", "yml", "== 'push')", "== 'push' || github.event_name == 'SCHEDULE')", true],
    ["CI set false on the step", "yml", G, `${G}\n          CI: 'false'`, true],
    ["BOARD_BUDGET=0 on the step", "yml", G, `${G}\n          BOARD_BUDGET: '0'`, true],
    ["board-a without the bench", "yml", "              node web/board/bench.mjs\n", "", true],
    ["bench's gated overrun a note", "bench", "(out.paintGated ? misses : (out.paintNotes ??= []))", "(out.paintGated ? (out.paintNotes ??= []) : misses)", true],
    ["an event name in upper case", "yml", "== 'push')", "== 'PUSH')", false],
    ["a comment after the gate", "yml", G, `${G} # Shared runners report slow paint`, false],
    ["the gate double-quoted", "yml", G, G.replace("GATE: ", 'GATE: "') + '"', false],
    ["a blank line after the step's name", "yml", step, `${step}\n`, false],
    ["the step's env below its run", "yml", stepEnv, "$1$3$2", false],
  ];
  for (const [label, file, good, bad, caught] of gateControls) {
    checks++;
    const text = file === "yml" ? yml : bench;
    if (typeof good === "string" ? !text.includes(good) : !good.test(text)) {
      fail(`paint-gate control ${label}: ${file === "yml" ? "ci.yml" : "bench.mjs"} no longer has ${good}`);
      continue;
    }
    const mutant = text.replace(good, bad);
    let found;
    try {
      found = paintGate(file === "yml" ? mutant : yml, file === "yml" ? bench : mutant, () => {});
    } catch (e) {
      found = [String(e.message)];
    }
    if (caught && found.length === 0) fail(`paint-gate control ${label}: not caught`);
    if (!caught && found.length) fail(`paint-gate control ${label}: wrongly caught: ${found.join("; ")}`);
  }
}
report(check("conformance", conformance, { stopsAtFailure: false, expectGroups: ["node", "deno", "bun"] }));
report(check("modes", modes, { stopsAtFailure: false, expectGroups: ["sage", "magma-matlab", "numeric", "aux"] }));

// the controls: each bad loop must be caught
const controls = [
  ["modes, the helper resetting the caller's rc (#1641 H1)", modes, 'group() { local status=0; echo "::group::$1"; shift; "$@" || status=$?; echo "::endgroup::"; return $status; }', 'group() { echo "::group::$1"; rc=0; shift; "$@" || rc=$?; echo "::endgroup::"; return $rc; }', {}, false, ["sage", "magma-matlab", "numeric", "aux"]],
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
