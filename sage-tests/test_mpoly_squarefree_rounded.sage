# is_squarefree in several variables with real and complex coefficients, up to rounding; Sage 10.10 has the method
# over exact fields only (design/sage-deviations/polynomial-radicals.md).
def value(f):
    try: return f.is_squarefree()
    except NotImplementedError as e: return "refused"
def row(name, x, y, a):
    r = a.parent()(RR(2).sqrt())
    squares = [(x + y)^2*(x + a*y), (x + a*y)^2*(x + y), (2*x + y/2)^2*(x + a*y), (x + a*y/3)^2, (0.1*x + 2*y + 2)^2,
               (x + r*y)^2, (x + a*y + 1)^3*(x + 0.7*y), x^2*y + a*x^2, (x*y + a)^2*(x - 3*y)]
    others = [(x + y)*(x + a*y), (x + y)*(x + y + a), (x + 0.1*y)*(x + r*y)*(a*x + 3), x^2 - a, x^2 + y/10^30,
              (x + y + 1)^6 + a*x, a^2*(x + y), (x + y)*(x + y + a/10^9), x^2 + a^2*y]
    print(name, [value(f) for f in squares], [value(f) for f in others])
for K in (Frac(RR['s']), Frac(RDF['s']), Frac(CC['s']), Frac(RealField(100)['s']), Frac(RR['s,t']), Frac(RR['s,q']['t,v'])):
    R = K['x,y']; x, y = R.gens(); s = K(K.ring().gen(0))
    row(K.ring(), x, y, R(s))
    print([value((x + y/s)^2), value((x/s + y/(s + 1))^2*(x + 1)), value(x/s + y^2/(s + 1)), value(R(5))])
for K in (RR, RDF, CC, RealField(100)):
    R = K['x,y']; x, y = R.gens()
    row(K, x, y, R(7/3))
R = RR['s']['x,y']; x, y = R.gens(); s = R(RR['s'].gen())
row(R, x, y, s); print(value(s^2*x))
# what is known exactly
R = Frac(QQ['s'])['x,y']; x, y = R.gens(); s = R(QQ['s'].gen())
print([value((x + y)^2*(x + s*y)), value((x + y)*(x + s*y)), value((x + y)*(x + (1 + 2^-40)*y))])
# high powers, many variables, infinite numbers
x, y = RR['x,y'].gens()
print(value((x + y + 1)^30), value((x + y + 1)^12 + x), value(x^40 - y^40), value((x + y)*(x + (1 + 2^-40)*y)))
g = PolynomialRing(RR, 6, 'x').gens(); print(value((sum(g) + 0.1)^2*(g[0]*g[1] - g[5])), value((sum(g) + 0.1)^3 + g[0]*g[1] - g[5]))
for f in (x + RR('inf')*y, RR('inf')*x, x - x):
    try: print(f.is_squarefree())
    except (ValueError, ArithmeticError) as e: print(type(e).__name__, e)
# squarefree, with coefficients that hide it at most points; an unused variable; few bits; a dense and a sparse one
z, w = RR['x,y,z'].gens()[:2]; a, b = RealField(6)['x,y'].gens()
print([value(f) for f in ((x + 1 + 2^24*y^3)^2 + y^4, (x + 1 + 2^50*y^3)^2 + y^4, (x + 1 + 256*y^2)^2 + y/2^31, (z + 1 + 256*w^2)^2 + w/2^31,
    a^2 + b, a^2 + 1, prod(x - i for i in range(1, 20))*(y + 1), (x + y)*(x + 1.0000001*y), y + x^500 + x, x^500 + y^500 + 0.1,
    sum((i*j + 1)/(i + 3)*x^i*y^j for i in range(25) for j in range(25 - i)))])
print([value(f) for f in ((a + b)^2, (x + y/3 + 1)^20, (x + RR(2).sqrt()*y + 1)^20, (x^2 + 0.7*y + RR(3).sqrt())^3)])
F = Frac(RR['s']); L = Frac(F['t']); x, y = L['x,y'].gens(); s = x.parent()(L(F.gen()))
print([value(f) for f in (x + s*y, (x + s*y)^2, (x + s*y/3)^2*(x + 1))])
x, y = CC['x,y'].gens(); i = CC.gen()
print([value(f) for f in ((x + i*y/3 + 1)^2*(x - y), (x + i*y/3 + 1)*(x - y)*(x + 0.7*y), (x + i*y + 0.1)^8 + x, (x + i*y)*(x - i*y))])
for K in (RR, CC, Frac(RR['s']), Frac(CC['s'])):
    x = PolynomialRing(K, 1, 'x').gen(); print([value(f) for f in ((x + 1)^2*(x + 2), x^2 + 1, (x + 0.1)^2*(x - 1/3), (x + RR(2).sqrt())^2, x, x^2, x^0)])
# two-digit decimals and roots, beside other factors, over several fields
for K in (RR, RDF, CC, RealField(100), Frac(RR['s'])):
    x, y = K['x,y'].gens(); r = x.parent()(RR(2).sqrt())
    print([value(f) for f in ((x + 0.63*y)^2*(x - 4.97), (3.31*x + 3.12*y)^2*(x - 2.21)*(x + 1.71*y + 0.39), (1.277*x + x*y + 2*y)^2, (x + r*y)^2*(x - 1), 7*(x + r*y)^2, (x + r*y + 0.3)^3*(x - y + 1)^2, (x + 0.3*y + 1)^6*(x - y))],
        [value(f) for f in ((x + 0.63*y)*(x - 4.97), (3.31*x + 3.12*y)*(x - 2.21)*(x + 1.71*y + 0.39)*(x + 1.72*y + 0.39), prod(x - (1 + k/100)*y for k in range(5)), (x + r*y)*(x - r*y))])
x, y = Frac(RR['s'])['x,y'].gens(); s = x.parent()(x.parent().base_ring().gen())
print([value(f) for f in (s*(x + RR(2).sqrt()*y)^2, (x + y/(s + 0.7) + 1)^2*(x + 1), (x + y/(s + 0.7))^3 + x)])
# where the rounding of the coefficients can hide a square factor, neither is said
x, y = RR['x,y'].gens()
print([value(f) for f in (prod(x - i for i in range(1, 26))*(y + 1), (x + 0.3*y + 1)^20*(x - y))])
# a constant term that is a decimal times 1 or plus 0
R.<x,y> = RR[]
print([value(x^2 + 1.1*x*y + y^2 + c) for c in (0.1*1, 0.1 + 0, sum([0.1]), RR(0.1)*1, -(0.1*1))])
print(value(R({(2,0): 0.1*1, (0,1): 1.5 + 0})), value((x + 0.3*y + 0.1*1)^2))
R.<x,y> = CC[]
print(value(x^2 + 1.1*x*y + y^2 + 0.1*1), value(x^2 + y^2 + (0.1*1)*I))
R.<x,y> = Frac(RR['s'])[]
print(value(x^2 + 1.1*x*y + y^2 + 0.1*1))
# near a square on every line, but not up to rounding: refused or True, never False
x, y = RR['x,y'].gens(); a, b = RealField(24)['x,y'].gens()
print([value(f) is not False for f in ((x + 3.14159*y)*(x + 3.141593*y)*(x + 3.1*y), (x - 3.14159)*(x - 3.141593)*(x - 3.1)*(y + 1),
    (x + 7.57*y)*(x + 7.570005*y)*(x + 7.65*y), (x + (1 + 2*y)^12)^2 + y^25/10, (a + 100*b + 1)^2 + b^3/1000)])
