# The order of intervals and balls with each other and with elements of AA, QQbar and number fields, in both orders: certain
# comparisons, a real algebraic number by its value, complex intervals by real parts, then by imaginary ones; max and min.
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
import operator as op
def of(f):
    try: return str(f())
    except Exception as e: return type(e).__name__
R.<x> = QQ[]
K.<a> = NumberField(x^2 - 2, embedding=1.4); L.<b> = NumberField(x^2 - 2); M.<i> = QuadraticField(-1); P.<c> = NumberField(x^3 - 2, embedding=1.26)
enc = [('RIF(pi)', RIF(pi)), ('RIF(1, 2)', RIF(1, 2)), ('RIF(2)', RIF(2)), ('RIF100(pi)', RealIntervalField(100)(pi)), ('RIF30(1, 2)', RealIntervalField(30)(1, 2)),
       ('RBF(3)', RBF(3)), ('RBF(1.5, 0.5)', RBF(1.5, 0.5)), ('RB100(2)', RealBallField(100)(2)), ('CIF(2)', CIF(2)), ('CIF(1, 1)', CIF(1, 1)), ('CBF(2)', CBF(2)), ('CBF(1, 1)', CBF(1, 1))]
alg = [('QQbar(2).sqrt()', QQbar(2).sqrt()), ('QQbar(2)', QQbar(2)), ('AA(2).sqrt()', AA(2).sqrt()), ('AA(2)', AA(2)), ('QQbar(-1).sqrt()', QQbar(-1).sqrt()), ('1 + I in QQbar', QQbar(1 + I)),
       ('a in K', a), ('K(2)', K(2)), ('b in L', b), ('L(2)', L(2)), ('i in M', i), ('M(2)', M(2)), ('c in P', c)]
for n, e in enc:
    for m, y in alg:
        r = [of(lambda: f(e, y)) for f in (op.lt, op.gt, op.le, op.ge, op.eq, op.ne)]
        s = [of(lambda: f(y, e)) for f in (op.lt, op.gt, op.le, op.ge, op.eq, op.ne)]
        print(n, '~', m, ' '.join(r), '|', ' '.join(s), '|', of(lambda: max(e, y)), of(lambda: min(e, y)), of(lambda: max(y, e)), of(lambda: min(y, e)))
# complex and real intervals, balls and numbers in pairs
T, U = RIF(1, 2), RIF(2, 3)
S = [CIF(1, 1), CIF(1, 2), CIF(1, T), CIF(1, U), CIF(2, 1), CIF(T, 1), CIF(T, 2), CIF(U, 0), CIF(T, 0), CIF(3, T), CIF(2), T, U, RIF(1), RIF(3), ComplexIntervalField(100)(1, 2), CBF(1, 1), RBF(2), RBF(1.5, 0.5), 1, 2, 3/2, QQbar(3).sqrt(), RIF(-infinity, 1), CIF(RIF(1, infinity), 1)]
for x in S:
    for y in S:
        print(x, y, ' '.join(of(lambda: f(x, y)) for f in (op.lt, op.gt, op.le, op.ge, op.eq, op.ne)))
print(of(lambda: sorted([CIF(2, 1), CIF(1, 3), CIF(1, 2), RIF(0), QQbar(2).sqrt(), 1/2])), max(CIF(1, 2), CIF(2, 1)), sorted([RIF(pi), QQbar(2).sqrt(), QQbar(-1).sqrt()]))
