import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The packaged documentation indexes are one entry per line, so that git merges
// pull requests that change different docstrings (scripts/docs-index-lines.mjs;
// written by scripts/sync-python-package.sh, whose --check compares bytes).
const root = join(__dirname, "..", "..");
const lines = (text: string) => {
  const r = spawnSync(process.execPath, [join(root, "scripts", "docs-index-lines.mjs")], { input: text, encoding: "utf8", maxBuffer: 64 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test("the packaged indexes are one entry per line, as the formatter writes them", () => {
  for (const f of ["docs-index.json", "docs-index-python.json"]) {
    const text = readFileSync(join(root, "engine", "py", "python", "sagebrush", "_sagelib", f), "utf8");
    const entries = JSON.parse(text);
    assert.equal(text.split("\n").length, entries.length + 3, f + ": not one entry per line");
    assert.equal(lines(text), text, f + ": not the formatter's output");
  }
});

test("the formatter: one entry per line, in the given order, non-ASCII escaped", () => {
  const entries = [{ name: "b", doc: "xé𝑥" }, { name: "a", doc: "" }];
  const out = lines(JSON.stringify(entries));
  assert.equal(out, '[\n{"name":"b","doc":"x\\u00e9\\ud835\\udc65"},\n{"name":"a","doc":""}\n]\n');
  assert.deepEqual(JSON.parse(out), entries);
  assert.equal(lines("[]"), "[]\n");
  assert.notEqual(spawnSync(process.execPath, [join(root, "scripts", "docs-index-lines.mjs")], { input: "{}" }).status, 0);
});
