import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (src: string) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

// The deviations of design/sage-deviations.md, "Exponents and entries that Sage fails on by accident": each value is
// checked against the definition that proves it.
test("exponents and entries that Sage 10.10 fails on by accident keep their value", () => {
  const out = sage(`
from fractions import Fraction
M = matrix(QQ, [[1, 2], [3, 4]])
print((M^SR(2)).list(), M^SR(2) == M*M)
print(AA(2)^AA(2), AA(2)^AA(2) == AA(2)*AA(2))
R.<t> = PowerSeriesRing(QQ, default_prec=5)
r = (1 + t)^Fraction(1r, 2r)
print(r, r == (1 + t)^(1/2), r^2 == 1 + t)
print(Zp(5)(2)^QQ(3) == Zp(5)(2)^3)
K = GF(49, 'a')
print(K('1/2'), 2*K('1/2') == 1, K('1/2') == K(1/2))
A = matrix(ZZ, [[1, 2]]).augment(vector([1/2]))
print(A.list(), A.base_ring())
A = matrix(ZZ, [[1, 2]]).augment(matrix(QQ, [[1/2]]))
print(A.list(), A.base_ring())
A = matrix(ZZ, [[1, 2]]).augment(matrix(RR, [[1.5]]))
print(A.list(), A.base_ring() is RR)
A = matrix(ZZ, [[1, 2]]).augment(matrix(SR, [[x]]))
print(A.list(), A.base_ring() is SR)
K.<a> = GF(4)
A = matrix(GF(2), [[1]]).augment(matrix(K, [[a]]))
print(A.list(), A.base_ring(), A.transpose() == matrix(GF(2), [[1]]).stack(matrix(K, [[a]])))
A = matrix(QQ, [[1, 2], [3, 4]])*GF(2)(1)
print(A.list(), A.base_ring(), A == matrix(GF(2), [[1, 2], [3, 4]]))
f = ZZ['x']([1, 2])
print(f/Mod(5, 6), f/Mod(5, 6) == f*Mod(5, 6)^-1, f/Mod(5, 6)*Mod(5, 6) == f*Mod(1, 6))
`);
  assert.equal(out, `[7, 10, 15, 22] True
4 True
1 + 1/2*t - 1/8*t^2 + 1/16*t^3 - 5/128*t^4 + O(t^5) True True
True
4 True True
[1, 2, 1/2] Rational Field
[1, 2, 1/2] Rational Field
[1.00000000000000, 2.00000000000000, 1.50000000000000] True
[1, 2, x] True
[1, a] Finite Field in a of size 2^2 True
[1, 0, 1, 0] Finite Field of size 2 True
4*x + 5 True True
`);
});
