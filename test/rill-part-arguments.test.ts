import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// How the functions of the parts linear, means, matrices and decomp take their arguments: by place, by part of a name,
// one too many; which are read and which never; one that the caller left out.  And what apply(), qr() of a fitted model,
// matrices without rows, means of dates and what other functions make of them, t() of a summary and a wide b of
// solve() give.  test/rill-parts/arguments.json has for each call what R 4.5.3 printed (the output; Rill's is the same)
// and Rill's own message, which in R has other words.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const FILE = join(ROOT, "test", "rill-parts", "arguments.json");
type Group = { about: string; setup: string; calls: [string, string, string][] };
const GROUPS: Group[] = JSON.parse(readFileSync(FILE, "utf8"));
const TOPICS = [...new Set(GROUPS.map((g) => g.about))];

const RUN = `import json, sys, _rill
with open(sys.argv[1]) as f:
    groups = [g for g in json.load(f) if g["about"] == sys.argv[2]]
cases = [[str(i), c + "\\n"] for i, c in enumerate(g["setup"] + "\\n" + call[0] for g in groups for call in g["calls"])]
print(json.dumps([[r["stdout"], r["stderr"]] for r in _rill.run_cases(cases)]))
`;

function outputs(about: string): Promise<[string, string][]> {
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, [CLI, "-c", RUN, FILE, about], { timeout: 200000 });
    let out = "", err = "";
    p.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
    p.stderr.setEncoding("utf8").on("data", (d: string) => (err += d));
    p.on("close", (status) => (status === 0 ? done(JSON.parse(out)) : fail(new Error(err))));
  });
}

test("the parts' functions take their arguments as R's do", { timeout: 240000, concurrency: 2 }, async (t) => {
  assert.equal(GROUPS.reduce((n, g) => n + g.calls.length, 0), 1013);
  await Promise.all(TOPICS.map((about) => t.test(about, { timeout: 220000 }, async () => {
    const got = await outputs(about);
    const calls = GROUPS.filter((g) => g.about === about).flatMap((g) => g.calls.map((c) => [g.setup, ...c]));
    assert.equal(got.length, calls.length);
    calls.forEach(([setup, call, stdout, stderr], i) => assert.deepEqual(got[i], [stdout, stderr], `${setup}\n${call}`));
  })));
});
