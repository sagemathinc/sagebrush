# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def check(f):
    try:
        x = f()
        print(x, x.order(), x == 0, x == None, x in x.parent())
    except Exception as e:
        print(type(e).__name__)

for d in [2,3,4,5,7,8,9]:
    try:
        A = AbelianGroup([2*d])
        H = A.subgroup([A.gen(0)**2])
        for v in [1, None, "1", QQ(1)/3, QQ(1)/2, Mod(3,4), Mod(3,7), Mod(3,14),
                  GF(5)(3), Qp(7)(3), Qp(2)(3), ZZ['t'].gen(), 1.0]:
            check(lambda: H([v]))
    except Exception as e:
        print(type(e).__name__)
for L in [[],[4],[2,3],[2,3,5]]:
    try:
        A = AdditiveAbelianGroup(L,remember_generators=False)
        B = A.submodule(A.gens())
        G = AbelianGroup([2*m for m in L])
        H = G.subgroup([g**2 for g in G.gens()])
        k = len(L)
        for v in [[1]*k, (1,)*k, vector(ZZ,[1]*k), vector(QQ,[1]*k), range(k),
                  QQ['t'].gen(), QQ['t'](0), QQ['t'](1), QQ['t'](2),
                  PowerSeriesRing(QQ,'t').gen(), NumberField(ZZ['t'].gen()**2-2,'b').gen()]:
            check(lambda: A(v))
            check(lambda: B(v))
            check(lambda: H(v))
    except Exception as e:
        print(type(e).__name__)
