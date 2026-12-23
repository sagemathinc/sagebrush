# Fractions over approximate and symbolic coefficients, as Sage 10.10: the result of arithmetic has a monic denominator
# and no factor cancelled; a quotient of two polynomials stays as written; a zero fraction is 0/1; f + 0 is f.
def r(n, f):
    try: print(n, f())
    except Exception as e: print(n, type(e).__name__)
for R in (PolynomialRing(RR,'y'), PolynomialRing(RealField(100),'y'), PolynomialRing(SR,'y')):
    y = R.gen(); a = 1/y; b = 1/(2*y); c = y/(3*y+1); F = R.fraction_field()
    for n, f in (('1/(2y)',lambda:1/(2*y)),('R(1)/(2y)',lambda:R(1)/(2*y)),('2/(2y+2)',lambda:2/(2*y+2)),('F(1,2y)',lambda:F(1,2*y)),
            ('b+1',lambda:b+1),('1+b',lambda:1+b),('b*1',lambda:b*1),('1*b',lambda:1*b),('a/2',lambda:a/2),('(a+1)/2',lambda:(a+1)/2),
            ('b/2',lambda:b/2),('b/(1/2)',lambda:b/(1/2)),('b+b',lambda:b+b),('b+y',lambda:b+y),('1/b',lambda:1/b),('~b',lambda:~b),
            ('b^2',lambda:b^2),('b^0',lambda:b^0),('b^-2',lambda:b^-2),('c^-1',lambda:c^-1),('c+c',lambda:c+c),('c*c',lambda:c*c),
            ('c/c',lambda:c/c),('c-c',lambda:c-c),('b-c',lambda:b-c),('c+0',lambda:c+0),('c-0',lambda:c-0),('0+c',lambda:0+c),('+c',lambda:+c),
            ('sum',lambda:sum([b,c])),('prod',lambda:prod([b,c])),('c(1/y)',lambda:c(1/y)),('den',lambda:(c+1).denominator()),
            ('num',lambda:(c+1).numerator()),('eq',lambda:c+c==2*c),('F(0,y)',lambda:F(0,y)),('0/y',lambda:F(0)/y),
            ('0/y den',lambda:(F(0)/y).denominator()),('hash',lambda:hash(F(0)/y)==hash(0)),
            ('subs',lambda:(QQ['u'].gen()^2+1).subs(u=b) if R.base_ring() is not SR else None)):
        r((str(R.base_ring())[:9], str(R.base_ring())[-9:], n), f)
