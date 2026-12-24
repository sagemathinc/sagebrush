# Exact division in quotients of ZZ[x, y] whose result times the divisor must be the dividend.
R.<x,y> = ZZ[]
Q = R.quotient([-6*x*y]); a, b = Q(3*x*y + x), Q(3*x - 3)
print(a*b/b, a*b/b*b == a*b)
Q = R.quotient([-2*x - 3*x*y, -6 + x*y - 5*x*y]); a, b = Q(-x), Q(4*x + 4*y)
print(a*b/b*b == a*b)
Q = R.quotient([2*x, 4*y]); a, b = Q(-5*y - x), Q(3 - 2*x)
print(a/b, a/b*b == a)
# Local term orders: an inverse is an inverse, or refused where it is no polynomial.
for o in ("neglex", "negdegrevlex", "negdeglex"):
    R = PolynomialRing(ZZ, 'x,y', order=o); x, y = R.gens()
    Q = R.quotient([x^2, y^2]); a, b = Q.gens()
    print(o, ~(1 + a), (1 + a)*~(1 + a), a/(1 + b), a/(1 + b)*(1 + b))
    Q = R.quotient([2*x]); a = Q(1 + x)
    for f in (lambda: ~a, lambda: Q(1)/a):
        try: print(f())
        except NotImplementedError as e: print(type(e).__name__, e)
R = PolynomialRing(ZZ, 'x,y', order='neglex'); x, y = R.gens()
Q = R.quotient([x^2*(1 + x)]); u = ~Q(1 + x)
print(u, u*Q(1 + x) == 1)
