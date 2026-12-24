# An element of a finite field or Z/n with a matrix or vector over ZZ, QQ or RR: over ZZ every
# operation is over the element's ring, over QQ only a product or a quotient by it, over a field;
# RR takes no residue.
import operator as o
k9.<c> = GF(9)
x = SR.var('x')
S = [('GF(11)(3)', GF(11)(3)), ('GF(11)(0)', GF(11)(0)), ('c', c), ('Zmod(9)(2)', Zmod(9)(2)), ('Zmod(6)(5)', Zmod(6)(5)), ('GF(p)(5)', GF(next_prime(2^70))(5))]
M = [('ZZ', matrix(2, [1, 2, 3, 4])), ('QQ', matrix(QQ, 2, [1/2, 2, 3, 4])), ('QQ/11', matrix(QQ, 2, [1/11, 1/3, 1/2, 1])), ('2x3', matrix(2, 3, range(6))),
     ('singular', matrix(2, [1, 2, 2, 4])), ('0x0', matrix(ZZ, 0, 0, [])), ('RR', matrix(RR, 2, [1, 2, 3, 4])), ('RDF', matrix(RDF, 2, [1, 2, 3, 4])),
     ('vZZ', vector([1, 2])), ('vQQ', vector(QQ, [1/2, 3])), ('vempty', vector(ZZ, [])), ('vRR', vector(RR, [1, 2]))]
for sn, s in S:
    for mn, m in M:
        for A, B, left in ((s, m, True), (m, s, False)):
            for op in ('add', 'sub', 'mul', 'truediv', 'eq'):
                if op == 'truediv' and not left and mn in ('2x3',) and not s.parent().is_field():
                    continue  # (a RuntimeError of Sage's)
                try:
                    r = getattr(o, op)(A, B)
                    print(sn, mn, left, op, str(r).replace('\n', ';'), '|', str(parent(r)).replace('\n', ';'))
                except (TypeError, ZeroDivisionError, ValueError, ArithmeticError):
                    print(sn, mn, left, op, 'refused')
N = GF(11)(3)*matrix(2, [1, 2, 3, 4])
print(N.det(), N.rank(), N.charpoly('t'), N == matrix(GF(11), 2, [3, 6, 9, 1]), N^-1)
v = vector([1, 2, 3])*GF(5)(2)
print(v*v, v.parent(), v == vector(GF(5), [2, 4, 1]), sum(v))
K = NumberField(polygen(QQ, 'x')^2 + 5, 'a')
for F in (K.prime_above(11).residue_field(), K.prime_above(3).residue_field()):
    for m in (matrix(2, [1, 2, 3, 4]), matrix(QQ, 1, [2]), vector([1, 2]), vector(QQ, [1/2, 3])):
        for f in (lambda: F(2)*m, lambda: m*F(2), lambda: m/F(2), lambda: m + F(2)):
            try:
                print(f())
            except TypeError:
                print('refused')
# (quotients over Z/n: X with X*c = M, or X*M = c, where one exists, 2/2 = 1 over Z/4; the only solution, or checked)
for n, c, L in ((4, 2, [[2]]), (4, 2, [[1]]), (6, 2, [[4]]), (6, 4, [[2, 0], [0, 4]]), (9, 3, [[3]]), (9, 3, [[1, 2], [3, 4]]), (6, 5, [[1, 2], [3, 4]]), (8, 6, [[2, 4], [6, 8]])):
    m = matrix(ZZ, L); d = Zmod(n)(c); C = d*identity_matrix(m.nrows())
    for f, A, B in ((lambda: m/d, C, m), (lambda: d/m, m, C)):
        try:
            q = f()
            print(n, c, L, q*A == B.change_ring(Zmod(n)), q.base_ring())
        except (ValueError, ZeroDivisionError) as e:
            print(n, c, L, type(e).__name__)
class Item:
    parent = None
    __rmul__ = lambda self, m: 42
print([matrix(R, [[1]])*Item() for R in (RR, RDF, CC, CDF)])
