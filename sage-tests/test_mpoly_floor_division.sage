# //, % and quo_rem of polynomials in several variables over fractions divide by the leading term
F = Frac(QQ['s']); s = F.gen(); x, y = F['x,y'].gens()
for f, g in ((x/s, s*x + 1), (x, s*x + 1), (x^2, s*x + 1), (x, x + y), (x^2 + 3*x*y, s*x + y), (x, x + 1), (x^2 - 1, x + 1), (x/s, s*x)):
    q, r = f.quo_rem(g)
    print(f//g, "|", f % g, "|", f == q*g + r, q == f//g, r == f % g)
print(x % s)
t = F['x'].gen()
print((t/s)//(s*t + 1), (t/s) % (s*t + 1))
