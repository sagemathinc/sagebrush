# // between polynomials in several variables over a polynomial ring and real or complex numbers: every coefficient is divided
def show(f, g):
    try: print(f//g, end=' | ')
    except Exception as err: print('error', end=' | ')
K = QuadraticField(2, 'a')
for A in (QQ, ZZ, RR, CC, RDF, K, AA):
    R = A['s']['y,z']; y, z = R.gens(); s = R(A['s'].gen())
    P = (R(15)*y^2, z, s, s*z + 1, s^2*y + 3*s*z + 7, (s + 1)*y^2 + s*z + 5, R(7), R(0), 3*s^2 + s, 5*s*y*z + 2*y, (y + z + s + 1)^3)
    for n in (RR(11)/10, RR(-5)/2, RR(3), RealField(100)(11)/10, RealField(30)(11)/10, CC(1, 1), ComplexField(100)(1, 3), float(11/10)):
        for f in P: show(f, n)
        for f in P[:-1]:
            if f: show(n, f)
        print('.')
x = QQ['s']['y,z'].gen(0); print((15/4*x^2)//1.1, (15/4*x^2)//RDF(11/10), parent((15/4*x^2)//1.1))
