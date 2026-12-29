import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// scripts/sync-python-package.sh finds Sage mode's files by name (#22716), so what it finds, and what it
// drops, are pinned here: over a copy of its sources, with a stand-in for the CLI that writes the documentation indexes
const ROOT = join(__dirname, "..", "..");
const SAGELIB = "engine/py/python/sagebrush/_sagelib";

test("sync-python-package.sh: a new, edited, deleted or renamed module, what a sync never deletes, and odd file names", () => {
  const dir = mkdtempSync(join(tmpdir(), "sync-py-"));
  try {
    mkdirSync(join(dir, "lib"));
    // (of Sage mode's files only the ones used below: each run copies or compares every file)
    const SAGE = ["sage.py", "sage_all.py", "_sage_ec_plot.py", "_sage_ff.py", "_sage_nf.py", "_sage_lazy_fixture.py"];
    for (const f of readdirSync(join(ROOT, "lib"))) if (f.endsWith(".py") && (SAGE.includes(f) || !/^_?sage/.test(f))) cpSync(join(ROOT, "lib", f), join(dir, "lib", f));
    for (const p of ["lib/sagebrush", "packages/cremona-small/py", "web/workspace/schema.json", "scripts/sync-python-package.sh", "scripts/docs-index-lines.mjs"]) cpSync(join(ROOT, p), join(dir, p), { recursive: true });
    mkdirSync(join(dir, "build/cli"), { recursive: true });
    writeFileSync(join(dir, "build/cli/pyjs.cjs"), 'console.log("[]");\n');
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
    const run = (...args: string[]) => {
      const r = spawnSync("bash", [join(dir, "scripts/sync-python-package.sh"), ...args], { env, encoding: "utf8" });
      return { status: r.status, out: r.stdout + r.stderr };
    };
    // (a repository of its own: a sync removes only what git has)
    const git = (...args: string[]) => {
      const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args], { cwd: dir, env, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
    };
    const commit = () => (git("add", "-A", "-f"), git("commit", "-q", "-m", "x"));
    const lib = (f: string) => join(dir, "lib", f);
    const copy = (f: string) => join(dir, SAGELIB, f);
    const clean = (what: string) => assert.deepEqual(run("--check"), { status: 0, out: "" }, what);
    const reports = (f: string | string[], what: string) => {
      const r = run("--check");
      assert.equal(r.status, 1, what);
      assert.deepEqual(r.out.trim().split("\n").map((l) => l.slice(0, l.indexOf(" ("))), [f].flat().map((x) => `${what}: ${SAGELIB}/${x}`));
    };

    assert.deepEqual(run(), { status: 0, out: "" });
    clean("after a sync");
    assert.ok(!existsSync(copy("_sage_lazy_fixture.py")), "a test's module stays out of the package");
    assert.ok(!existsSync(copy("sage.py")), "Python mode's `import sage` stays out: it would hide a real Sage");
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

    git("init", "-q");
    commit();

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

    // left alone, and still reported: a file git doesn't have, a copy edited here (its edit staged or not), a dangling link
    writeFileSync(copy("local_helper.py"), "mine = 1\n");
    rmSync(lib("_sage_nf.py"));
    writeFileSync(copy("_sage_nf.py"), "edited = 1\n");
    rmSync(lib("_sage_ff.py"));
    writeFileSync(copy("_sage_ff.py"), "staged = 1\n");
    git("add", `${SAGELIB}/_sage_ff.py`);
    symlinkSync("missing.py", copy("_sage_old_link.py"));
    const kept = ["_sage_ff.py", "_sage_nf.py", "_sage_old_link.py", "local_helper.py"];
    const synced = run();
    assert.equal(synced.status, 0);
    assert.deepEqual(synced.out.trim().split("\n").sort(), kept.map((f) => `left alone, no source and not as committed: ${SAGELIB}/${f}`));
    assert.equal(readFileSync(copy("local_helper.py"), "utf8"), "mine = 1\n");
    assert.equal(readFileSync(copy("_sage_nf.py"), "utf8"), "edited = 1\n");
    assert.equal(readFileSync(copy("_sage_ff.py"), "utf8"), "staged = 1\n");
    assert.ok(lstatSync(copy("_sage_old_link.py")).isSymbolicLink());
    reports(kept, "no source");
    for (const f of kept) rmSync(copy(f));

    // a name with a space is one file; one with a colon is refused, its copy kept
    writeFileSync(lib("sage_plot copy.py"), "x = 1\n");
    assert.equal(run().status, 0);
    assert.equal(readFileSync(copy("sage_plot copy.py"), "utf8"), "x = 1\n");
    clean("a name with a space");
    for (const f of [lib("sage_plot:copy.py"), copy("sage_plot:copy.py")]) writeFileSync(f, "x = 1\n");
    for (const args of [["--check"], []]) {
      const r = run(...args);
      assert.equal(r.status, 1);
      assert.match(r.out, /^a file name with a colon can't be synced: lib\/sage_plot:copy\.py:/);
    }
    assert.ok(existsSync(copy("sage_plot:copy.py")));
    rmSync(lib("sage_plot:copy.py"));

    // no sources: nothing is touched
    commit();
    const before = readdirSync(join(dir, SAGELIB));
    renameSync(join(dir, "lib"), join(dir, "lib-aside"));
    const none = run();
    assert.deepEqual([none.status, none.out], [1, "no lib/sage_all.py: the sources are missing, so nothing is synced\n"]);
    assert.deepEqual(readdirSync(join(dir, SAGELIB)), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
