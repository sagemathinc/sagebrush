import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// scripts/sync-python-package.sh finds Sage mode's files by name (#22716), so what it finds, and what it
// drops, are pinned here: over a copy of its sources, with a stand-in for the CLI that writes the documentation indexes
const ROOT = join(__dirname, "..", "..");
const SAGELIB = "engine/py/python/sagebrush/_sagelib";

test("sync-python-package.sh: a new, edited, deleted or renamed module, and a name with a space", () => {
  const dir = mkdtempSync(join(tmpdir(), "sync-py-"));
  try {
    mkdirSync(join(dir, "lib"));
    for (const f of readdirSync(join(ROOT, "lib"))) if (f.endsWith(".py")) cpSync(join(ROOT, "lib", f), join(dir, "lib", f));
    for (const p of ["lib/sagebrush", "packages/cremona-small/py", "web/workspace/schema.json", "scripts/sync-python-package.sh", "scripts/docs-index-lines.mjs"]) cpSync(join(ROOT, p), join(dir, p), { recursive: true });
    mkdirSync(join(dir, "build/cli"), { recursive: true });
    writeFileSync(join(dir, "build/cli/pyjs.cjs"), 'console.log("[]");\n');
    const run = (...args: string[]) => {
      const r = spawnSync("bash", [join(dir, "scripts/sync-python-package.sh"), ...args], { encoding: "utf8" });
      return { status: r.status, out: r.stdout + r.stderr };
    };
    const lib = (f: string) => join(dir, "lib", f);
    const copy = (f: string) => join(dir, SAGELIB, f);
    const clean = (what: string) => assert.deepEqual(run("--check"), { status: 0, out: "" }, what);
    const reports = (f: string, what: string) => {
      const r = run("--check");
      assert.equal(r.status, 1, what);
      assert.deepEqual(r.out.trim().split("\n").map((l) => l.slice(0, l.indexOf(" ("))), [`${what}: ${SAGELIB}/${f}`]);
    };

    assert.deepEqual(run(), { status: 0, out: "" });
    clean("after a sync");
    assert.ok(!existsSync(copy("_sage_lazy_fixture.py")), "a test's module stays out of the package");
    // the package's own file is no copy
    writeFileSync(copy("_sbraster.py"), "x = 1\n");
    clean("the package's own file");

    // found by its name alone
    writeFileSync(lib("_sage_new_module.py"), "x = 1\n");
    reports("_sage_new_module.py", "out of date");
    run();
    clean("a new module");
    writeFileSync(lib("_sage_new_module.py"), "x = 2\n");
    reports("_sage_new_module.py", "out of date");
    run();
    assert.equal(readFileSync(copy("_sage_new_module.py"), "utf8"), "x = 2\n");

    // deleted: its copy is reported, then removed
    rmSync(lib("_sage_new_module.py"));
    reports("_sage_new_module.py", "no source");
    assert.ok(existsSync(copy("_sage_new_module.py")), "--check changes no module");
    run();
    assert.ok(!existsSync(copy("_sage_new_module.py")));
    clean("a deleted module");

    // renamed: only the new name is left
    renameSync(lib("_sage_ec_plot.py"), lib("_sage_ec_chart.py"));
    run();
    assert.deepEqual([existsSync(copy("_sage_ec_plot.py")), existsSync(copy("_sage_ec_chart.py"))], [false, true]);
    clean("a renamed module");

    // a name with a space is one file
    writeFileSync(lib("sage_plot copy.py"), "x = 1\n");
    assert.equal(run().status, 0);
    assert.equal(readFileSync(copy("sage_plot copy.py"), "utf8"), "x = 1\n");
    clean("a name with a space");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
