# Exact division in quotients of ZZ[x, y] whose result times the divisor must be the dividend.
R.<x,y> = ZZ[]
Q = R.quotient([-6*x*y]); a, b = Q(3*x*y + x), Q(3*x - 3)
print(a*b/b, a*b/b*b == a*b)
Q = R.quotient([-2*x - 3*x*y, -6 + x*y - 5*x*y]); a, b = Q(-x), Q(4*x + 4*y)
print(a*b/b*b == a*b)
Q = R.quotient([2*x, 4*y]); a, b = Q(-5*y - x), Q(3 - 2*x)
print(a/b, a/b*b == a)
