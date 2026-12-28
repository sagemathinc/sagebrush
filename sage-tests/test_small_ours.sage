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
    # A constant is positive when its sign is proven.
    for c in (zeta(3),erf(1),Ei(1),beta(1/2,1/3),sin(1),sqrt(2)-1,pi-3):
        print(c,c.is_positive())
    show(lambda:gamma(-pi).is_positive())
    show(lambda:(exp(I)+exp(-I)).is_positive())
    show(lambda:function('f')(1).is_positive())
    # A float decides the direction by its exact value and stays a float.
    print((x<3)*(-2.5),2.5-(x<3),(x>=3)*(2.5-pi))
    # Added terms that are never real, and factors of unknown sign.
    for f in (lambda:(x<3)+I,lambda:(x<3)-sqrt(-2),lambda:(x<3)*exp(x),lambda:(x<3)/log(x),lambda:(x>RDF(1e-200))*RDF(1e-200)):
        show(f)
    # No finite sign classes in this infinity representation.
    show(lambda:binomial(oo,0))
except Exception as e:
    print(type(e).__name__, str(e))
