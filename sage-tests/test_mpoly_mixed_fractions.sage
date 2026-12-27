# A fraction and a polynomial in another variable, which is one of the fraction's coefficients: 1/y over QQ[s, x] or
# QQ[x] and x of QQ(s)[x], QQ[t][x] and others.  x keeps its name, or there is no common ring.
def shown(label, f):
    try:
        print(label, "|", f())
    except TypeError:
        print(label, "| TypeError")
for K in (QQ, ZZ, GF(5)):
    x = Frac(K['s'])['x'].gen(); y = K['s', 'x']['y'].gen()
    shown("+", lambda: 1/y + x); shown("*", lambda: 1/y*x); shown("r+", lambda: x + 1/y); shown("r*", lambda: x*(1/y))
    shown("r-", lambda: (x - 1/y)*y == x*y - 1); shown("/", lambda: 1/y/x); shown("r/", lambda: x/(1/y))
    for i, x in enumerate((K['s']['x'].gen(), Frac(K['s'])['x'].gen(), K['t']['x'].gen(), Frac(K['t'])['x'].gen())):
        for j, y in enumerate((K['x']['y'].gen(), K['x']['s'].gen(), K['s']['y'].gen())):
            shown("%s %d %d" % (K, i, j), lambda: [((1/y + x) - x)*y == 1, (1/y*x)*y == x, (1/y - x) + x == 1/y, (1/y)/x*y == 1/x])
# The numerator and the denominator of a result in each kind of ring.
s, x, y, z = QQ["s,x,y,z"].gens(); t = QQ["s"]["x"].gen(); X, Y = QQ["s"]["x,y"].gens(); H = QQ["s,x"].gen(1)
P = Frac(QQ['s'])['x,y'].gen(); M = QQ['s','x']['y','z'].gens()
RESULTS = [("QQ(s,x,y)[z]", 1/X + z), ("QQ(s,x,y)[z]", 1/X + s + s), ("QQ(s,x,y)[z]", (1/X + z)*z + 1/(X + 1)), ("QQ(s,x)[y]", 1/H + Y + 1/H),
           ("QQ(s,x)[y,z]", 1/t + y), ("QQ(s,x)[y,z]", 1/t + M[1]), ("Frac(QQ[s,x][y,z])", t/M[1]), ("QQ(s)[x,y,z]", P + M[1]),
           ("Frac(QQ(s)[x,y,z])", P/M[1]), ("Frac(QQ[s,x,y,z])", 1/t - 1/z)]
for label, f in RESULTS:
    n, d = f.numerator(), f.denominator()
    print(label, "|", f, "|", n, "|", d, "|", n == f*d, "|", n.parent())
for y in (Frac(ZZ['x'])['y'].gen(), Frac(QQ['x'])['y'].gen(), QQ['x']['y'].gen(), ZZ['x']['y'].gen(), Frac(GF(5)['x'])['y'].gen()):
    x = y.parent().base_ring().gen()
    for f in (y, 2*y + 2, y - y, x*y) + ((y/(2*x) + 1/(3*x + 3),) if y.parent().base_ring().is_field() else ()):
        print(f, "|", f.numerator(), "|", f.denominator())
# SR['x'] and SR['y'] have no common ring: y is not read as x.  The y of QQ['y'] is a constant of SR.
x = SR['x'].gen()
for y in (SR['y'].gen(), QQ['y'].gen()):
    for f in (lambda: 1/x + y, lambda: y*(1/x), lambda: 1/x/y*y == 1/x):
        shown(y.parent(), f)
