import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The parts of Python's library that packages which read files and Python source stand on (packages/pypi-pint,
// pypi-flexparser, pypi-platformdirs): test/package_library_cases.py, whose .out CPython 3.14.10 printed; and the files
// Sagebrush carries (its library's, its packages') as open(), os and pathlib see them.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/package_library_cases.py");
const OUT = join(ROOT, "test/package_library_cases.out");

function sameLines(got: string, want: string, what: string) {
  const g = got.split("\n"), w = want.split("\n");
  for (let i = 0; i < Math.max(g.length, w.length); i++) assert.equal(g[i], w[i], `${what} line ${i + 1}`);
}

test("tokenize, configparser, find_spec, signatures, hashlib's constructors, product and chain, as CPython 3.14.10", () => {
  sameLines(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"), "package_library_cases.py");
});

test("package_library_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  sameLines(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"), "CPython's package_library_cases.py");
});

// (a package's data beside its modules: read by path, listed, never written)
test("a package's own data file by its path: open, pathlib, os and importlib.resources read it, nothing writes it", (t) => {
  // (the command line's one file, whose own files are at virtual paths; unbundled they are the repository's)
  const bundle = join(ROOT, "build/cli/pyjs.cjs");
  if (!existsSync(bundle)) return t.skip("no build/cli/pyjs.cjs");
  const out = execFileSync(process.execPath, [bundle, "-c", `
import os, pathlib, hashlib, importlib.resources, pint
here = pathlib.Path(pint.__file__).parent
assert str(here).startswith("/$pyjs/"), here
f = here / "default_en.txt"
text = f.read_bytes()
print(hashlib.sha256(text).hexdigest())
print(open(f, encoding="utf-8").read() == text.decode(), (importlib.resources.files("pint") / "default_en.txt").read_bytes() == text)
print(f.exists(), f.is_file(), f.is_dir(), here.is_dir(), f.stat().st_size == len(text), "default_en.txt" in os.listdir(here))
print(os.access(f, os.R_OK), os.access(f, os.W_OK), (here / "nothing.txt").exists(), os.path.isfile(f), os.path.isdir(here), os.path.exists(f))
for what in (lambda: open(f, "w"), lambda: open(here / "new.txt", "w"), lambda: os.remove(f), lambda: open(here / "nothing.txt"), lambda: open(here)):
    try:
        what()
        print("done")
    except OSError as e:
        print(type(e).__name__)
print(f.read_bytes() == text)
`], { encoding: "utf8" });
  const { files } = JSON.parse(readFileSync(join(ROOT, "packages/pypi-pint/sagebrush.json"), "utf8"));
  const lines = out.trimEnd().split("\n");
  assert.deepEqual(lines, [
    files["py/pint/default_en.txt"],
    "True True", "True True False True True True", "True False False True True True",
    "OSError", "OSError", "OSError", "FileNotFoundError", "IsADirectoryError", "True",
  ]);
});
