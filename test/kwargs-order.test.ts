import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A call's keywords in the order written, with a ** mapping merged as soon as it is evaluated (src/emit.ts plainCall,
// introspectionCall's eval/exec, classDef's keywords; R.kwMerge, kwAdds, kwDone, starArgs), as CPython 3.14: issue #7357's
// eval('x', **g(), locals=l()). test/kwargs_order_cases.py; its .out is CPython 3.14.10's.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/kwargs_order_cases.py");
const OUT = join(ROOT, "test/kwargs_order_cases.out");

test("a call's keywords in the order written, as CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

test("kwargs_order_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// Two keys equal as str that their own __hash__ keeps apart in the keywords dict: CPython passes both to a **kwargs
// callee, which keywords passed as str can't, so refused as not supported rather than one value dropped (PR #8915).
// And a call with many str subclass keys stays linear.
const run = (code: string) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" });

test("str subclass keys equal as str but kept apart by their own __hash__ are refused as not supported", () => {
  const code = [
    "class Z(str):\n    def __hash__(self): return 0",
    "class One(str):\n    def __hash__(self): return 1",
    "def f(**kw): return kw",
    "for m in ({Z('a'): 7, One('a'): 9}, {Z('a'): 7, 'a': 9}):",
    "    try: print(f(**m))",
    "    except NotImplementedError as e: print(type(e).__name__, e)",
  ].join("\n");
  const msg = "NotImplementedError keyword arguments: a key equal to 'a' kept apart from another by its own __hash__ is not supported yet";
  assert.equal(run(code), `${msg}\n${msg}\n`);
});

test("a call with 32000 str subclass keys stays linear", () => {
  const code = "import time\nclass Name(str): pass\nkw = {Name('key%d' % i): i for i in range(32000)}\ndef collect(**kw): return len(kw)\nt = time.time()\nn = collect(**kw)\nprint(n, time.time() - t < 5)";
  assert.equal(run(code), "32000 True\n");
});
