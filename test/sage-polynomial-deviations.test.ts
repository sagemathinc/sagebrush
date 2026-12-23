import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// "Polynomials over two rings" in design/sage-deviations.md: the right answers where Sage 10.10's are wrong.
test("polynomials over two rings keep the right answer where Sage's is wrong", () => {
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
K.<s> = QuadraticField(2); R.<x> = K[]; z = ZZ['x'].gen()
f, g = s*x + 1, 3*z + 1
print(f // g, f % g, (f // g)*g + f % g == f)
A.<y,x> = QQ[]; X, Y = RR['x','y'].gens()
print(y == Y, y == X, (2*y + 1) + (3*Y + 1) == 5*Y + 2, x - X == 0)
Z.<t> = ZZ[]
w = Z.quotient(t^2 - 1, 'w').gen(); print(1/2/w, (1/2/w)*w == 1/2)
w = Z.quotient(t^2 + 1, 'w').gen(); print(w + 1/2, (w + 1/2).parent())
u = Z.gen(); h = u^2 + 3*u + 5
print(h.subs(GF(7)(0)), h.subs(GF(7)(0)) == h(GF(7)(0)))
S.<u,v> = Zmod(6)[]
print((u^2 + 3*v + 1)^3)
T.<x,y> = GF(9, "a")[]; a = T.base_ring().gen()
print(a*x < (a + 1)*x, (a + 1)*x < a*x)
def quo(B): return B['x'].quotient(B['x'].gen()^3 + 2, 'w').gen()
W, w, v = quo(ZZ), quo(GF(7)), quo(GF(49, 'c'))
for e in (5*W + 3*w, 3*w + 5*W, 5*W + 2*w - 7*w): print(e, e.parent() is w.parent())
e = w + GF(49, 'c').gen()*v; print(e, e.parent() is v.parent())
x = ZZ['x,y'].gen(); e = (x + 3)/Zmod(6)(5); print(e, e.base_ring(), 5*e == x + 3)
`], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(output.trim().split("\n"), [
    "1/3*s -1/3*s + 1 True",
    "True False True True",
    "1/2*w True",
    "w + 1/2 Univariate Quotient Polynomial Ring in w over Rational Field with modulus t^2 + 1",
    "5 True",
    "u^6 + 3*u^4*v + 3*u^4 + 3*u^2*v^2 + 3*v^3 + 3*u^2 + 3*v^2 + 3*v + 1",
    "True False",
    "w True",
    "w True",
    "0 True",
    "(c + 1)*w True",
    "5*x + 3 Ring of integers modulo 6 True",
  ]);
});
