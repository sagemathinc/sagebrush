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

# a real polynomial in a variable of the coefficients beside a fraction: x of RR[x] is the x of QQ[x][y]
for Z in (QQ['x']['y'].gen(), Frac(ZZ['x'])['y'].gen(), Frac(QQ['x'])['y'].gen(), ZZ['s,x']['y'].gen()):
    q = Z.parent()(QQ['x'].gen())*Z/Z
    for f in (RR['x'].gen(), RDF['x'].gen(), RealField(100)['x'].gen()):
        print(q == f, f == q, q != f, f != q, f in [q], q in [f], 1/Z == f, f != 1/Z, 1/Z + f == f + 1/Z, 1/Z - f == -(f - 1/Z), 1/Z*f == f*(1/Z))

# y/3 over RR[x] is over that ring's fraction field, where it has quotients
y = RR['x']['y'].gen(); x = RR['x'].gen()
print(parent(y/3)); print(parent(y/3 + 0.1))
print((y/3 + 0.1)/y, "|", (y/3 + x)/y, "|", (y/3)/(y + 1), "|", ((y/3 + 0.1)/y)*y == y/3 + 0.1, (y^2/3)/y == y/3)

# two nested polynomials over a real or complex field have no fraction here: test_mpoly_mixed_fractions.deviations.md
def shown_or_refused(f):
    try:
        print(f())
    except TypeError:
        print("TypeError")
X = QQ['t']['X'].gen()
for B in (RR, RDF, RealField(100), CC, CDF):
    y = B['x']['y'].gen()
    shown_or_refused(lambda: 1/y)
    shown_or_refused(lambda: B['x'].gen()*y/y == B['x'].gen())
for f in (lambda: (0.5*X)/(0.5*X), lambda: (0.5*X + 1)/(0.5*X + 2), lambda: 0.5*X/(0.25*X^2), lambda: (0.5*X)/X):
    shown_or_refused(f)
print(3*(1/QQ['x']['y'].gen()*(RR['x']['y'](0.1)*RR['x']['y'].gen())) == RR['x']['y'](3*0.1))

# an algebraic number beside a fraction whose coefficients are polynomials in several variables
for R in (QQ['x,z']['y'], ZZ['x,z']['y'], QQ['x']['y']):
    y = R.gen()
    for c in (AA(2).sqrt(), QQbar(-1).sqrt()):
        print(1/y + c, "|", 1/y - c, "|", c + 1/y, "|", (1/y)*c, "|", c*(1/y), "|", ((1/y)/c)*c == 1/y, "|", y/(y + 1) + c, "|", 1/y == c, (1/y + c) - c == 1/y)

# a real number beside a fraction with algebraic coefficients: equal where the products are, rounded
for R in (AA['x']['y'], AA['x,z']['y'], QuadraticField(2, 's')['x']['y'], QQ['x']['y'], ZZ['x']['y']):
    y = R.gen(); x = R.base_ring().gens()[0]
    for c in (1.5, 0.1, RDF(0.1), RealField(100)(3)/2):
        print((c/y)*y == c, c == (c/y)*y, (c/y)*y != c, (1/y + c) - 1/y == c, (c*(1/y))*y == c, (c/(y + x))*(y + x) == c, y/y == c, 1/y == c, c*y/y == c)
for K, u in ((AA, AA(2).sqrt()), (QuadraticField(2, 's'), QuadraticField(2, 's').gen()), (QQ, 1/3 + 2^-70)):
    y = K['x']['y'].gen(); x = K['x'].gen()
    print([(u*y/y == F(u), F(u) == u*y/y, u*y/y == F(1), u*x*y/y == F(u)*F['x'].gen(), y^2/y == F['x']['y'].gen()) for F in (RR, RDF, RealField(100), CC)])
y = QQbar['x']['y'].gen()
print([(QQbar(3/2)*y/y == F(3/2), y/y == F(1), y/y == F(2)) for F in (RR, CC, CDF)])
for c in (1.5, RDF(0.1)):
    shown_or_refused(lambda: c/y)
y = AA['x']['y'].gen()
print(1.5/y); print(1/y + 0.1); print(AA(1/3)*y/y == RR(1/3))

# symbolic coefficients in several variables
y = SR['s,x']['y'].gen(); s = SR['s,x'].gen(0)
print(1/y, 0.5/y, s/y, 1/y + 0.5, 1/y + AA(2).sqrt(), y/(y + 1))
print(1/y == 0.5, y^2/y == y, y == y^2/y, s*y/y == s, y/y == 1.0, 1/y == y)
