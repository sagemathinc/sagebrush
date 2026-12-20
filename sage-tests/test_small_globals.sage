# Sage 10.10. Keep errors on their own rows so that later probes still run.
def error(f):
    try:
        print(f())
    except Exception as exc:
        print(type(exc).__name__, str(exc))

items = [(4, [5, 6]), [7], 8]
print(flatten(items, max_level=1), flatten(items))
print(flatten([[4], (5, 6)], ltypes=tuple), flatten([[1]], max_level=0))
print(add(i^2 for i in range(5)), mul([2, 3, 4], 5), reduce(lambda a, b: a-b, [2, 3], 10))
print(add([]), mul([]), compose(lambda a: a+1, lambda a: 3*a)(4))
it = iter([4, 7, 9])
print(exists(it, is_odd), next(it), exists([], is_odd))
print(is_odd(-5), is_odd(2/3), is_odd(Mod(3, 8)), odd_part(0), odd_part(-48), prime_to_m_part(-756, 6))
print(ZZ(120).odd_part(), ZZ(36).prime_to_m_part(2), prime_to_m_part(-8, 0))
error(lambda: is_odd(Mod(3, 7)))
error(lambda: prime_to_m_part(0, 3))
error(lambda: odd_part(3/4))
print(rational_reconstruction(26, 101), Mod(26, 101).rational_reconstruction(), Mod(7, 13).rational_reconstruction())
error(lambda: rational_reconstruction(5, -12))
error(lambda: Mod(5, 12).rational_reconstruction())
print(charpoly(matrix(ZZ, [[1, 3], [2, 4]]), 'z'))
error(lambda: charpoly(2))
print(objgen(QQ['w']), gen(QQ['w'])^2)
print(log2, float(log2), RR(log2), RealField(120)(log2))
q = (1-log2)/(1+log2)
print(q, RealField(120)(q), log(2))

v = Sequence([3, 5/7])
print(v, type(v), type(v[0]), v.universe(), v.is_immutable(), isinstance(v, list))
v[1] = ZZ(4)
v.append(5)
print(list(v), parent(v[1]), parent(v[2]))
v.set_immutable()
print(v.is_immutable(), v[:].is_immutable(), v[:].universe())
error(lambda: v.__setitem__(0, 3))
error(lambda: v.append(2))
print(Sequence([3, 4]).universe(), Sequence([]).universe(), Sequence([3, 'x']).universe())
print(Sequence([1, 3.5]).universe(), Sequence([2], QQ, immutable=True).is_immutable())
print(Sequence([2/3, pi]).universe(), Sequence([1, 2/3], check=False)[0].parent())
B = basis(QQ^2)
print(type(B), B.universe(), B.is_immutable(), list(B))
print(basis(QQ^0).universe(), basis(GF(5)^2).universe())
print(latex(Sequence([1, 2/3])), latex(basis(QQ^2)))

# Conversions must preserve the input, including the modulus.
from decimal import Decimal
error(lambda: rational_reconstruction(Decimal(".5"), 2))
error(lambda: rational_reconstruction(1, Decimal("2.9")))
class Truncates:
    def __int__(self):
        return int(1)
error(lambda: rational_reconstruction(Truncates(), 2))
error(lambda: rational_reconstruction(1/2, 2))
print(rational_reconstruction(GF(4)(1), 2), rational_reconstruction(GF(9)(2), 11))
error(lambda: rational_reconstruction(GF(4).gen(), 2))
print(rational_reconstruction(RIF(1), 2), rational_reconstruction(1, RIF(2)))
error(lambda: rational_reconstruction(RIF(1, 2), 2))
error(lambda: rational_reconstruction(RIF(1/2), 2))
P = ZZ['x', 'y']
print(rational_reconstruction(P(1), 2), rational_reconstruction(1, P(2)))
error(lambda: rational_reconstruction(P.gen(), 2))
error(lambda: rational_reconstruction(ZZ['t'].gen(), 2))
error(lambda: rational_reconstruction(QQ['x', 'y'](1/2), 2))
print(rational_reconstruction(GF(5)['t'](2), 11), rational_reconstruction(RR['t'](1), 2))
print(ZZ(1).rational_reconstruction(2), rational_reconstruction(1, QQ(2)))
error(lambda: ZZ(1).rational_reconstruction(QQ(2)))
error(lambda: ZZ(1).rational_reconstruction(RR(2)))
error(lambda: rational_reconstruction(2, -5))

K = matrix([[0]]).right_kernel()
print(K.basis().universe() == K, K.basis().is_immutable(), (QQ^1).basis().universe() == QQ^1)
error(lambda: K.basis().pop())
error(lambda: K.basis().append(0))
print((12).odd_part(), (12).prime_to_m_part(2))
print(ZZ.gen(), ZZ.objgen(), ZZ.gen(n=0))
error(lambda: ZZ.gen(1))
print(GF(2).gen(), Zmod(4).gen(), GF(3).objgen())
error(lambda: GF(2).gen(1))
error(lambda: GF(7).gen(-1))
error(lambda: Zmod(4).gen(1))

print(matrix(Zmod(4), 3, {(1, 0): 2}).charpoly())
A = matrix(Zmod(6), [[2, 3, 1], [2, 0, 4], [3, 5, 2]])
print(charpoly(A, 't'), A.charpoly().base_ring())
error(lambda: matrix([[1, 2]]).charpoly())
error(lambda: charpoly(matrix(QQ, 1, 2)))
print(I.charpoly(), charpoly(I, 't'), I.charpoly().parent())
print((1/2 + I/3).charpoly('w'), hasattr(var('u'), 'charpoly'))
from fractions import Fraction
error(lambda: rational_reconstruction(Fraction(int(1), int(1)), 2))
error(lambda: GF(2).gen(n=1))
error(lambda: Zmod(4).gen(i=1))
error(lambda: matrix(GF(2), 1, 2).charpoly())
error(lambda: matrix(GF(9), 1, 2).charpoly())
error(lambda: matrix(Zmod(4), 1, 2).charpoly())
error(lambda: matrix(Zmod(2^64), 1, 2).charpoly())
Q = QQ['x', 'y']
print(Q.has_coerce_map_from(ZZ), Q.coerce(ZZ(2)))

# Symbolic numbers retain the exact conversion rules of their values.
a = SR(RR(2))
print(Integer(a), ZZ(a), QQ((a, 3)), catalan_number(a))
print(Integer(SR(RDF(2))), Integer(SR(RealField(120)(2)^60 + 1)))
error(lambda: Integer(SR(RR(1.5))))
error(lambda: QQ((SR(RR(1.5)), 3)))
error(lambda: catalan_number(SR(RR(1.5))))
error(lambda: rational_reconstruction(RR(1.5), ZZ(2)))
# The CLI represents ZZ elements by int. Where the types are distinct,
# the method must reject a Python int even when the global accepts it.
def typed_modulus():
    try:
        result = ZZ(1).rational_reconstruction(int(2))
    except TypeError as exc:
        return str(exc) == "Argument 'm' has incorrect type (expected sage.rings.integer.Integer, got int)"
    return type(ZZ(2)) is int and result == ZZ(1)
print(typed_modulus())

# A Gaussian rational keeps its degree even if it simplifies to a real.
print(hasattr(I, 'charpoly'), hasattr(SR(I), 'charpoly'), hasattr(SR(0) + I, 'charpoly'))
error(lambda: charpoly(SR(I)))
print(charpoly(I^2), charpoly(I-I), charpoly(I/I), charpoly(-I))
print((I + 1/2 - I).charpoly(var='t'), (1 + I).conjugate().charpoly())
print(I.real().charpoly(), I.imag().charpoly(), I.charpoly(algorithm='matrix'))
error(lambda: I.charpoly(bits=10))

# Both the sequence and its entries are immutable. A copy is writable.
from copy import copy
for R in [QQ, ZZ, GF(5), GF(4)]:
    B = matrix(R, [[1, 0, 0]]).right_kernel().basis()
    print(B[0].base_ring(), B[0].parent() == B.universe(), B[0].is_immutable())
    error(lambda: B[0].__setitem__(0, 1))
    w = copy(B[0])
    w[0] = R(1)
    print(tuple(w), tuple(B[0]), w.parent() == B.universe(), w.is_immutable())
print((QQ^2).basis()[0].is_immutable(), (GF(5)^2).basis()[0].is_immutable())

for a in [GF(4)(1), RIF(2)]:
    print(Integer(a), ZZ(a), QQ((a, 3)), QQ((1, a)))
error(lambda: Integer(GF(4).gen()))
error(lambda: QQ((RIF(1, 2), 3)))
f = Fraction(int(2), int(1))
error(lambda: ZZ(12).prime_to_m_part(f))
error(lambda: Integer(f))
error(lambda: QQ((f, 3)))
print(ZZ(12).prime_to_m_part(QQ(2)))
error(lambda: rational_reconstruction(RR['t'].gen(), 11))
error(lambda: rational_reconstruction(GF(4)['t'].gen(), 11))
error(lambda: rational_reconstruction(GF(5)['t'].gen(), 11))
print(GF(4).gen(n=0), GF(9).gen(n=0))
error(lambda: GF(4).gen(n=1))
print(Integer(RR['t'](2)), QQ((GF(4)['t'](1), 3)))
error(lambda: Integer(GF(5)['t'].gen()))
error(lambda: ZZ(12).prime_to_m_part(ZZ['t'].gen()))
error(lambda: Integer(ZZ['x', 'y'].gen()))
class Lift:
    def _integer_(self, ring):
        return ring(2)
class InexactLift:
    def _integer_(self, ring):
        return float(1.5)
print(Integer(Lift()), ZZ(Lift()), QQ((Lift(), 3)))
error(lambda: Integer(InexactLift()))
error(lambda: ZZ(InexactLift()))
