import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A class's __dict__ as a view of the class (src/runtime/types.ts ClassMap), defaultdict's |, SystemExit.code as a
// field, str subclasses as source, "\\N{...}" in a format spec, and `-m package`. test/class_dict_view_cases.py; the
// .out is CPython 3.14.10's.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/class_dict_view_cases.py");
const OUT = join(ROOT, "test/class_dict_view_cases.out");

test("class dict views, defaultdict, SystemExit.code and str subclasses as source are CPython 3.14.10's", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

test("class_dict_view_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (CPython 3.14.10's exit statuses)
test("the exit status is what the exception's code reads", () => {
  const cls = "class N:\n    def __get__(self, o, t): return 44\n";
  const status = (src: string) => spawnSync(process.execPath, [CLI, "-c", cls + src]).status;
  assert.equal(status("class E(SystemExit): code = 0\nraise E(7)"), 0);
  assert.equal(status("class E(SystemExit): code = N()\nraise E(7)"), 44);
  assert.equal(status("class E(SystemExit): code = 0\ne = E(7); e.code = 5\nraise e"), 5);
  assert.equal(status("raise SystemExit(7)"), 7);
  assert.equal(status("e = SystemExit(7); e.code = 9; raise e"), 9);
  assert.equal(status("e = SystemExit(7); del e.code; raise e"), 0);
  assert.equal(status("import sys; sys.exit(6)"), 6);
  assert.equal(status("import sys; sys.exit()"), 0);
});

test("-m package runs the package's __init__ first, then its __main__", () => {
  const d = mkdtempSync(join(tmpdir(), "dash-m-"));
  try {
    mkdirSync(join(d, "pkg"));
    writeFileSync(join(d, "pkg/__init__.py"), "print('init', __name__); X = 3\n");
    writeFileSync(join(d, "pkg/__main__.py"), "import sys\nfrom . import X\nprint('main', __name__, __package__, X, 'pkg' in sys.modules)\n");
    mkdirSync(join(d, "bare"));
    writeFileSync(join(d, "bare/__main__.py"), "print('bare', __package__)\n");
    const run = (name: string) => execFileSync(process.execPath, [CLI, "-m", name], { cwd: d, encoding: "utf8" });
    assert.equal(run("pkg"), "init pkg\nmain __main__ pkg 3 True\n");
    assert.equal(run("bare"), "bare bare\n");
    // (as runpy: __main__ is there and sys.argv[0] is "-m" while __init__ runs, in the module __main__ then runs in,
    // and __main__ is found by the __path__ __init__ left)
    mkdirSync(join(d, "moved/other"), { recursive: true });
    writeFileSync(join(d, "moved/__init__.py"), "import sys, __main__\nprint(sys.argv, hasattr(__main__, '__file__'))\n__main__.X = 5\n__path__[:] = [__path__[0] + '/other']\n");
    writeFileSync(join(d, "moved/__main__.py"), "print('own')\n");
    writeFileSync(join(d, "moved/other/__main__.py"), "import sys\nprint('other', X, sys.argv[0] == __file__, __package__)\n");
    assert.equal(run("moved"), "['-m'] False\nother 5 True moved\n");
    // (a package without a __main__ still runs its __init__)
    mkdirSync(join(d, "only"));
    writeFileSync(join(d, "only/__init__.py"), "raise SystemExit(12)\n");
    mkdirSync(join(d, "none"));
    writeFileSync(join(d, "none/__init__.py"), "print('init')\n");
    const end = (name: string) => {
      const r = spawnSync(process.execPath, [CLI, "-m", name], { cwd: d, encoding: "utf8" });
      return [r.status, r.stdout, r.stderr];
    };
    assert.deepEqual(end("only"), [12, "", ""]);
    assert.deepEqual(end("none"), [1, "init\n", "pyjs: No module named none.__main__; 'none' is a package and cannot be directly executed\n"]);
    assert.deepEqual(end("nosuch"), [1, "", "pyjs: No module named nosuch\n"]);
  } finally {
    rmSync(d, { recursive: true });
  }
});
