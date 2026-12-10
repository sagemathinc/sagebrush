import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A complex letter (Python's complex, CC, CDF, a ComplexField of any
// precision) is in no integer alphabet {1..n}, small or large, even when it
// equals an integer: Sage refuses Word([complex(1), 2], alphabet=1000) with
// a ValueError (#4788).  The integer-valued letters still are.

const CLI = __dirname + "/../src/cli.js";
const LIB = __dirname + "/../../lib";

test("a complex letter is refused by an integer alphabet, in the CLI", () => {
  const src =
    "for x in [complex(1), CC(1), CDF(1), ComplexField(100)(1), CC(1, 1), complex(1, 1)]:\n" +
    "    for n in [3, 1000, 2**20]:\n" +
    "        try:\n" +
    "            print(Word([x, Integer(2)], alphabet=n).is_lyndon())\n" +
    "        except ValueError as e:\n" +
    "            print(type(e).__name__, e)\n" +
    "print(Word([1.0, 2], alphabet=1000).is_lyndon(), Word([GF(5)(1), 2], alphabet=1000).is_lyndon(), Word([Qp(5)(1), Integer(2)], alphabet=1000).is_lyndon(), Word([2, 1.0], alphabet=3).is_lyndon())\n";
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const want: string[] = [];
  for (const s of ["(1+0j)", "1.00000000000000", "1.0", "1.0000000000000000000000000000", "1.00000000000000 + 1.00000000000000*I", "(1+1j)"])
    for (let i = 0; i < 3; i++) want.push(`ValueError ${s} not in alphabet`);
  want.push("True True True False");
  assert.deepEqual(r.stdout.trim().split("\n"), want);
});

test("a complex letter is refused by an integer alphabet, under CPython", () => {
  const src =
    "import sys; sys.path.insert(0, sys.argv[1])\n" +
    "from _sage_crystals import Word\n" +
    "for x in [complex(1), complex(2, 0), complex(1, 1)]:\n" +
    "    for n in [3, 1000, 2**20]:\n" +
    "        try:\n" +
    "            print(Word([x, 2], alphabet=n).is_lyndon())\n" +
    "        except ValueError as e:\n" +
    "            print(type(e).__name__, e)\n" +
    "print(Word([1.0, 2], alphabet=1000).is_lyndon(), Word([2, 1.0], alphabet=3).is_lyndon())\n";
  const r = spawnSync("python3", ["-I", "-c", src, LIB], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const want: string[] = [];
  for (const s of ["(1+0j)", "(2+0j)", "(1+1j)"]) for (let i = 0; i < 3; i++) want.push(`ValueError ${s} not in alphabet`);
  want.push("True False");
  assert.deepEqual(r.stdout.trim().split("\n"), want);
});
