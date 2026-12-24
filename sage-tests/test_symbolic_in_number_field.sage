# Constants of the symbolic ring in number fields with an embedding: membership and conversion.
# Entries of a matrix with x, 1/x or pi in it are symbolic: matrix([[a, x], [x, a]])[0, 0] is sqrt(2), still in K.
def T(n, f):
    try: print(n, '=>', f())
    except Exception as e: print(n, '=>', type(e).__name__)
K = QuadraticField(2, 'a'); a = K.gen()
for w in (x, 1/x, pi):
    M = matrix([[a, w], [w, a]])
    T(w, lambda: (M[0, 0] in K, M[1, 1] in K, bool(M[0, 0] == a), K(M[0, 0]), M[0, 0] in QQ, (M*a)[0, 0] in K, vector([a, w])[0] in K))
for m in (3, 4, 5, 6, 7, 8, 9, 12, 15, 16, 20, 24):
    C = CyclotomicField(m); z = C.gen()
    for n, f in (("z", z), ("z^3 - z/2 + 1", z^3 - z/2 + 1)):
        T("%s %s" % (m, n), lambda: ([matrix([[f, w], [w, f]])[0, 0] in C for w in (x, 1/x, pi)], C(SR(f)) == f, SR(f) in CyclotomicField(5), SR(f) in K))
E = [("sqrt(3)", sqrt(3)), ("I", I), ("sqrt(-3)", sqrt(-3)), ("sqrt(5)", sqrt(5)), ("sqrt(5)/2 - 7/3", sqrt(5)/2 - 7/3), ("sqrt(2)", sqrt(2)), ("sqrt(6) - sqrt(2)/5", sqrt(6) - sqrt(2)/5),
     ("zeta7", exp(2*I*pi/7)), ("zeta3^2", exp(-4*I*pi/3)), ("zeta12", exp(I*pi/6)), ("-1", exp(3*I*pi)), ("2^(1/3)", SR(2)^(1/3)), ("log(2)", log(2)), ("pi", pi), ("sin(1)", sin(1)), ("e", exp(1)),
     ("e^pi", exp(pi)), ("sqrt(pi)", sqrt(pi)), ("3/2", SR(3/2)), ("cos(2 pi/7)", cos(2*pi/7)), ("sin(2 pi/7)", sin(2*pi/7)), ("I sin(2 pi/7)", I*sin(2*pi/7)), ("cos(pi/5)", cos(pi/5)), ("sin(1/2)", sin(1/2)), ("cos(pi/7)^2", cos(pi/7)^2)]
R = polygen(QQ)
for k, D in (("zeta12", CyclotomicField(12)), ("zeta5", CyclotomicField(5)), ("zeta7", CyclotomicField(7)), ("zeta28", CyclotomicField(28)), ("K", K), ("sqrt(-3)", QuadraticField(-3)), ("sqrt(5)", QuadraticField(5)),
             ("sqrt(2)+sqrt(3)", NumberField(R^4 - 10*R^2 + 1, 'a', embedding=3.14)), ("no embedding", NumberField(R^2 - 2, 'w'))):
    for n, e in E:
        T("%s in %s" % (n, k), lambda: e in D)
for m in (15, 13, 21):
    C = CyclotomicField(m)
    T(m, lambda: [C(e) if e in C else None for e in (sqrt(5), I*sqrt(15), sqrt(15), sqrt(-7), sqrt(2)/3 + 1, sqrt(5/3)*I, sqrt(13), I, sqrt(21), 1/sqrt(5), (sqrt(5) + 1)^3)])
for e in (exp(2*I*pi/7), exp(-4*I*pi/3) + 1, exp(9*I*pi/4)):
    T(e, lambda: (e in QQbar, QQbar(e).minpoly(), e in AA, QQbar(e)^84 == 1))
