import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A complex letter (Python's complex, CC, CDF, a ComplexField of any
// precision, NumPy's complex types) in an integer alphabet {1..n}, as Sage
// 10.10 takes it (#4788): in an alphabet of at most 255 integers (Sage's
// words of bytes) one with no __int__ (any Python complex, complex(1, 1)
// too) is a TypeError ("an integer is required"); one with an __int__ equal
// to an integer is taken by it (NumPy's, a user's) or is its int()'s
// TypeError (CC(1)); a larger alphabet refuses it with a ValueError. A user's classes named like Sage's
// complex types are no complex letters. The integer-valued letters still are.

const CLI = __dirname + "/../src/cli.js";
const LIB = __dirname + "/../../lib";
const SIZES = [3, 255, 256, 1000, 2 ** 20];

const CLASSES =
  "class IntegralComplex(complex):\n" +
  "    def __int__(self):\n" +
  "        return int(self.real)\n" +
  "class ComplexNumber(int):\n" +
  "    pass\n" +
  "class ComplexNumberMP(float):\n" +
  "    pass\n";
const CASES =
  "def show(f):\n" +
  "    try:\n" +
  "        print(f())\n" +
  "    except (TypeError, ValueError) as e:\n" +
  "        print(type(e).__name__, e)\n" +
  "for x in LETTERS:\n" +
  "    for n in [3, 255, 256, 1000, 2**20]:\n" +
  "        show(lambda: Word([x, 2], alphabet=n).is_lyndon())\n" +
  "print(Word([2, IntegralComplex(1)], alphabet=3).is_lyndon(), Word([1.0, 2], alphabet=1000).is_lyndon(), Word([2, 1.0], alphabet=3).is_lyndon())\n";

// one row per letter: what each alphabet size in SIZES gives
const small = (s: string) => [s, s, ...Array(SIZES.length - 2).fill("")];
const row = (smallAnswer: string, letter: string) =>
  small(smallAnswer).map((s, i) => (i < 2 ? s : `ValueError ${letter} not in alphabet`));
const TAKEN = Array(SIZES.length).fill("True");
const TAIL = "False True False";

test("a complex letter in an integer alphabet is Sage's, in the CLI", () => {
  const src =
    "import numpy as np, warnings\n" +
    "warnings.simplefilter('ignore')\n" +
    CLASSES +
    "LETTERS = [complex(1), CC(1), CDF(1), ComplexField(100)(1), complex(1, 1), CC(1, 1), np.complex128(1), np.complex64(1), IntegralComplex(1), IntegralComplex(1, 1), ComplexNumber(1), ComplexNumberMP(1)]\n" +
    CASES;
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const cc = "TypeError can't convert complex to int; use int(abs(z))";
  const want = [
    ...row("TypeError an integer is required", "(1+0j)"),
    ...row(cc, "1.00000000000000"),
    ...row(cc, "1.0"),
    ...row(cc, "1.0000000000000000000000000000"),
    ...row("TypeError an integer is required", "(1+1j)"),
    ...row(cc, "1.00000000000000 + 1.00000000000000*I"),
    ...row("True", "(1+0j)"),
    ...row("True", "(1+0j)"),
    ...row("True", "(1+0j)"),
    ...row("True", "(1+1j)"),
    ...TAKEN,
    ...TAKEN,
    TAIL,
  ];
  assert.deepEqual(r.stdout.trim().split("\n"), want);
});

// (the Codex review of #9907 at 7b9f1bec) a complex letter of a word of bytes is taken as its int(), whatever its
// imaginary part, and ranked by it (Sage 10.10: np.complex64(1+1j) and np.complex128(1.5) are 1; Offset(1), whose
// int() is 3, makes [3, 2], not a Lyndon word); a NumPy complex letter past the first 40 is not converted (no
// ComplexWarning, so warnings as errors still gives the word)
test("a complex letter of a word of bytes is its int(), and a late one is not converted", () => {
  const src =
    "import numpy as np, warnings\n" +
    "class Offset(complex):\n" +
    "    __int__ = lambda self: 3\n" +
    "with warnings.catch_warnings():\n" +
    "    warnings.simplefilter('ignore')\n" +
    "    print(Word([np.complex64(1+1j), 2], alphabet=3).is_lyndon(), Word([np.complex128(1.5), 2], alphabet=3).is_lyndon())\n" +
    "    print(Word([Offset(1), 2], alphabet=3).is_lyndon())\n" +
    "warnings.simplefilter('error')\n" +
    "print(len(Word([1]*40 + [np.complex128(1)], alphabet=256)))\n";
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "True True\nFalse\n41\n");
});

test("a complex letter in an integer alphabet is Sage's, under CPython", () => {
  const src =
    "import sys; sys.path.insert(0, sys.argv[1])\n" +
    "from _sage_crystals import Word\n" +
    CLASSES +
    "LETTERS = [complex(1), complex(2, 0), complex(1, 1), IntegralComplex(1), ComplexNumber(1), ComplexNumberMP(1)]\n" +
    CASES;
  const r = spawnSync("python3", ["-I", "-c", src, LIB], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const want = [
    ...row("TypeError an integer is required", "(1+0j)"),
    ...row("TypeError an integer is required", "(2+0j)"),
    ...row("TypeError an integer is required", "(1+1j)"),
    ...row("True", "(1+0j)"),
    ...TAKEN,
    ...TAKEN,
    TAIL,
  ];
  assert.deepEqual(r.stdout.trim().split("\n"), want);
});
