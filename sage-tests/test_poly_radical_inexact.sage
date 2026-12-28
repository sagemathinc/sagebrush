# Roots and radicals where Sage 10.10 differs (design/sage-deviations/polynomial-radicals.md).
R.<r> = RR[]; D.<d> = RDF[]; C.<c> = CC[]
print(((r + 1)^2*(r + 3)).radical())
print(((d + 1)^2*(d + 3)).radical())
print(((c - I)^2*(c + 3)).radical())
print(((r - 3)^2).nth_root(2))
try: print(CC['x,y'](-8).nth_root(5/2))
except ValueError as e: print(type(e).__name__)
for A in (ZZ['t'], QQ['s,t']):
    x = A['x'].gen(); t = A.gen(0)
    print(((x + 1)^2).radical(), (6*t^2*(x + t)^3).radical())
# several variables over fractions with rounded coefficients: only where all coefficients are numbers, monic
for A in (RR['s,t'], RR['s'], RDF['s'], CC['s']):
    F = Frac(A); s = F.gen(0); x, y = F['x,y'].gens()
    for f in (lambda: (2*x + y)^2, lambda: (x + y + 1)^3*x, lambda: (x + 0.1*y)^2, lambda: x*y^2, lambda: s*x^2, lambda: x + y/s, lambda: (x + y/s)^2, lambda: s/s*x + y, lambda: x^0):
        try: print(radical(f()), end=' | ')
        except NotImplementedError: print('refused', end=' | ')
    print('.')
i = CC(0, 1); r = radical((x + i*y)^2*(3*x + 7*i*y)*x); print(r.degree(), r(-i, 1), r(1, 1) != 0)
# the coefficients are polynomials over polynomials: numbers through both layers
for K in (RR, CC, QQ):
    A = K['s,t']['u,v']; F = Frac(A); s = F(A(A.base_ring().gen(0))); u = F(A.gen(0)); x, y = F['x,y'].gens()
    for f in (lambda: x + s*y, lambda: (x + s*y)^2, lambda: x + u*y, lambda: s*x^2, lambda: x + y/s, lambda: (2*x + y)^2, lambda: x^2*y, lambda: s*x^0):
        try: print(radical(f()), end=' | ')
        except NotImplementedError: print('refused', end=' | ')
    print('.')
