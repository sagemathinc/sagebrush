import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    # The exact imaginary component 5/3 rounds once.
    print(binomial(CDF(3,1),3))
    # Negative scalars and subtraction from a constant reverse order.
    print((x<3)*(-2),(x<=3)/(-2),2-(x>=3))
    # A zero root has infinite valuation even in the expanded list.
    print((QQ['t'].gen()**2).newton_slopes(3))
    # Constants and signs of numerator and denominator stay as written.
    for K in [ZZ,QQ,GF(7)]:
        u,v=PolynomialRing(K,'u,v').gens()
        q=(4*u)/(-6*v)
        print(q.numerator(),q.denominator())
    # A power equal to the generator retains its mathematical order.
    z=DirichletGroup(7).gen()
    print((z**Mod(1,2)).order())
    # No finite sign classes in this infinity representation.
    show(lambda:binomial(oo,0))
except Exception as e:
    print(type(e).__name__, str(e))
