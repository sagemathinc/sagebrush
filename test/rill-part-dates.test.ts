import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Dates and time differences: as.Date(), format(), difftime(), seq(), cut(), the operators and the summaries
// (lib/_rill/parts/dates/, written from public documentation; rill-tests/basis/dates/ has the basis of each step):
// the author's own tests on Rill's values, the tests of the join, and the memory each call reserves.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const DIR = join(ROOT, "test", "rill-parts", "dates");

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

// (groups that don't depend on each other, two at a time; every argument of every function with every odd value takes
// python3 a minute, so the engine runs a tenth of the functions of it; "size", a million dates through nine functions, is
// python3's)
const GROUPS: [string[], number][] = [[["calendar", "pages", "cutting", "choices"], 114], [["point1", "point2", "point3", "point4"], 195], [["point5", "point6", "point7", "point8", "round18"], 173], [["round19"], 324]];
const SIZE: [string[], number] = [["size"], 9];
for (const [where, own, odd] of [["engine", GROUPS, []], ["engine", [], ["extreme_values:1/10", "odd_values:3/20"]], ["python3", [...GROUPS, SIZE], ["extreme_values", "odd_values:1/4", "odd_values:2/4", "odd_values:3/4", "odd_values:4/4"]]] as const) {
  test(`the author's tests (${where}${own.length ? "" : ", unusual values"})`, { timeout: 300000 }, async () => {
    const jobs: [string[], number][] = [...own, ...odd.map((group): [string[], number] => [[group], 1])];
    const next = jobs.values();
    await Promise.all([0, 1].map(async () => {
      for (const [groups, n] of next) {
        const out = await run(where, "test_own.py", ...groups);
        assert.equal(out.trim().split("\n").pop(), `passed ${n} failed 0`, out);
      }
    }));
  });
}

for (const where of ["engine", "python3"] as const) {
  test(`the join: the order of evaluation, today's date, the first argument of seq(), labels (${where})`, { timeout: 300000 }, async () => {
    assert.equal(await run(where, "test_joined.py"), "the join: 320 of 320 pass\n");
  });
}

for (const [file, what] of [["programs.json", "programs as a statistics course has them"], ["taken.json", "a mean, a sum or another date or time difference handed on to sapply(), c(), matrix(), factor() and others, or missing in a data frame"]]) {
  test(`${what}: what R 4.5.3 prints`, { timeout: 120000 }, () => {
    const src = `import json, _rill
with open(${JSON.stringify(join(DIR, file))}) as f:
    cases = json.load(f)
print(json.dumps(["\\n".join(line.rstrip() for line in (r["stdout"] + r["stderr"]).strip().split("\\n")) for r in _rill.run_cases([(str(i), p) for i, (p, _) in enumerate(cases)])]))`;
    const cases = JSON.parse(readFileSync(join(DIR, file), "utf8")) as [string, string][];
    const r = spawnSync(process.execPath, [CLI, "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 100000, maxBuffer: 16 << 20 });
    assert.equal(r.status, 0, r.stderr);
    const got = JSON.parse(r.stdout) as string[];
    assert.deepEqual(got.map((out, i) => [cases[i][0], out]), cases);
  });
}

test("beside the operators' own programs: complex numbers with a date are refused, and some errors are in Rill's words", { timeout: 60000 }, () => {
  // [program, what R 4.5.3 prints, what Rill prints]
  const cases = JSON.parse(readFileSync(join(DIR, "beside_operators.json"), "utf8")) as [string, string, string][];
  const src = `import json, _rill
with open(${JSON.stringify(join(DIR, "beside_operators.json"))}) as f:
    cases = json.load(f)
print(json.dumps([(r["stdout"] + r["stderr"]).strip() for r in _rill.run_cases([(str(i), c[0]) for i, c in enumerate(cases)])]))`;
  const r = spawnSync(process.execPath, [CLI, "-c", src], { cwd: ROOT, encoding: "utf8", timeout: 50000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual((JSON.parse(r.stdout) as string[]).map((out, i) => [cases[i][0], out]), cases.map(([program, , ours]) => [program, ours]));
});

test("§8.5: the measured peak of each call stays within its reservation, and one byte short is refused before it runs", { timeout: 300000 }, async () => {
  const shares = await Promise.all(["1/2", "2/2"].map((share) => run("python3", "peaks.py", share)));
  const got = shares.flatMap((out) => JSON.parse(out) as [string, string, number, number, string, number][]);
  assert.equal(got.length, 533);
  for (const [name, how, peak, need, short, open] of got) {
    assert.equal(how, "ran", name);
    assert.ok(peak <= need, `${name}: held ${peak} bytes of ${need} reserved`);
    assert.equal(short, "no memory", name);
    assert.equal(open, 0, name);
  }
});
