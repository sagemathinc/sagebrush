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

# a comparison of two that have no common parent is False, in either order, in a list and as a key beside an equal hash
class Key:
    def __init__(self, v):
        self.v = v
    def __hash__(self):
        return int(1)
    def __eq__(self, o):
        return self.v == o.v

X, U = SR['x'].gen(), SR['y'].gen()
Y = ZZ['y']['x'].gen()
for a, b in ((1/X, U), (1/U, X), (1/Y, Zmod(9)['x'].gen()), (1/Y, Zmod(9)['y'].gen()), (1/U, GF(5)['x']['y'].gen()),
             (1/Y, GF(7)['y']['x'].gen()), (1/Frac(QQ['s'])['x'].gen(), RDF['x'].gen()), (1/Y, 1/U)):
    print(a == b, b == a, a != b, b != a, a in [b], b in [a], Key(a) in {Key(b): 1}, Key(b) in {Key(a): 1})
for a, b in ((1/X, U), (1/Y, Zmod(9)['x'].gen()), (1/Y, Zmod(9)['y'].gen())):
    for f in (lambda: a + b, lambda: b + a, lambda: a*b, lambda: b - a, lambda: a/b):
        try:
            print(f())
        except TypeError:
            print("TypeError")

# polynomials over real numbers beside a fraction over a nested ring: the values
Y = QQ['x']['y'].gen()
for Z in (Y, ZZ['x']['y'].gen(), Frac(ZZ['x'])['y'].gen()):
    for f in (RR['x']['y'].gen(), RDF['x']['y'].gen()):
        v = [1/Z + f, 1/Z - f, 1/Z + f + Z, sum([1/Z, f])]
        print([(g.numerator()(2)(3) == n, g.denominator()(2)(3) == d) for g, (n, d) in zip(v, ((5, 2), (-3, 2), (9, 2), (5, 2)))], 1/Z == f)
a, b = 1/Frac(QQ['s'])['x'].gen(), RDF['x'].gen()
print((a + b).numerator()(2) == 5, (b - a).denominator()(2) == 2)

# numerators and denominators where the coefficients' denominators are nested, or over fractions
t, z = Frac(QQ['s'])['x'].gen(), QQ['y']['z'].gen()
for g in (1/t + Y, 1/Y + z, 1/t + 1/(t + 1)*Y, 1/t + 1/t^2*Y, 1/Y + 1/(Y + 1)*z, 1/(Y^2 - 1) + 1/(Y + 1)*z):
    print(g.denominator(), "|", g.numerator())
