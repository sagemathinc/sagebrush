# a permutation group element meets group elements only, and an integer exponent (a list or a string was read as a
# permutation, and g^(1/2) was g^0)
def t(f):
    try: return str(f())
    except TypeError: return "TypeError"
G = SymmetricGroup(4); q = QuadraticField(2)
for g in (G([(1,2,3)]), DihedralGroup(4).gen(0), CyclicPermutationGroup(5).gen(), AlternatingGroup(4).gen(0), PSL(2,5).gen(0), G.one()):
    print(g, [t(lambda: g^k) for k in (2, int(2), -1, 0, True, 10^30, QQ(2), 1/2, 2/3, 2.0, 1.5, float(2), RDF(2.5), pi, SR(2), AA(2), q(2), "2", None, [2])])
    print([t(lambda: g*k) for k in ([1, 2], [2, 1], (1, 2), [(1, 2)], "(1,2)", [], None, vector([1, 2]), 1/2, 1.5)], [t(lambda: g/k) for k in ([2, 1], (1, 2), "(1,2)", vector([1, 2]), 1.5)])
    print([t(lambda: g < k) for k in ([2, 1], "(1,2)", 1.5)], [t(lambda: g == k) for k in ([2, 1], "(1,2)", None, 1.5)], g*g^-1 == g^0, (g*G([(1,2)])).order(), (g/G([(1,2)])).order())
# residues, NumPy integers and an integral Fraction are exponents; a truncated array or __index__ alone is not
import numpy as np, sympy
from fractions import Fraction
class K:
    __index__ = lambda self: int(2)
class R:
    def __rpow__(self, o): return "R pow"
    def __rmul__(self, o): return "R mul"
    def __rtruediv__(self, o): return "R div"
g = G([(1,2,3)]); h = CyclicPermutationGroup(5).gen()
for k in (Mod(2,5), Mod(-1,5), Zmod(6)(2), GF(5)(2), GF(5)(0), np.int64(2), np.uint8(2), np.bool_(True), np.array(int(2)), Fraction(int(2)), R()): print(g^k, h^k)
print([t(lambda: g^k) for k in (GF(25,"a")(2), Qp(5)(2), ZZ["y"](2), np.array(1.5), np.array(0.5), np.float64(2), Fraction(int(3), int(2)), K(), sympy.Integer(2))])
print(g*R(), g/R(), [t(lambda: g*k) for k in (vector([]), vector(QQ, []), vector(RR, []), vector([1, 2, 3, 4]))])
print([t(lambda: g^Mod(5, n)) for n in (7, 10^5, 10^9, 2^31 - 1, 2^31, 2^32, 10^10, 2^62, 2^63, 10^30)])
