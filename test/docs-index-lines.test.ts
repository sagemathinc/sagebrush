import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";

// The packaged documentation indexes are one entry per line (scripts/docs-index-lines.mjs;
// written by scripts/sync-python-package.sh). They are build outputs, not in git, so
// the indexes checked here are made by this build's CLI, as the script makes them,
// never read from the tree, where an older build may have left them.
const root = join(__dirname, "..", "..");
const lines = (text: string) => {
  const r = spawnSync(process.execPath, [join(root, "scripts", "docs-index-lines.mjs")], { input: text, encoding: "utf8", maxBuffer: 64 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test("the indexes the CLI makes are one entry per line once formatted, as the script writes them", () => {
  for (const mod of ["_pyjs_docsearch", "_python_docsearch"]) {
    const made = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "-m", mod, "--index"],
      { encoding: "utf8", env: { ...process.env, SAGEBRUSH_SOURCE_REF: "" }, maxBuffer: 64 << 20 });
    const text = lines(made);
    const entries = JSON.parse(text);
    assert.deepEqual(entries, JSON.parse(made), mod + ": the formatter changed an entry");
    assert.ok(entries.length > 100, mod + ": " + entries.length + " entries");
    assert.equal(text.split("\n").length, entries.length + 3, mod + ": not one entry per line");
    assert.equal(lines(text), text, mod + ": the formatter is not idempotent");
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
