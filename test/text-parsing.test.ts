// str.format's fields, re's replacement templates, a U+FEFF at the start of a source, and errors for non-ASCII text, as
// CPython 3.14 has them: test/text_parsing_cases.py and text_parsing_more.py against their recorded .out files.  Then files with a byte order
// mark, read by each way of running one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(__dirname, "../..");
const CLI = join(ROOT, "dist/src/cli.js");
const run = (args: string[], cwd?: string) => execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", cwd, maxBuffer: 1 << 26 });

test("text parsing as CPython 3.14", () => {
  assert.equal(run([join(ROOT, "test/text_parsing_cases.py")]), readFileSync(join(ROOT, "test/text_parsing_cases.out"), "utf8"));
});

test("templates, indices, sources, struct formats and einsum subscripts as CPython 3.14 and NumPy 2.5.1", () => {
  assert.equal(run([join(ROOT, "test/text_parsing_more.py")]), readFileSync(join(ROOT, "test/text_parsing_more.out"), "utf8"));
});

test("einsum's labels are ASCII letters, as in NumPy 2.5.1", () => {
  const code = "import numpy as np\nA = np.ones((2, 2))\nfor s in ('\u00e9j->j', '1j->j', 'i j -> i'):\n    for opt in (False, True):\n        try: print(np.einsum(s, A, optimize=opt).tolist())\n        except ValueError as e: print(type(e).__name__, str(e)[:45])\n";
  assert.equal(run(["-c", code]), [
    "UnicodeEncodeError 'ascii' codec can't encode character '\\xe9' i",
    "ValueError Character \u00e9 is not a valid symbol.",
    "ValueError invalid subscript '1' in einstein sum subscri",
    "ValueError Character 1 is not a valid symbol.",
    "[2.0, 2.0]", "[2.0, 2.0]", ""].join("\n"));
});

test("a file's byte order mark is taken off, and isn't in an error's line", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-text-parsing-"));
  try {
    writeFileSync(join(dir, "good.py"), "\ufeffx = 5\nprint('good', x)\n");
    writeFileSync(join(dir, "good.sage"), "\ufeffprint('sage', 2^3)\n");
    writeFileSync(join(dir, "bad.py"), "\ufeffreturn 1\n");
    assert.equal(run(["good.py"], dir), "good 5\n");
    assert.equal(run(["-c", "import good; exec(open('good.py', 'rb').read())"], dir), "good 5\n".repeat(2));
    const reload = "import good, importlib; good.x = 0; importlib.reload(good); print(good.x)";
    assert.equal(run(["-c", reload], dir), "good 5\ngood 5\n5\n");
    assert.equal(run(["--sage", "-c", "load('good.py'); load('good.sage')"], dir), "good 5\nsage 8\n");
    const line = "import ast\ntry:\n    import bad\nexcept SyntaxError as e:\n    print(ascii((e.msg, e.lineno, e.text.rstrip())))\n";
    assert.equal(run(["-c", line], dir), "(\"'return' outside function\", 1, 'return 1')\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
