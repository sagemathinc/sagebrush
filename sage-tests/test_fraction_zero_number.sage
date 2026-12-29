# A fraction over a real or complex field whose numerator is 0 is the number 0, in one variable and in several
def show(f):
    try: r = f()
    except (TypeError, ValueError, ArithmeticError) as e: r = type(e).__name__
    print(r, end=' | ')
for K in RR, RealField(100), CC, RDF:
    for names in 'x', 'x,y', 'x,y,z':
        R = K[names]; x = R.gen(0); y = R.gen(R.ngens() - 1); f = x/(x + 1); g = (x + y)/(x*y - 2)
        print(K, names)
        for z in f - f, f + 1/(x + 1) - 1, matrix([[f, f], [f, f]]).det(), g - g, -(g - g), f/f - 1:
            for S in RR, CC, RDF, QQ, ZZ, AA, GF(5), RealField(100): show(lambda: z in S)
            for S in RR, CC, RDF, QQ, ZZ: show(lambda: S(z))
            show(lambda: z == 0); show(lambda: z + 1 in QQ); show(lambda: int(z) == 0); print('.')
# over a single term the denominator stays, and such a zero is in the exact rings in its variables only
x, y = RR['x,y'].gens()
for z in (x - x)/y, 1/x - 1/x, (1/x - 1/x)^2, (1/x - 1/x).derivative(x):
    for S in RR, QQ, ZZ, QQ['x,y'], ZZ['x,y']: show(lambda: z in S)
    for S in QQ['x,y'], ZZ['x,y'], GF(5)['x,y']: show(lambda: S(z))
    print('.')
print((x*x.parent()(0)/y).denominator(), f - f)
# a quotient of two numbers is a number for // too
R = RR['x']['y,z']; o = 1/R(-1); S = CC['x,y']['z']; e = 1/S(2)
print(o//o, R(3)//o, o//R(2), o.parent()(R.gen(0))//o, S.gen()//e)
