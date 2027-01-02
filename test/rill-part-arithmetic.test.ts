import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The operators, xor(), any(), all(), isTRUE(), isFALSE(), abs() and sign() (lib/_rill/parts/arithmetic/, written from
// public documentation; rill-tests/basis/arithmetic/ has the basis of each step): the author's own tests on Rill's values
// and through the functions as Rill calls them, the tests of the join, and the memory each call reserves.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const DIR = join(ROOT, "test", "rill-parts", "arithmetic");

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

for (const where of ["engine", "python3"] as const) {
  test(`the author's tests (${where})`, { timeout: 300000 }, async () => {
    const out = await run(where, "test_vector_ops.py");
    const lines = out.trim().split("\n").map((line) => line.replace(/\s+/g, " "));
    assert.deepEqual(lines, ["cases 62 passed, 0 failed", "pages 13 passed, 0 failed", "choices 1111 passed, 0 failed", "round 2 4002 passed, 0 failed",
      "odd values 41985 passed, 0 failed"]);
  });
}

for (const where of ["engine", "python3"] as const) {
  test(`the shorter ways of the join and the general ones agree (${where})`, { timeout: 300000 }, async () => {
    assert.equal(await run(where, "test_joined.py"), "the join: 28438 of 28438 pass\n");
  });
}

test("every operator is a direct entry of base.py, nothing else is one, and each is computed by a part", { timeout: 120000 }, async () => {
  assert.equal(await run("engine", "test_operators.py"), "476 calls of 18 operators reach their part\n");
});

test("programs as a statistics course has them print what R 4.5.3 prints", { timeout: 120000 }, () => {
  const cases = JSON.parse(readFileSync(join(DIR, "programs.json"), "utf8")) as [string, string][];
  const src = `import json, _rill
with open(${JSON.stringify(join(DIR, "programs.json"))}) as f:
    cases = json.load(f)
print(json.dumps([(r["stdout"] + r["stderr"]).strip() for r in _rill.run_cases([(str(i), p) for i, (p, _) in enumerate(cases)])]))`;
  const r = spawnSync(process.execPath, [CLI, "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 100000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout) as string[];
  assert.deepEqual(got.map((out, i) => [cases[i][0], out]), cases);
});

test("§8.5: the measured peak of each call stays within its reservation, and one byte short is refused before it runs", { timeout: 300000 }, () => {
  const r = spawnSync("python3", ["-I", join(ROOT, "test", "rill-parts", "peaks_operators.py"), "arithmetic"], { cwd: ROOT, encoding: "utf8", timeout: 280000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout) as [string, string, number, number, string, number][];
  assert.equal(got.length, 468);
  for (const [name, how, peak, need, short, open] of got) {
    assert.equal(how, "ran", name);
    assert.ok(peak <= need, `${name}: held ${peak} bytes of ${need} reserved`);
    assert.equal(short, "no memory", name);
    assert.equal(open, 0, name);
  }
});
