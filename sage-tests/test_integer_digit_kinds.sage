# Integer(digits, base), the harder cases: what is a digit, a base and a list of digits, as Sage has it.
import numpy as np
from collections import namedtuple
R.<t> = ZZ[]
class L(list):
    pass
class LI(list):
    def __int__(self):
        return 77
class MN(list):
    __module__ = None
class A:
    def __init__(self, r):
        self.r = r
    def _integer_(self, *a):
        return self.r
NT = namedtuple("NT", "a b")
def show(label, f):
    try:
        print(label, "->", f(), flush=True)
    except Exception as e:
        print(label, "->", type(e).__name__, flush=True)
show(r'''ZZ([pi,1], 10)''', lambda: ZZ([pi,1], 10))
show(r'''ZZ([sqrt(2),1], 10)''', lambda: ZZ([sqrt(2),1], 10))
show(r'''ZZ([sin(1),1], 10)''', lambda: ZZ([sin(1),1], 10))
show(r'''ZZ([SR(3),1], 10)''', lambda: ZZ([SR(3),1], 10))
show(r'''ZZ([1,2], pi)''', lambda: ZZ([1,2], pi))
show(r'''ZZ([1,1], e)''', lambda: ZZ([1,1], e))
show(r'''ZZ([1,1], sqrt(5))''', lambda: ZZ([1,1], sqrt(5)))
show(r'''ZZ([1,2], SR(10))''', lambda: ZZ([1,2], SR(10)))
show(r'''ZZ([1,2], oo)''', lambda: ZZ([1,2], oo))
show(r'''ZZ([1,2], -oo)''', lambda: ZZ([1,2], -oo))
show(r'''ZZ([oo,1], 10)''', lambda: ZZ([oo,1], 10))
show(r'''ZZ([1,2], "10")''', lambda: ZZ([1,2], "10"))
show(r'''ZZ([1,2], b"10")''', lambda: ZZ([1,2], b"10"))
show(r'''ZZ([], "10")''', lambda: ZZ([], "10"))
show(r'''ZZ([1,2], None)''', lambda: ZZ([1,2], None))
show(r'''ZZ([1,2], True)''', lambda: ZZ([1,2], True))
show(r'''ZZ([1,2], 10.5)''', lambda: ZZ([1,2], 10.5))
show(r'''ZZ([1,2], 21/2)''', lambda: ZZ([1,2], 21/2))
show(r'''ZZ([1,2], 20/2)''', lambda: ZZ([1,2], 20/2))
show(r'''ZZ([np.array(3),1], 10)''', lambda: ZZ([np.array(3),1], 10))
show(r'''ZZ([1,1], np.array(3))''', lambda: ZZ([1,1], np.array(3)))
show(r'''ZZ([np.int64(3),1], 10)''', lambda: ZZ([np.int64(3),1], 10))
show(r'''ZZ([1,1], np.int64(3))''', lambda: ZZ([1,1], np.int64(3)))
show(r'''ZZ([R(3),1], 10)''', lambda: ZZ([R(3),1], 10))
show(r'''ZZ([t,1], 10)''', lambda: ZZ([t,1], 10))
show(r'''ZZ([1,2], R(10))''', lambda: ZZ([1,2], R(10)))
show(r'''ZZ([Qp(5)(3),1], 10)''', lambda: ZZ([Qp(5)(3),1], 10))
show(r'''ZZ([1,2], Qp(5)(10))''', lambda: ZZ([1,2], Qp(5)(10)))
show(r'''ZZ([1,2], base=10)''', lambda: ZZ([1,2], base=10))
show(r'''ZZ("12", base=5)''', lambda: ZZ("12", base=5))
show(r'''ZZ(vector([1,2]), 10)''', lambda: ZZ(vector([1,2]), 10))
show(r'''Integer(vector([1,2]), 10)''', lambda: Integer(vector([1,2]), 10))
show(r'''ZZ(vector(QQ,[1,2]), 10)''', lambda: ZZ(vector(QQ,[1,2]), 10))
show(r'''ZZ(matrix([[1,2],[3,4]])[0], 10)''', lambda: ZZ(matrix([[1,2],[3,4]])[0], 10))
show(r'''ZZ(matrix([[1,2],[3,4]]).row(0), 10)''', lambda: ZZ(matrix([[1,2],[3,4]]).row(0), 10))
show(r'''ZZ(vector([]), 10)''', lambda: ZZ(vector([]), 10))
show(r'''ZZ(factor(1), 10)''', lambda: ZZ(factor(1), 10))
show(r'''ZZ(factor(-1), 10)''', lambda: ZZ(factor(-1), 10))
show(r'''ZZ(continued_fraction(17/5), 10)''', lambda: ZZ(continued_fraction(17/5), 10))
show(r'''ZZ(L([1,2]), 10)''', lambda: ZZ(L([1,2]), 10))
show(r'''ZZ(NT(1,2), 10)''', lambda: ZZ(NT(1,2), 10))
show(r'''ZZ(LI([1,2]))''', lambda: ZZ(LI([1,2])))
show(r'''Integer(LI([1,2]))''', lambda: Integer(LI([1,2])))
show(r'''ZZ([1+I,1], 10)''', lambda: ZZ([1+I,1], 10))
show(r'''ZZ([CC(3),1], 10)''', lambda: ZZ([CC(3),1], 10))
show(r'''ZZ([AA(3),1], 10)''', lambda: ZZ([AA(3),1], 10))
show(r'''ZZ([QQbar(2).sqrt(),1], 10)''', lambda: ZZ([QQbar(2).sqrt(),1], 10))
show(r'''ZZ([GF(5)(3),1], GF(7)(3))''', lambda: ZZ([GF(5)(3),1], GF(7)(3)))
show(r'''ZZ([Mod(3,10),1], 10)''', lambda: ZZ([Mod(3,10),1], 10))
show(r'''ZZ([1,2,3], 2^200)''', lambda: ZZ([1,2,3], 2^200))
show(r'''ZZ([RR(3.5),1], 10)''', lambda: ZZ([RR(3.5),1], 10))
show(r'''ZZ([RealField(100)(3),1], 10)''', lambda: ZZ([RealField(100)(3),1], 10))
show(r'''ZZ((x for x in [1,2]), 10)''', lambda: ZZ((x for x in [1,2]), 10))
show(r'''ZZ({1,2}, 10)''', lambda: ZZ({1,2}, 10))
show(r'''ZZ(SymmetricGroup(3).domain(), 10)''', lambda: ZZ(SymmetricGroup(3).domain(), 10))
show(r'''ZZ([float('inf'),1], 10)''', lambda: ZZ([float('inf'),1], 10))
show(r'''ZZ([1,2], float('inf'))''', lambda: ZZ([1,2], float('inf')))
show(r'''ZZ([1,2], float('nan'))''', lambda: ZZ([1,2], float('nan')))
show(r'''ZZ([RR('inf'),1], 10)''', lambda: ZZ([RR('inf'),1], 10))
show(r'''ZZ(MN([1,2]), 10)''', lambda: ZZ(MN([1,2]), 10))
show(r'''ZZ([A(1/2),1], 10)''', lambda: ZZ([A(1/2),1], 10))
show(r'''ZZ([1,2], A(5/2))''', lambda: ZZ([1,2], A(5/2)))
show(r'''ZZ([1,2], t)''', lambda: ZZ([1,2], t))
show(r'''ZZ([1,2], CC(2,1))''', lambda: ZZ([1,2], CC(2,1)))
show(r'''ZZ([1,2], matrix([[2]]))''', lambda: ZZ([1,2], matrix([[2]])))
