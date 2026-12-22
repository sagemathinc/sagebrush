// Where Sagebrush's multivariate polynomials knowingly differ from Sage 10.10
// (sage-tests/test_mpoly_common_parent.deviations.md has the proofs).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", program], { encoding: "utf8" }).trim().split("\n");

test("divisibility over Z/n when the leading coefficient is a zero divisor", () => {
  assert.deepEqual(sage(`
R.<x,y> = Zmod(4)[]
u = 2*x + 1
print(u^2, u.divides(R(1)), u.divides(2*x))
S.<x,y> = Zmod(36)[]
for f, q in ((2*x + 3*y, 5*x - 6*y + 1), (4*x + 6*y, x - y + 3)):
    print(f.divides(f*q), f.divides(f*q + 1))
`), ["1 True True", "True False", "True False"]);
});

test("number field polynomials with real ones: refused, equality by rational coefficients", () => {
  assert.deepEqual(sage(`
N = QuadraticField(2, 's')['x,z']; s = N.base_ring().gen()
for B in (RR, AA):
    A = B['x,z']
    for f in (lambda: N.gen(0) + A.gen(0), lambda: N.gen(0)*B(2), lambda: s*N.gen(0) == A.gen(0)):
        try: print(f())
        except (TypeError, NotImplementedError) as e: print(type(e).__name__)
    print(N.gen(0) == A.gen(0), N.gen(0) == A.gen(1), N(3) == B(3))
`), ["TypeError", "TypeError", "NotImplementedError", "True False True", "TypeError", "TypeError", "NotImplementedError", "True False True"]);
});

test("a truncated Groebner basis is refused; a unit scalar divides over Z/14; variables meet by name over RR", () => {
  assert.deepEqual(sage(`
R.<x,y> = QQ[]
try: R.ideal(x^2 + y, x*y - 1).groebner_basis(deg_bound=1)
except NotImplementedError: print("refused")
print(Zmod(14)['x,z'].gen(0)/Mod(3, 14))
A = RR['x,z']; B = ZZ['z,x']
print(A.gen(0) == B.gen(0), A.gen(0) == B.gen(1))
print((QQ['a,b'].gen(0) + ZZ['b,a,c'].gen(2)).parent())
`), ["refused", "5*x", "False True", "Multivariate Polynomial Ring in b, a, c over Rational Field"]);
});
