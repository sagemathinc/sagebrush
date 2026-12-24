# Taylor polynomials of order 0 at a point given as a pair, logarithms to a
# base that a field of low precision rounds to 1, and radicals at positive x
x, y = var('x y')
print([taylor(f, (x, 0), 0) for f in (x, x + 1, x^2 + x + 1)], taylor(x, (x, 1), 0))
print([taylor(f, x, 0, 0) for f in (x, x + 1, x^2 + x + 1)], taylor(x, x, 1, 0))
for p in (2, 3, 4):
    R = RealField(p)
    print(p, [R(0).log(7/8), R(1).log(7/8), R(2).log(7/8), R(2).log(17/16), R(0).log(17/16)])
print([RR(0).log(7/8), RR(1).log(7/8), RR(2).log(7/8), RR(2).log(17/16), RR(0).log(17/16)])
def V(f, *pts):
    g = f.canonicalize_radical()
    return [bool(abs(CC(f.subs(x=a, y=b)) - CC(g.subs(x=a, y=b))) < 1e-9) for a, b in pts]
print(V(sqrt(-x/y), (1, 1), (-1, 1)), V(sqrt(-x^3), (1, 1), (-1, 1)), V(sqrt(-(x + 1)/(y + 2)), (0, 0), (1, 2)))
