# Exponents of fractions of polynomials: an integer in any form is that integer
x = polygen(QQ, 'x'); y = polygen(ZZ, 'y'); z = polygen(GF(7), 'z'); A.<u,v> = QQ[]; t = polygen(Frac(QQ['x']), 't')
for g in (1/x, (x^2 + 1)/(x - 1), y/(y + 1), 2/z, u/v, 1/t):
    print(g^(4/2), g^0, g^QQ(0), g^-2, g^(-6/3), g^int(3), g^True, g^SR(2), g^GF(7)(2), g^floor(5/2), (g^2).parent() == g.parent())
print(Frac(QQ['x'])(0)^2, Frac(QQ['x'])(0)^0)
# no integer: never cut to one
def show(f):
    try: print(f())
    except (TypeError, ValueError) as e: print(type(e).__name__)
for e in (0.5, float(1.5), SR(1/2), pi, I, SR.var('k'), None, '2', [2], CC(2), oo):
    show(lambda: (1/x)^e); show(lambda: (y/(y + 1))^e)
for g in ((u^2/(v + 1)^2)^(1/2), (u^2/v^2)^(-1/2), (u^3/v^3)^(5/3)): print(g)
show(lambda: (u/v)^(1/2)); show(lambda: (u/v)^pi)
