import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/system_experiment.py: the arguments are checked as their pages describe them, and then every call is
// refused, as the format of an Experiment Manager project isn't documented.
const CLI = join(__dirname, "..", "src", "cli.js");

/** what each call prints: the message of its error, or "no error" */
function messages(calls: string[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), "experiment-"));
  try {
    writeFileSync(join(dir, "lab.prj"), "");
    writeFileSync(join(dir, "notes.txt"), "");
    const code = calls.map((c) => `try, ${c}; disp('no error'), catch e, disp(e.message), end\n`).join("");
    const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: code, cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const out = r.stdout.trimEnd().split("\n");
    assert.equal(out.length, calls.length, r.stdout);
    return out;
  } finally {
    rmSync(dir, { recursive: true });
  }
}

function each(calls: string[], want: RegExp): void {
  messages(calls).forEach((m, i) => assert.match(m, want, calls[i]));
}

test("experiments: a project that exists, as a folder or a PRJ file, is refused in words", () => {
  each([
    "x = experimentNames(pwd)", "experimentNames('lab.prj')", 'experimentNames(".")', "experimentResultNames(pwd, 'sweep')",
    'experimentResult(pwd, "sweep", "first")', "experimentTrial(pwd, 'sweep', 'first', 7)",
    "experimentTrial(pwd, 'sweep', 'first', int8(7))", "experimentTrial(pwd, 'sweep', 'first', single(7))",
    "runExperiment(pwd, 'sweep')", 'runExperiment(pwd, "sweep", UseParallel="on")', "runExperiment(pwd, 'sweep', 'UseParallel', 'auto')",
  ], /^\w+ is not supported in Sagebrush: the format .* is not documented\./);
});

test("experiments: a project that isn't there, or is another file", () => {
  each(["experimentNames('nowhere')", "runExperiment('nowhere', 'sweep')", "experimentTrial('nowhere', 'sweep', 'first', 1)"],
    /Unable to find file or directory 'nowhere'\.$/);
  each(["experimentNames('notes.txt')"], /must be a folder or a PRJ file/);
});

test("experiments: names are nonempty string scalars or character vectors", () => {
  each([
    "experimentNames(3)", "experimentNames('')", 'experimentNames("")', "experimentNames([])", "experimentNames({'lab.prj'})",
    'experimentNames(["a" "b"])', "experimentNames(['ab'; 'cd'])", "experimentNames(string(missing))",
    "experimentResultNames(pwd, 5)", "experimentResult(pwd, 'sweep', NaN)", "runExperiment(pwd, true)",
  ], /must be a nonempty string scalar or character vector\.$/);
});

test("experiments: a trial number is a positive integer", () => {
  each(["0", "-1", "2.5", "NaN", "Inf", "[]", "[1 2]", "'1'", '"1"', "1+2i", "{1}", "int8(0)"]
    .map((n) => `experimentTrial(pwd, 'sweep', 'first', ${n})`), /the trial number must be a positive integer\.$/);
});

test("experiments: UseParallel is off, auto or on, and the only option", () => {
  each(["runExperiment(pwd, 'sweep', UseParallel=\"maybe\")"], /UseParallel must be "off", "auto" or "on"\.$/);
  each(["runExperiment(pwd, 'sweep', UseParallel=true)"], /value of UseParallel must be/);
  each(["runExperiment(pwd, 'sweep', Cluster=\"a\")"], /'Cluster' is not an option/);
  each(["runExperiment(pwd, 'sweep', 'UseParallel')"], /needs a name and a value/);
});

test("experiments: the number of arguments", () => {
  each(["experimentNames()", "experimentResultNames(pwd)", "experimentResult(pwd, 'a')", "experimentTrial(pwd, 'a', 'b')", "runExperiment(pwd)"],
    /Not enough input arguments/);
  each(["experimentNames(pwd, 'a')", "experimentResultNames(pwd, 'a', 'b')", "experimentTrial(pwd, 'a', 'b', 1, 2)"], /inputs is not supported|Too many input/);
});
