import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// round(), signif(), `%%`, `%/%`, and `/` and `^` of complex numbers, data frames, time differences and time series
// (lib/_rill/parts/rounding/, written from public documentation; rill-tests/basis/rounding/ has the basis of each step):
// the author's own tests on Rill's values, the tests of the join, and the memory each call reserves.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const DIR = join(ROOT, "test", "rill-parts", "rounding");

/** A Python program's output, in the engine or on the host's python3, whose own library comes before lib/. */
function run(where: "engine" | "python3", file: string, ...args: string[]): Promise<string> {
  const host = "import os, runpy, sys\nsys.path.append('lib')\nsys.path.insert(0, os.path.dirname(sys.argv[1]))\nsys.argv = sys.argv[1:]\nrunpy.run_path(sys.argv[0], run_name='__main__')";
  const [command, before] = where === "engine" ? [process.execPath, [CLI]] : ["python3", ["-I", "-c", host]];
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...before, join(DIR, file), ...args], { cwd: ROOT, timeout: 280000 });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`${file} ${args.join(" ")}: exit ${code}\n${out}${err}`))));
  });
}

// (five groups that don't depend on each other, side by side; the engine runs a part of the long loops, python3 every round)
for (const [where, all, counts] of [["engine", [], [4023, 2552, 11648, 44356, 24822]], ["python3", ["--all"], [80225, 2552, 236872, 558828, 311708]]] as const) {
  test(`the author's tests (${where})`, { timeout: 300000 }, async () => {
    const outs = await Promise.all(["numbers2", "calls", "more", "points", "odd"].map((group) => run(where, "test_own.py", ...all, group)));
    assert.deepEqual(outs.map((out) => out.trim().split("\n").pop()), counts.map((n) => `all: ${n} of ${n} pass`));
  });
}

for (const where of ["engine", "python3"] as const) {
  test(`the shorter ways of the join and the general ones agree (${where})`, { timeout: 300000 }, async () => {
    assert.equal(await run(where, "test_joined.py"), "the join: 63338 of 63338 pass\n");
  });
}

/** What Rill prints for each program, standard output and errors together. */
function printed(file: string): string[] {
  const src = `import json, _rill
with open(${JSON.stringify(join(DIR, file))}) as f:
    cases = json.load(f)
print(json.dumps([(r["stdout"] + r["stderr"]).strip() for r in _rill.run_cases([(str(i), c[0]) for i, c in enumerate(cases)])]))`;
  const r = spawnSync(process.execPath, [CLI, "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 100000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as string[];
}
const listed = (file: string) => JSON.parse(readFileSync(join(DIR, file), "utf8")) as [string, string, string?][];

test("programs as a statistics course has them print what R 4.5.3 prints", { timeout: 120000 }, () => {
  const cases = listed("programs.json");
  assert.deepEqual(printed("programs.json").map((out, i) => [cases[i][0], out]), cases);
});

test("where the rule is our own it holds: signif() by the help page, methods of the program's own, signs of zeros", { timeout: 120000 }, () => {
  // (a third entry is what R 4.5.3 prints: rill-tests/basis/rounding/DIFFERENCES.md)
  const cases = listed("ours.json");
  assert.deepEqual(printed("ours.json").map((out, i) => [cases[i][0], out]), cases.map((c) => c.slice(0, 2)));
  assert.ok(cases.every((c) => c.length === 2 || c[1] !== c[2]));
});

test("§8.5: the measured peak of each call stays within its reservation, and one byte short is refused before it runs", { timeout: 300000 }, () => {
  const r = spawnSync("python3", ["-I", join(ROOT, "test", "rill-parts", "peaks_operators.py"), "rounding"], { cwd: ROOT, encoding: "utf8", timeout: 280000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout) as [string, string, number, number, string, number][];
  assert.equal(got.length, 137);
  for (const [name, how, peak, need, short, open] of got) {
    assert.equal(how, "ran", name);
    assert.ok(peak <= need, `${name}: held ${peak} bytes of ${need} reserved`);
    assert.equal(short, "no memory", name);
    assert.equal(open, 0, name);
  }
});
