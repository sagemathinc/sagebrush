import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    print([binomial(-6,k) for k in [-1,0,1,2,3,8]])
    print(binomial(10**40,2), binomial(500,499), binomial(5,8))
    print(ZZ(6).binomial(2), ZZ(-4).binomial(3), binomial(5,'2'))
    print(binomial(9/2,3), binomial(9/2,5/2), binomial(7,2.0))
    print(binomial(x,3), binomial(x,x-2), binomial(5,x))
    print(binomial(QQ['t'].gen(),3))
    print(binomial(I,2), binomial(2+I,3))
    show(lambda:binomial(GF(7)["t"].gen(),0))
    print(binomial(RealField(100)(7/2),3))
    print(binomial(RealField(170)(7/3),6), binomial(ComplexField(90)(5/2,3/4),9))
    print(binomial(CC(3,1),2), binomial(5.25,2))
    print(binomial(-oo,3), binomial(oo,2), binomial(RR('NaN'),2))
    show(lambda: binomial(6,3/2))
    show(lambda: binomial('6',2))
    show(lambda: binomial(Mod(3,7),2))
    show(lambda: binomial(RR('+infinity'),3))
    show(lambda: ZZ(6).binomial(3/2))
except Exception as e:
    print(type(e).__name__, str(e))
