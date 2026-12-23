import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A class's __dict__ as a view of the class (src/runtime/types.ts ClassDictProxy), defaultdict's |, SystemExit.code as a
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
  } finally {
    rmSync(d, { recursive: true });
  }
});
