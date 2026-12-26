// What scripts/packs.mjs writes of the packs into the shared files is up to date, and what a pack's own files must have;
// the packs whose tests a change leaves out; and each program of test/packs/ prints the output pinned beside it.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../.."), cli = join(__dirname, "../src/cli.js"), PROGRAMS = join(root, "test/packs");
const tool = (): Promise<any> => import(join(root, "scripts/packs.mjs"));

test("node scripts/packs.mjs sync --check", async () => {
  const { problems, shared } = await tool();
  assert.deepEqual(problems(), []);
  for (const [file, text] of Object.entries(shared())) assert.ok(readFileSync(join(root, file), "utf8") === text, `${file} is out of date: node scripts/packs.mjs sync`);
});

test("a change leaves out the tests of the packs it doesn't touch", async () => {
  const { packs, untouched } = await tool(), all = packs().length, left = (...files: string[]) => untouched(files).filter((a: string) => a !== "--exclude");
  assert.equal(left("README.md").length, all);
  assert.ok(!left("engine/algo-kmeans/src/fit.rs").includes("kmeans") && !left("engine/algo-kmeans/src/fit.rs").includes("kmeans-check"));
  assert.ok(!left("engine/algo-kmeans-check/src/lib.rs").includes("kmeans"));
  assert.equal(left("engine/algo-kmeans/src/fit.rs").length, all - 2);
  assert.deepEqual(left("engine/algo-host/src/lib.rs"), []);
});

test("difflib asks its kernel where that saves time: sooner once NumPy is loaded", () => {
  const got = execFileSync(process.execPath, [cli, "-c", `
import sys
from difflib import SequenceMatcher
def asked(n):
    s = SequenceMatcher(None, "abcdefghij" * n, "bcdefghija" * n, autojunk=False)
    s.get_matching_blocks()
    return "_packs.text_difflib" in sys.modules
print(asked(100), "numpy" in sys.modules, asked(500), "numpy" in sys.modules)
del sys.modules["_packs.text_difflib"]
print(asked(100), asked(150))
`], { encoding: "utf8" });
  assert.equal(got, "False False True True\nFalse True\n");
});

for (const file of existsSync(PROGRAMS) ? readdirSync(PROGRAMS).filter((f) => f.endsWith(".py")).sort() : [])
  test(`test/packs/${file} prints its pinned output`, () => {
    const got = execFileSync(process.execPath, [cli, join(PROGRAMS, file)], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.equal(got, readFileSync(join(PROGRAMS, file.replace(/\.py$/, ".expected")), "utf8"));
  });
