import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    for K in [ZZ,QQ,GF(7)]:
        u,v=PolynomialRing(K,'u,v').gens()
        d=u+v
        for q in [(u**2-v**2)/d, (u*d)/(v*d), (u*d**2)/(v*d), (u-u)/d, ((u+1)*d)/((v-1)*d)]:
            print(q.numerator(),q.denominator())
    u,v=PolynomialRing(ZZ,'u,v').gens()
    print((4*u)/(6*v))
except Exception as e:
    print(type(e).__name__, str(e))
