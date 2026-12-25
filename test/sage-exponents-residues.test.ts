import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (src: string) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

// The deviations of design/sage-deviations.md, "Exponents and residues that Sage fails on by accident": each value is
// checked against the definition that proves it.
test("exponents that Sage 10.10 fails on by accident keep their value", () => {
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
f = ZZ['x']([1, 2])
print(f/Mod(5, 6), f/Mod(5, 6) == f*Mod(5, 6)^-1, f/Mod(5, 6)*Mod(5, 6) == f*Mod(1, 6))
`);
  assert.equal(out, `[7, 10, 15, 22] True
4 True
1 + 1/2*t - 1/8*t^2 + 1/16*t^3 - 5/128*t^4 + O(t^5) True True
True
4 True True
4*x + 5 True True
`);
});

test("decimals and residues that Sage 10.10 refuses", () => {
  const out = sage(`
from decimal import Decimal
print(QQ(Decimal('1.5')), QQ(Decimal('1.5')) == 15/10)
for R in (ZZ, GF(7), Zmod(12)):
    try: print(R(Decimal('1.5')))
    except TypeError: print("TypeError")
g, s, t = xgcd(Mod(3, 17), 20)
print(g, s, t, s*3 + t*20 == g)
print(lcm([Mod(2, 6), Mod(3, 6)]), lcm(Mod(2, 6), Mod(3, 6)))
print([valuation(Mod(6, 12), Mod(2, n)) for n in (4, 6, 24)])
print([valuation(Mod(6, 12), Mod(6, 18)), valuation(Mod(3, 9), Mod(3, 6)), valuation(Mod(2, 4), Mod(2, 6))])
`);
  assert.equal(out, `3/2 True
TypeError
TypeError
TypeError
1 6 0 True
6 6
[1, 1, 1]
[1, 1, 1]
`);
});
