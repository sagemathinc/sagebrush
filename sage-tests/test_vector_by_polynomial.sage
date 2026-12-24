# Vectors of polynomials divided by polynomials are vectors over the field of fractions: ring, equality, arithmetic.
import operator as op
def T(n, f):
    try: r = repr(f())
    except Exception as e: r = type(e).__name__
    print(n, r)
t = QQ['t'].gen(); u = ZZ['u'].gen(); w = GF(5)['w'].gen(); a = QuadraticField(2, 'a').gen(); z = QuadraticField(2, 'a')['z'].gen(); s = QQ['t'].fraction_field()(t); m = SR.var('m')
def show(v): return (v, v.base_ring(), v.parent(), [parent(c) for c in v], v == vector(list(v)), vector(list(v)) == v, v != vector(list(v)), v == 0*v, v + v == 2*v, (v + v).base_ring())
V = [("typed", vector(QQ['t'], [t, 1])), ("t", vector([t, 1])), ("half", vector([1, t, 1/2])), ("t2", vector([t^2, t])), ("zero", vector([0*t, 0])), ("u", vector([u, 2])), ("w", vector([w, 1])), ("z", vector([z, a]))]
for n, v in V:
    x = {"u": u, "w": w, "z": z}.get(n, t); F = x.parent().fraction_field()
    for k, d in [("x", x), ("x+1", x + 1), ("x^2", x^2), ("constant", 2 + 0*x) if n != "u" else ("2x", 2*x), ("fraction", F(x)), ("1/x", 1/F(x)), ("0", 0*x)]:
        T((n, k, "/"), lambda: show(v/d)); T((n, k, "*"), lambda: show(v*(1/d))); T((n, k, "left"), lambda: show((1/d)*v)); T((n, k, "/="), lambda: show(op.itruediv(copy(v), d)))
        T((n, k, "=="), lambda: (v/d == (1/d)*v, (v/d)*d == v, v == (v/d)*d, v/d == v, v/d - v/d == 0*v)); T((n, k, "dot"), lambda: ((v/d)*v, parent((v/d)*v), v*(v/d), (v/d).dot_product(v)))
W = [vector([t, 1])/t, vector([t, 1]), vector([1, 2])/t, vector([1/t, 1]), vector([1, 2]), vector(QQ, [1, 1/2]), vector(QQ['t'], [t, 1])/t, vector([t, 1/2])*(1/t), vector([m, 1]), vector([t, m])]
M = [matrix([[t, 1], [1, t]]), matrix([[t, 1], [1, t]])*(1/t), matrix([[1, 2], [3, 4]]), matrix(QQ, [[1, 1/2], [0, 1]]), matrix([[m, 1], [1, 0]])]
for i in (0, 2, 6, 7):
    v = W[i]
    for j, A in enumerate(M): T((i, j, "matrix"), lambda: (A*v, v*A))
    for j, x in enumerate(W): T((i, j, "vectors"), lambda: (v + x, v - x, x - v, v*x, x*v, v.dot_product(x), v.pairwise_product(x), v == x, x == v, v in [x]))
    T((i, "scalars"), lambda: (-v, 3*v, v/2, 2*v/3, v*(1/2), 0*v, v*m, v/m, v/m*m == v)); T((i, "other"), lambda: (sum([v, v]), v.list(), v.denominator(), v.subs(t=2), v.apply_map(lambda x: x^2), v.dict(), v.change_ring(SR)))
