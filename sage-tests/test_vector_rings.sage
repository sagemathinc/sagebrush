# The ring of a vector: entries converted into the ring that is asked for, or refused; polynomial and symbolic scalars.
var('x,y'); Rt = QQ['t']; t = Rt.gen(); Zt = ZZ['t']; T5 = GF(5)['t']; S = QQ['u,v']; u, v = S.gens(); F25 = GF(25, 'b')
def show(n, g):
    try: r = str(g()).replace(chr(10), ';')
    except Exception as e: r = type(e).__name__
    print(n, r)
show('change_ring', lambda: [vector([1, -2]).change_ring(T5), vector(QQ, [1, 7]).change_ring(T5), vector(Zt, [Zt.gen(), 7]).change_ring(T5), vector(Rt, [t, 2]).change_ring(SR)])
for R, w in ((Zt, vector(QQ, [1/5])), (ZZ, vector(Rt, [Rt(1/2)])), (ZZ, vector(Rt, [t])), (QQ, vector(Rt, [t, 2])), (QQ, vector([x, 2])), (QQ, vector(CC, [CC(1, 1), 2])), (QQ, vector(F25, [F25.gen(), 2])), (ZZ, vector(RR, [1.5]))):
    show('refused', lambda: w.change_ring(R)); show('refused', lambda: w.apply_map(lambda a: a, R)); show('refused', lambda: vector(R, list(w)))
show('vector(R)', lambda: [vector(T5, 2, [7, -1]), vector(Rt, 2), vector(QQ, 3, None), vector(QQ, ['1/2', None, GF(5)(3)]), vector(ZZ, [2.0, 1]), vector(QQ, [0.5, 1]), zero_vector(Rt, 2)])
for g in (lambda: vector(QQ, [t, 2]), lambda: vector(QQ, {1: x}), lambda: vector(Zt, 2, [1/2, 1]), lambda: matrix(QQ, 1, 1, x), lambda: matrix(QQ, 2, 2, pi), lambda: matrix(ZZ, 1, 1, x)): show('refused', g)
for w in (vector(Rt, [t, 2]), vector(Zt, [1, 2]), vector(S, [u, 2]), vector(Frac(Rt), [1/t, 2]), vector(T5, [1, 7]), vector(Zmod(6)['t'], [1, 7]), vector(Rt, 2), vector([1, 2]).change_ring(Rt)): show('parent', lambda: (w, w.parent(), w.base_ring(), w[1].parent()))
w = vector(Rt, [t, 2])
for g in (lambda: (w.row(), w.column()), lambda: w + w, lambda: t*w, lambda: w/2, lambda: w/t, lambda: w*w, lambda: w.pairwise_product(w), lambda: w.outer_product(w), lambda: w*matrix([[t, 1], [1, 2]]), lambda: matrix([[t, 1], [1, 2]])*w, lambda: (w == vector([t, 2]), vector([t, 2]) == w, w == vector([t, 3]), vector(Rt, [1, 2]) == vector([1, 2])), lambda: w*float(1.5), lambda: w(t=3), lambda: sum([w, w])): show('arithmetic', g)
# a polynomial is not a vector
for w in (vector([1, 2]), vector([x, 2]), vector(ZZ, []), vector(Rt, [t, 1])):
    for g in (lambda: w + t, lambda: t + w, lambda: w - t, lambda: t - w, lambda: w + Zt.gen(), lambda: w + u): show('v + p', g)
# Python's floats beside a matrix of polynomials
f = float(0.5)
for M in (matrix([[t, 2], [3, 4]]), matrix([[1/t, 2], [3, 4]])):
    for g in (lambda: M*f, lambda: f*M, lambda: M/f, lambda: M + f, lambda: M - f): show('float', lambda: len(g().list()))
    show('float', lambda: [bool(c) for c in ((M*f)[1, 1] == 2, (M*f)[0, 0] == M[0, 0]/2, (M + f)[1, 1] == 4.5, (M*complex(0, 1))[1, 1] == 4*CC(0, 1), M*True == M)])
# a fraction beside its expression
for g in (u/v, 1/u, (u + 1)/(v - 2)): show('fraction', lambda: (bool(g == SR(g)), bool(SR(g) == g), bool(g == SR(g) + 1), bool(g != SR(g))))
