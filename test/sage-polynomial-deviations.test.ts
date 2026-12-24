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
def quo(B, f): return B['x'].quotient(B['x'](f), 'w').gen()
z = polygen(ZZ, 'x'); a, b = quo(GF(7), z^3 + 2), quo(ZZ, z^2 + 1)
print(a == b, b == a, a in b.parent(), b in a.parent())
for f in (lambda: a + b, lambda: b + a):
    try: print(f())
    except TypeError as e: print("TypeError")
a, b = quo(Zmod(6), z^3 + 2), quo(Zmod(14), z^3 + 2)
for e in (a + b, b + a): print(e, e.parent().base_ring())
a, b = quo(GF(7), (z + 1)*(z^2 + 2)), quo(Zmod(14), (z + 1)*(z^3 + 2)); print(a == b, b == a, a - b)
s = K.gen(); x = QQ['x'].gen(); print(s + 1/x, s*(1/x) == s/x, (K(2) + 1/x).parent().base_ring())
x, y = QQ['x,y'].gens(); I = ideal(x/y); print(x in I, 1 in I, x/y in I, 0 in ideal(x/y - x/y), x in ideal(x/y - x/y))
u = GF(7)['x,y'].gen(); v = 2*ZZ['x,y'].gen(1)
print(3 % x, QQ(1)/2 % x, GF(7)(3) % u, GF(7)(3) % (GF(7)['x,y'].gen(1) + 1), Zmod(7)(2) % v)
def quo(B): return B['x'].quotient(B['x'].gen()^2 + 1, 'w').gen()
W, w, v1 = quo(ZZ), quo(GF(7)), quo(QQ)
for a, b, S in ((w, W + 2, w), (W, w + 2, w), (W, v1 + 2, v1)): print(a/b, (a/b).parent() is S.parent(), (a/b)*b == a)
print(x/(W + 1), x/(W + 1)*(W + 1) == W)
t, X, c = QQ['x']['y'].gen(), K['x'].gen(), QQ['x'].gen()
print(s*X/t, t/(s*X), (s*X/t)*t == s*X, (t/(s*X))*(s*X) == t)
X3, Y3, Z3 = QQ['x,y,z'].gens(); print((X3 + Z3).lcm(s/X))
print(v.gcd(Zmod(7)(2)), v.lcm(Zmod(7)(2)), v.gcd(GF(7)(2)))
A.<y,x> = QQ[]; q = QQ['x'].quotient(c^2 + 1, 'w')
print(t + c == y + x, t == y, t == x, t + y, t/y, y == t, t in A, x in q, q(x) == x, q.gen() + x, y in q)
K.<s> = QuadraticField(2); Q.<u,v> = QQ[]
W = PolynomialRing(QQ, 0, names=[]); S = ZZ['s,t']; U = GF(7)['x,y']; t = S.gen(1)
print(t*W(1/5), W(1/5)*t == t*W(1/5), S(3) + W(1), (S(3) + W(1)).base_ring(), U(1) == W(1), S(1) == W(1))
try: print(U(1) + W(1))
except TypeError: print("TypeError")
x = RR['x,y'].gen(0); print(1.5 % x, s + u/v, s*(u/v), (u/v)/s, ((u/v)/s)*s == u/v)
A = ZZ['x,y']; B = QQ['x,y']; C = GF(7)['x,y']; x, y = A.gens()
I = A.ideal(2*x, 3*y); J = B.ideal(B.gen(0), B.gen(1)); L = C.ideal(C.gen(0) + 1)
print((I*J).ring() is B, (J*I).ring() is B, I*J == J*I, (I*J).gens())
print((I*L).ring() is C, (L*I).ring() is C, I*L == L*I, (I*L).gens())
x = ZZ['x'].gen(); M = matrix([[x, 1]]); c = GF(4, 'c').gen(); q = QQ['x'].gen()
print((M/Zmod(6)(5)).list(), (vector([x, 1])/Zmod(6)(5)).list(), (M/Zmod(6)(5))*Zmod(6)(5) == M*Zmod(6)(1))
try: print(M/Zmod(6)(2))
except ZeroDivisionError: print("ZeroDivisionError")
print((c*matrix([[q, 1], [0, q]])).list(), (c*vector([q, 1])).list())
D = matrix([[s]]); H = matrix([[1/q]]); m = block_matrix([[D, H]])
print(m.list(), m[0, 0] + m[0, 1] == (s*q + 1)/q, block_matrix([[H, D]]).list(), block_diagonal_matrix(D, H).list(), block_diagonal_matrix(H, D).list())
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
    "False False False False",
    "TypeError",
    "TypeError",
    "0 Ring of integers modulo 2",
    "0 Ring of integers modulo 2",
    "True True 0",
    "(s*x + 1)/x True Rational Field",
    "True True True True False",
    "3 1/2 3 3 2",
    "6*w + 3 True True",
    "6*w + 3 True True",
    "2/5*w + 1/5 True True",
    "1/2*w + 1/2 True",
    "s*x/y 1/2*s/x*y True True",
    "s*x + s*z",
    "1 4*y 1",
    "True True False 2*y 1 True True True True 2*w False",
    "1/5*t True 4 Rational Field False True",
    "TypeError",
    "1.50000000000000 (u + s*v)/v s*u/v u/(s*v) True",
    "True True True [2*x^2, 2*x*y, 3*x*y, 3*y^2]",
    "True True True [2*x^2 + 2*x, 3*x*y + 3*y]",
    "[5*x, 5] [5*x, 5] True",
    "ZeroDivisionError",
    "[c*x, c, 0, c*x] [c*x, c]",
    "[s, 1/x] True [1/x, s] [s, 0, 0, 1/x] [1/x, 0, 0, s]",
  ]);
});
