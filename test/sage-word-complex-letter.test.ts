import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A Python complex letter in an integer alphabet (#4721): complex(1) has no
// int(), and was taken as the integer 1 by equality, ranked as 1, so
// Word([complex(1), 2], alphabet=3).is_lyndon() gave an answer where Sage
// 10.10 raises a TypeError.  As Sage 10.10 (black-box runs): any Python complex
// letter in an alphabet of fewer than 256 integers is a TypeError, in a larger
// one not in the alphabet; only the first 40 letters are checked (a later one
// as before); a NumPy complex scalar and real letters are taken as before.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("a complex letter in an integer alphabet is refused, never ranked as an integer", () => {
  const r = run(
    "import numpy as np\n" +
    "class C(complex):\n" +
    "    real = None\n" +
    "def show(f):\n" +
    "    try:\n" +
    "        print(f())\n" +
    "    except Exception as e:\n" +
    "        print(type(e).__name__, e)\n" +
    "show(lambda: Word([complex(1), 2], alphabet=3).is_lyndon())\n" +
    "show(lambda: Word([2, complex(3)], alphabet=255))\n" +
    "show(lambda: Word([complex(1), 2], alphabet=256))\n" +
    "show(lambda: Word([complex(1), 2], alphabet=10**18))\n" +
    "for z in [complex(1.5), complex(4), complex(0), complex(-1), complex(1, 1), complex(float('nan')), complex(float('inf'))]:\n" +
    "    show(lambda: Word([z, 2], alphabet=3))\n" +
    "show(lambda: Word([C(1)], alphabet=3))\n" +
    "print(Word([np.complex64(1)], alphabet=3).is_lyndon(), Word([np.complex128(1)], alphabet=3).is_lyndon())\n" +
    "print(len(Word([2] * 40 + [complex(1)], alphabet=256)), len(Word([2] * 40 + [complex(1)], alphabet=3)))\n" +
    "print(Word([1.0, 2], alphabet=3).is_lyndon(), Word([2, 3], alphabet=3).is_lyndon(), Word([3, 1], alphabet=3).is_lyndon())\n");
  assert.equal(r.status, 0, r.stderr);
  const T = "TypeError an integer is required";
  assert.deepEqual(r.stdout.trim().split("\n"), [
    T,
    T,
    "ValueError (1+0j) not in alphabet",
    "ValueError (1+0j) not in alphabet",
    T, T, T, T, T, T, T,
    T,
    "True True",
    "41 41",
    "True True False",
  ]);
});
