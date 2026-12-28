# is_squarefree in several variables with real and complex coefficients, up to rounding; Sage 10.10 has the method
# over exact fields only (design/sage-deviations/polynomial-radicals.md).
def row(name, x, y, a):
    r = a.parent()(RR(2).sqrt())
    squares = [(x + y)^2*(x + a*y), (x + a*y)^2*(x + y), (2*x + y/2)^2*(x + a*y), (x + a*y/3)^2, (0.1*x + 2*y + 2)^2,
               (x + r*a*y)^2*(x - 1), (x + a*y + 1)^3*(x + 0.7*y), x^2*y + a*x^2, (x*y + a)^2*(x - 3*y)]
    others = [(x + y)*(x + a*y), (x + y)*(x + y + a), (x + 0.1*y)*(x + r*y)*(a*x + 3), x^2 - a, x^2 + y/10^30,
              (x + y + 1)^6 + a*x, a^2*(x + y), (x + y)*(x + y + a/10^9), x^2 + a^2*y]
    print(name, [f.is_squarefree() for f in squares], [f.is_squarefree() for f in others])
for K in (Frac(RR['s']), Frac(RDF['s']), Frac(CC['s']), Frac(RealField(100)['s']), Frac(RR['s,t']), Frac(RR['s,q']['t,v'])):
    R = K['x,y']; x, y = R.gens(); s = K(K.ring().gen(0))
    row(K.ring(), x, y, R(s))
    print([((x + y/s)^2).is_squarefree(), ((x/s + y/(s + 1))^2*(x + 1)).is_squarefree(), (x/s + y^2/(s + 1)).is_squarefree(), R(5).is_squarefree()])
for K in (RR, RDF, CC, RealField(100)):
    R = K['x,y']; x, y = R.gens()
    row(K, x, y, R(7/3))
R = RR['s']['x,y']; x, y = R.gens(); s = R(RR['s'].gen())
row(R, x, y, s); print((s^2*x).is_squarefree())
# what is known exactly
R = Frac(QQ['s'])['x,y']; x, y = R.gens(); s = R(QQ['s'].gen())
print([((x + y)^2*(x + s*y)).is_squarefree(), ((x + y)*(x + s*y)).is_squarefree(), ((x + y)*(x + (1 + 2^-40)*y)).is_squarefree()])
# high powers, many variables, infinite numbers
x, y = RR['x,y'].gens()
print(((x + y + 1)^30).is_squarefree(), ((x + y + 1)^12 + x).is_squarefree(), (x^40 - y^40).is_squarefree(), ((x + y)*(x + (1 + 2^-40)*y)).is_squarefree())
g = PolynomialRing(RR, 6, 'x').gens(); print(((sum(g) + 0.1)^2*(g[0]*g[1] - g[5])).is_squarefree(), ((sum(g) + 0.1)^3 + g[0]*g[1] - g[5]).is_squarefree())
for f in (x + RR('inf')*y, x - x):
    try: print(f.is_squarefree())
    except (ValueError, ArithmeticError) as e: print(type(e).__name__, e)
