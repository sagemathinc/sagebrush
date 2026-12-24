# The order of numbers of different fields: every two real ones are compared by their values, whatever the fields, so max, min
# and sorted find the right one. Each line of part 2 checks both directions of every pair against 200-bit values.
import operator as op, itertools
def s(f):
    try: return f()
    except Exception as e: return type(e).__name__
# 1. a quadratic field beside a cyclotomic one that contains it
a = QuadraticField(2, 'a').gen(); z = CyclotomicField(8).gen(); v = (z + 1/z)/2; u = v + 1/2
print(a > v, v > a, a < v, v < a, sorted([v, a, u]) == [v, u, a], max([v, a, u]) == a, min([a, u, v]) == v)
# 2. all pairs
x = polygen(QQ, 'x'); y = CyclotomicField(5).gen(); w = CyclotomicField(12).gen(); e = CyclotomicField(24).gen(); t = NumberField(x^3 - 2, 't', embedding=1.26).gen(); m = NumberField(x^4 - 10*x^2 + 1, 'm', embedding=3.1).gen()
b = QuadraticField(5, 'b').gen(); c = QuadraticField(3, 'c', embedding=-1).gen(); B = QuadraticField(8, 'B').gen()
R = RealField(200)
r2, r3, r5 = R(2).sqrt(), R(3).sqrt(), R(5).sqrt()
P = [('1', 1, R(1)), ('3/2', 3/2, R(3/2)), ('a', a, r2), ('a/2', a/2, r2/2), ('-a', -a, -r2), ('K(3/2)', a.parent()(3/2), R(3/2)), ('B', B, 2*r2), ('b/2', b/2, r5/2), ('c', c, -r3), ('c + 3', c + 3, 3 - r3), ('v', v, r2/2), ('u', u, r2/2 + 1/2), ('2*v', 2*v, r2), ('-v', -v, -r2/2), ('C(1)', z.parent()(1), R(1)),
     ('y', y + 1/y, (r5 - 1)/2), ('w', w + 1/w, r3), ('e', e + 1/e, (R(6).sqrt() + r2)/2), ('e3', e^3 + e^-3, r2), ('t', t, R(2)^(1/3)), ('m', m, r2 + r3), ('AA', AA(2).sqrt(), r2), ('QQbar', QQbar(3).sqrt()/2, r3/2)]
O = (op.lt, op.le, op.gt, op.ge, op.eq)
def sign(d): return 0 if abs(d) < 1e-50 else 1 if d > 0 else -1
for n, p, X in P:
    print(n, [k for k, q, Y in P if [s(lambda: bool(o(p, q))) for o in O] != [bool(o(sign(X - Y), 0)) for o in O]])
# 3. every three of them: the largest, the smallest, sorted
N = 0; V = {id(q): X for n, q, X in P}
for T in itertools.permutations([q for n, q, X in P if n in ('3/2', 'a', 'c + 3', 'u', 'y', 'w', 't')], int(3)):
    S = s(lambda: [V[id(q)] for q in (min(T), max(T), *sorted(T))])
    L = sorted(V[id(q)] for q in T); N += S == 'TypeError' or any(abs(i - j) > 1e-40 for i, j in zip(S, [L[0], L[2], *L]))
print(N)
# 4. beside real numbers of a fixed precision
for q in (v, 2*v, y + 1/y, e + 1/e, a, t):
    print([s(lambda: (bool(q < r), bool(r < q), bool(q >= r), bool(r >= q))) for r in (RR(1.2), RDF(1.5), float(0.7), RealField(100)(2), -infinity)], s(lambda: max([q, RR(0.6), 1/2]) == q))
# 5. close ones, large ones, and a field of large degree
h = CyclotomicField(17).gen(); L = [h^k + h^-k for k in range(1, 9)]; q = 6369051672525773/4503599627370496
print(sorted(L) == L[::-1], [L.index(i) for i in sorted(L[3:] + L[:3])], (2*v < q, q < 2*v, a < q, q < a), max([10^30*v, 10^30*a/2 + 1/10^30, 10^30*v - 1]) == 10^30*a/2 + 1/10^30, 10^400*v < 10^400*v + 1, 10^400*v > 10^400*u)
f = CyclotomicField(256).gen(); L = [f^k + f^-k for k in range(1, 60)]; print(sorted(L) == L[::-1], max(L[5:] + L[:5]) == L[0])
# 6. numbers that are not real: by real part, then imaginary part, for two fields; no order in one cyclotomic field, as in Sage
i = QuadraticField(-1, 'i').gen()
print([(bool(p < q), bool(q < p)) for p, q in ((z, a), (z, a/2), (i, z), (i, v), (-i, z^2), (z, e))], [(bool(p < q), bool(q < p)) for p, q in ((z, z^2), (z, z.parent()(1)), (z, z + 1), (z, z + v))], s(lambda: i < a), s(lambda: z < b))
# 7. the greatest common divisor with an algebraic number
print([s(lambda: (g.gcd(h), g.gcd(h).parent())) for g, h in ((a, AA(2)), (a, AA(0)), (a - a, AA(0)), (a - a, AA(3).sqrt()), (z, QQbar(2)), (t, AA(2)))])
