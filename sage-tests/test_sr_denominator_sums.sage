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
