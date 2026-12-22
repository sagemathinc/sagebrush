import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A maximal order whose discriminant has a large prime factor assumes it prime
// (Baillie-PSW, above 2^64). With ERH proven (lib/_erh.py), Miller's test with
// every base up to Bach's bound 2 ln^2 n proves it, so the default proof=True
// class group needs no more than ERH. QuadraticField(-(10^40 + 3)) is the
// examples gallery's sage-algebraic-number-theory cell 6, whose class group
// raised under proof by default in train #15978: its discriminant's factor
// 50261106447997346213579545740119923 is such a prime.
const sage = (src: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 300000 });

test("QuadraticField(-(10^40 + 3)).class_group() is proven by default, its order's probable prime proven by Miller under ERH", () => {
  assert.equal(sage("K = QuadraticField(-(10^40 + 3))\nprint(K.class_group())\nprint(K.class_number(), K.class_number(proof=True))\n"),
    "Class group of order 11536936302246622592 with structure C2884234075561655648 x C2 x C2 of Number Field in a with defining polynomial x^2 + 10000000000000000000000000000000000000003 with a = 1.0000000000000001?e20*I\n" +
    "11536936302246622592 11536936302246622592\n");
});

test("_erh.unproven drops a Baillie-PSW assumption that Miller's test to Bach's bound proves, and keeps a composite's", () => {
  // (50261106447997346213579545740119923 is prime; 3215031751 * 2^64 + 1 is composite, so an assumption that it is
  // prime stays)
  assert.equal(sage(
    "import _erh\n" +
    "p = 50261106447997346213579545740119923\n" +
    "c = 3215031751 * 2^64 + 1\n" +
    "print(_erh.unproven(['GRH', '%d is prime (Baillie-PSW)' % p]))\n" +
    "print(_erh.unproven(['%d is prime (Baillie-PSW)' % c, 'h R is near its estimate (uncertified stopping rule)']) == ['%d is prime (Baillie-PSW)' % c, 'h R is near its estimate (uncertified stopping rule)'])\n" +
    "print(c.is_prime(proof=False))\n"),
    "[]\nTrue\nFalse\n");
});

test("an order's probable prime is proven within the work allowance (2^89 - 1), and stays an assumption past it (2^521 - 1)", () => {
  // (the engine's Miller test proves an order's probable prime within the session's work allowance; 2^521 - 1 takes
  // minutes under the default one, so a finite allowance shows the refusal: the assumption stays and proof=True
  // names it)
  assert.equal(sage(
    "x = polygen(QQ, 'x')\n" +
    "print(NumberField(x^2 - 2*(2^89 - 1)^2, 'a').class_number(proof=True))\n"),
    "1\n");
  assert.equal(execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "--limits", __dirname + "/../../magma-tests/test_stdin_erh_error.limits.json", "-c",
    "x = polygen(QQ, 'x')\n" +
    "try:\n    NumberField(x^2 - 2*(2^521 - 1)^2, 'a').class_number(proof=True)\nexcept NotImplementedError as e:\n    print('NotImplementedError', '(2^521 - 1 is prime' in str(e).replace(str(2^521 - 1), '(2^521 - 1'))\n"],
    { encoding: "utf8", timeout: 300000 }),
    "NotImplementedError True\n");
});
