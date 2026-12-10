import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A Python complex letter in an integer alphabet (#4721): complex(1) has no
// int(), and was taken as the integer 1 by equality, ranked as 1, so
// Word([complex(1), 2], alphabet=3).is_lyndon() said True where Sage 10.10
// raises a TypeError.  One equal to an integer of the alphabet is a TypeError
// now, in a small or a large alphabet; one equal to none of them is still not
// in the alphabet, and real letters are as before.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("a complex letter in an integer alphabet is refused, never ranked as an integer", () => {
  const r = run(
    "def show(f):\n" +
    "    try:\n" +
    "        print(f())\n" +
    "    except Exception as e:\n" +
    "        print(type(e).__name__, e)\n" +
    "show(lambda: Word([complex(1), 2], alphabet=3).is_lyndon())\n" +
    "show(lambda: Word([2, complex(3)], alphabet=3))\n" +
    "show(lambda: Word([complex(1), 2], alphabet=10**18).is_lyndon())\n" +
    "for z in [complex(1.5), complex(4), complex(0), complex(-1), complex(1, 1), complex(float('nan')), complex(float('inf'))]:\n" +
    "    show(lambda: Word([z, 2], alphabet=3))\n" +
    "show(lambda: Word([complex(1), 2]).is_lyndon())\n" +
    "print(Word([1.0, 2], alphabet=3).is_lyndon(), Word([2, 3], alphabet=3).is_lyndon(), Word([3, 1], alphabet=3).is_lyndon())\n");
  assert.equal(r.status, 0, r.stderr);
  const T = "TypeError the complex letter (1+0j) is not comparable with the integers of the alphabet";
  assert.deepEqual(r.stdout.trim().split("\n"), [
    T,
    "TypeError the complex letter (3+0j) is not comparable with the integers of the alphabet",
    T,
    "ValueError (1.5+0j) not in alphabet",
    "ValueError (4+0j) not in alphabet",
    "ValueError 0j not in alphabet",
    "ValueError (-1+0j) not in alphabet",
    "ValueError (1+1j) not in alphabet",
    "ValueError (nan+0j) not in alphabet",
    "ValueError (inf+0j) not in alphabet",
    "TypeError '<' not supported between instances of 'complex' and 'int'",
    "True True False",
  ]);
});
