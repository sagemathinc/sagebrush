# Rings and coercion (audit B1399): conversions, base changes, mixed arithmetic and comparisons, as Sage 10.10
import numpy as np
def t(f):
    try:
        r = f()
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(r)
class N(int):
    def __int__(self):
        return int(4)
t(lambda: (ZZ(N(3)), parent(ZZ(N(3)))))
t(lambda: (QQ(N(3)), parent(QQ(N(3)))))
t(lambda: ZZ(N(-7)) + 1)
R = ZZ['x']
t(lambda: parent(matrix(ZZ, [[1]]).change_ring(R)[0, 0]) is R)
t(lambda: parent(matrix(ZZ, [[1, 2], [3, 4]]).change_ring(QQ['y'])[1, 1]))
t(lambda: matrix(QQ, [[1/2]]).change_ring(R))
t(lambda: (lambda s: (s, parent(s)))(GF(2)['x'].gen() + Zmod(4)['x,y'].gen()))
t(lambda: (lambda s: (s, parent(s)))(Zmod(4)['x,y'].gen() + GF(2)['x'].gen()))
t(lambda: (lambda c: (c, parent(c), c.degree()))(RR['x'](1)(QQ['x'].gen())))
t(lambda: (parent(RR(1).exact_rational()), parent(RealField(5)(1).exact_rational())))
t(lambda: (RR(3/2).exact_rational(), RealField(5)(-4).exact_rational()))
t(lambda: (GF(7)(0) == float(0), float(0) == GF(7)(0), GF(7)(3) == 3.0, GF(7)(3) == 10.0))
t(lambda: bool(QQ(1/3) == np.float32(1/3)))
t(lambda: Zmod(4)['x'].gen() / Zmod(4)['x'].gen())
t(lambda: (ZZ['x']({1: 1}), QQ['x']({1: 1, 3: 2/3})))
t(lambda: ZZ['x'].base_extend(QQ))
t(lambda: QQ['x'].base_extend(GF(7)))
t(lambda: matrix(QQ, [[1/2]]).change_ring(GF(7)).base_ring())
t(lambda: matrix(QQ, [[1/7]]).change_ring(GF(7)))
t(lambda: (lambda p: (p, parent(p)))((GF(7)['x,y'].gen() + 2).change_ring(QQ)))
t(lambda: GF(7)(3)**RR('1.5'))
t(lambda: GF(7)(3)**RR('2'))
t(lambda: QQ(2**1024) + float('-inf'))
t(lambda: QQ(2**1024) + float('inf'))
t(lambda: (QQ(1)/3 == 1.0/3, 1.0/3 == QQ(1)/3, QQ(1)/3 < 1.0/3, QQ(1)/3 != 1.0/3, QQ(1)/3 == RDF(1/3), QQ(1)/3 == RealField(100)(1)/3))
t(lambda: (lambda s: (s, parent(s)))(GF(5)['x'].gen() + ZZ['x'].gen()))
t(lambda: (lambda s: (s, parent(s)))(ZZ['x'].gen() + GF(5)['x'].gen()))
t(lambda: (lambda s: (s, parent(s)))(GF(5)['x'].gen() - ZZ['x'](7)))
t(lambda: (lambda s: (s, parent(s)))(Zmod(6)['x'].gen() + GF(3)['x'].gen()))
t(lambda: (lambda s: (s, parent(s)))(GF(3)['x'].gen() + Zmod(6)['x'].gen()))
t(lambda: (lambda s: (s, parent(s)))(Zmod(6)['x'](4) * GF(3)['x'].gen()))
a6 = Zmod(6)['x'].gen(); b3 = GF(3)['x'].gen()
t(lambda: (lambda r: (r, parent(r)))((a6^2 - 1).gcd(b3 - 1)))
t(lambda: (lambda r: (r, parent(r)))((b3^2 - 1).gcd(a6 - 1)))
t(lambda: (a6^2 - 1).quo_rem(b3 - 1))
t(lambda: (lambda r: (r, parent(r)))((a6^2 + 1) % (b3 + 2)))
t(lambda: (lambda r: (r, parent(r)))((a6^2 + 1) // (b3 + 2)))
t(lambda: ((a6 - 1).divides(b3^2 - 1), (b3 - 1).divides(a6^2 - 1)))
t(lambda: (lambda r: (r, parent(r)))((a6^2 - 1).lcm(b3 - 1)))
t(lambda: (a6^2 - 1).xgcd(b3 - 1))
t(lambda: (lambda r: (r, parent(r)))(pow(a6, 3, b3 + 1)))
t(lambda: (lambda r: (r, parent(r)))((a6^2 - 1) / (b3 - 1)))
# the train review (audit B1399): change_ring's Zmod only for small dense matrices, mixed modular equality and
# arithmetic, zero and nonfinite exponents, dictionaries, entries into GF(7)['t'], RR['x'] at other polynomials,
# rational against real comparisons
def k(f):
    try:
        f()
        return "no error"
    except Exception as e:
        return type(e).__name__
t(lambda: matrix(QQ, [[QQ(1)/2]]).change_ring(GF(2147483659)).base_ring())
t(lambda: matrix(QQ, [[QQ(1)/2]], sparse=True).change_ring(GF(7)).base_ring())
t(lambda: matrix(QQ, [[QQ(1)/2]]).change_ring(GF(7)).base_ring())
t(lambda: (Zmod(6)['x,y'].gen() == GF(3)['x'].gen(), GF(3)['x'].gen() == Zmod(6)['x,y'].gen()))
t(lambda: (Zmod(6)['x'].gen() == GF(3)(2), GF(3)(2) == Zmod(6)['x'].gen()))
t(lambda: k(lambda: Zmod(4)['x'].gen() / ZZ(0)))
t(lambda: (k(lambda: GF(7)(3)**float('inf')), k(lambda: GF(7)(3)**float('nan'))))
u6, v3 = Zmod(6)['x,y'].gen(), GF(3)['x,y'].gen()
t(lambda: (u6 // v3, parent(u6 // v3), u6 % v3, parent(u6 % v3)))
x6 = Zmod(6)['x'].gen()
t(lambda: (x6 + GF(3)(2), parent(x6 + GF(3)(2)), x6 / GF(3)(2), parent(x6 / GF(3)(2))))
t(lambda: (parent(Zmod(3)['x'].gen() + GF(3)['x'].gen()), parent(GF(3)['x'].gen() + Zmod(3)['x'].gen())))
t(lambda: (lambda r: (r, parent(r)))(Zmod(6)['y,x'].gen() + GF(3)['x,y'].gen()))
t(lambda: (k(lambda: pow(x6, QQ(1)/2, GF(3)['x'].gen() + 1)), k(lambda: GF(4,'a').gen()**(QQ(3)/2))))
t(lambda: (QQ['x']({1.1: 2, 1.9: 3}), ZZ['x']({1: '2'}), k(lambda: ZZ['x']({1: 1.5}))))
t(lambda: (lambda e: (e, parent(e)))(matrix(QQ, [[QQ(1)/2]]).change_ring(GF(7)['t'])[0,0]))
t(lambda: k(lambda: matrix(QQ, [[QQ(1)/7]]).change_ring(GF(7)['t'])))
t(lambda: (k(lambda: RR['x'](1)(GF(7)['u,v'].gen())), parent(RR['x'](1)(QQ['u,v'].gen()))))
q3 = QQ(1)/3
t(lambda: (q3 == RealField(100)(1)/3, RealField(100)(1)/3 == q3, q3 == RealField(20)(1)/3, RealField(20)(1)/3 == q3))
print("end")
