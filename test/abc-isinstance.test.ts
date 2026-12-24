import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// test/abc_isinstance_cases.py, compared with CPython line for line.
const TEST = __dirname + "/../../test/";
test("abc, isinstance and issubclass are CPython 3.14's: abstract classes, C _abc's registry, classinfo rules, marks", () => {
  const name = "abc_isinstance_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});

// Rows recorded from CPython 3.14.10: its C _abc reads instance.__class__ with PyObject_GetOptionalAttr
// (gh-153772), falling back to type(instance) on AttributeError only.  Pinned, since a 3.14.x before the change
// (3.14.4, say) raises the AttributeError.
test("abc: isinstance(x, SomeABC) with x.__class__ raising is CPython 3.14.10's (gh-153772)", () => {
  const name = "abc_isinstance_pinned_cases.py";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  assert.deepEqual(got.trimEnd().split("\n"), [
    "isinstance with __class__ raising AttributeError, unrelated class, ABC | bool False",
    "isinstance with __class__ raising AttributeError, ABC subclass | bool True",
    "isinstance with __class__ raising KeyError, unrelated class, ABC | !! KeyError",
    "isinstance with __class__ raising KeyError, ABC subclass | !! KeyError",
  ]);
});
