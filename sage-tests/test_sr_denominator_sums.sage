# matrix(SR).denominator() of sums that factor() leaves uncombined, such as 1/x - 1.
var('x y')
for s in [1/x, -1/x, 2/x, 1/(2*x), 1/(x+1), -1/(x+1), 1/(x*y), 1/(x^2-1), 1/(x-1), y/x, 1/x^2, 1/(x+y), 1/(y+1), 1/sin(x)]:
    d = matrix(SR, [[s - 1]]).denominator()
    print(s - 1, '|', d, '|', bool((d*(s - 1)).expand().simplify_full() == (d*s - d).simplify_full()))
# The same sums inside a power or product.
for e in [1/(1/x - 1), 1/(y/x - 1), -1/(1/x + 1), y/(1/x - 1), 1/(1/x - 1)^2, x/(1/(x + 1) - 1), 1/(x*(1/y - 1)), 1/(1/x - 1) + 1, 1/(1/sin(x) - 1)]:
    print(e, '|', matrix(SR, [[e]]).denominator())
print(matrix(SR, [[1/x - 1, 0], [0, 1]]).inverse().denominator())
# Several entries: a common denominator D (D*e a polynomial for every entry e), and the least one.
def minimal(entries):
    D = matrix(SR, [entries]).denominator(); R = PolynomialRing(QQ, 'x,y')
    fr = [e.simplify_rational().numerator_denominator() for e in entries]; fr = [R(n.expand())/R(d.expand()) for n, d in fr]
    q = R(D.expand()) / lcm([R(f.denominator()) for f in fr])
    return D, R(q.numerator()).degree() == 0 == R(q.denominator()).degree()
a, b = 1/(y/x - 1) - 1, 1/(x - y)
print(minimal([a, b])[1], minimal([b, a])[1], minimal([a])[1], minimal([1/(1/x - 1) + 1/y, 1/(x - 1)])[1])
import random as rnd
rnd.seed(int(7)); bad = []
P = [1, x, y, x + 1, x - y, x*y, 2]; Q = [x, y, x + 1, x - 1, x - y, 2*x, x*y, x + y]
def entry():
    n, d, m = rnd.choice(P), rnd.choice(Q), rnd.choice(P); c = rnd.choice([1, -1, 2, x, 0]); k = rnd.choice([0, 1, 2])
    t = n/d + c
    if k == 0 or bool(t == 0): return t + m
    return m/t + rnd.choice([0, 1, -1, y]) if k == 1 else m/t^2
for k in range(80):
    v = [entry(), entry()]
    if not minimal(v)[1]: bad.append(v)
print(len(bad), bad[:3])
# A quotient that cancels only after its inner fractions are combined.
for v in [[1/(1/x - 1) + 1/(x - 1)], [1/(1/x - 1) + 1/(x - 1), 1/(x - 1)], [y/(y/x - y) + 1/x], [y/(y/x - y)], [(x*(x + 1) - x^2 - x)/x], [1/(1/sin(x) - 1) + 1/(sin(x) - 1)], [I/2], [1/(2*I*x)], [(y + 1/x)/(x - y)], [1/(x*((x + I)*(x - I) - 1)), 1/(x^2*y)], [1/(2*x + I) + 1/2], [1/x^1.5], [(x + y + 1)^20 + 1/x]]:
    print(v, '|', matrix(SR, [v]).denominator())
# Random nested sums, quotients and powers, compared with fractions over QQ[x,y].
R = PolynomialRing(QQ, 'x,y'); K = R.fraction_field(); X, Y = R.gens()
L = [(x, X), (y, Y), (1, 1), (2, 2), (x + 1, X + 1), (x - 1, X - 1), (x - y, X - Y), (x^2 - 1, X^2 - 1), (2*x + 2, 2*X + 2), (x*y + x, X*Y + X)]
def tree(k):
    if k == 0 or rnd.randrange(8) == 0: return tuple(P(t) for P, t in zip((SR, K), rnd.choice(L)))
    op = rnd.choice('+-//*^'); a, b = tree(k - 1); c, d = tree(rnd.randrange(k)); n = rnd.choice([2, -1, -2])
    if op == '^' or d == 0: return (a, b) if b == 0 else (a^n, b^n)
    return (a + c, b + d) if op == '+' else (a - c, b - d) if op == '-' else (a*c, b*d) if op == '*' else (a/c, b/d)
rnd.seed(int(3)); bad = []
for k in range(60):
    v = [tree(3) for j in range(rnd.choice([1, 2, 3]))]
    n, d = matrix(SR, [[a for a, b in v]]).denominator().numerator_denominator()
    q = R(n.expand()) / (R(d.expand()) * lcm([R(b.denominator()) for a, b in v]))
    if not R(q.numerator()).degree() == 0 == R(q.denominator()).degree(): bad.append(v)
print(len(bad), bad[:3])
# Constants: Sage's sign and factor where the coefficients have roots or I, and many different denominators.
for v in [[1/(sqrt(2)/x - 1)], [1/((1 + I)*x + 1)], [1/(I*x + 1) + 1/(I*x - 1)], [1/((2 + I)*x + 5)], [1/((1 + I)*x + 2)], [1/x + 1/(I*x + y)], [1/(x + k) for k in range(1, 23)]]:
    print(v[:3], '|', matrix(SR, [v]).denominator())
d = matrix(SR, [[1/((1 + I)*x + 1), 1/((1 - I)*x + 1)]]).denominator().expand(); print((d/d.coefficient(x, 2)).expand())
print(matrix(SR, 12, 12, lambda i, j: 1/(x + i + j + 1)).denominator() == prod([x + k for k in range(1, 24)]))
# The same with many factors, with roots of variables, and a plain rational input's own sign and factor.
var('a b c z')
for v in [[1/x, 1/x^(3/2)] + [1/(x + k) for k in range(2, 7)], [1/sqrt(x), 1/x] + [1/(x + k) for k in range(2, 7)], [1/sqrt(x + y), 1/(x + y)] + [1/(x + k) for k in range(2, 7)],
          [1/(I*x + 1)] + [1/(x + k) for k in range(2, 8)], [1/(x^2 - 1)] + [1/(x + k) for k in range(2, 7)], [1/(1 - x) + 1/x], [y/(y + z) + y/((3 - 3*y)*(x + 3))], [3/2/(x - 1) + y/((-3*x - 2)*(x*y - 1))],
          [sqrt(2)/a, 1/a^2], [1/a^2, sqrt(2)/a], [sqrt(2)/x, 1/x^2, 1/(x + 1)], [1/(sqrt(2)*x), 1/x^2], [1/(I*x + sqrt(2)), 1/(x + 1)]]:
    print(matrix(SR, [v]).denominator())
for n in (6, 7, 12, 22):
    print(matrix(SR, [[1/(2*x + k) for k in range(1, n + 1)]]).denominator())
for n in (6, 12):
    print(matrix(SR, [[1/(I*x + k) for k in range(1, n + 1)]]).denominator(), matrix(SR, [[1/(x*y + k*z) for k in range(1, n + 1)]]).denominator())
print(matrix(SR, [[1/(-y) + 1/(-2*y), y/((-x + 1/2)*(-2*x - 4)), 1/(4*x - 2/3*y + 3)]]).denominator().expand())
# No factor twice where one entry has a root and another one I.
for v in [[sqrt(2)/((1 + I)*x + 1), 1/((1 + I)*x + 1)^2], [sqrt(x)/((1 + I)*x + 1), 1/((1 + I)*x + 1)^2], [1/((1 + I)*x + 1)^2, sqrt(3)/((1 + I)*x + 1), 1/(x + I)]]:
    print(matrix(SR, [v]).denominator().expand().degree(x))
# A quotient inside a quotient: an integer that can be taken out is not left in.
for v in [[-2/(4/z + 2)], [-2/(2*sqrt(2)/z + 2)], [4/(2*sqrt(2)/z + 2)], [2*I/(4/z + 2)], [2*I/(I/y + 4*I)], [-2/(4*I/z + 2)], [2/(-sqrt(2)/(2*z - 1) - 1) - 6*sqrt(2)/((2*x - 3)*(2*y - 2))]]:
    print(matrix(SR, [v]).denominator())
# With I: what the numerator has in common (an integer, or I in every term) is taken out, nothing else.
for e in [-6/(6/(2*I/(x + 1) + 2/3) + 1), 1/(4*I/z + 2*I), 4*sqrt(2)/(1/z + 8*I), sqrt(2)/(I/(x + 1) + 4*I), 2*I/(I/z + 4*I), 2/(4*I/z + 2)]:
    print(matrix(SR, [[e]]).denominator())
